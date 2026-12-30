// The context menu's input and the state it moves: the cursor, the open submenus, each action row's verb, the armed
// capture row and the open prompt, driven by the keypad group, the raw key bus and the controller.

import { useCallback, useEffect, useRef, useState } from "react";
import { ELvKey } from "lvgljs-ui";

import { useNativeEvent, type LvKeyEvent } from "@retroplug/ui-react";
import type { MenuItem } from "@retroplug/ui/menu";
import { useFocusGroup } from "../../lvgl/useFocusGroup";
import { useStateRef } from "../../hooks/useStateRef";
import { useAxisEdges } from "../../input/useHeldInput";
import {
  dpfCodeToKeyName,
  menuNavForButton,
  menuNavForAxisToken,
  KEY_ESCAPE,
  KEY_BACKSPACE,
  KEY_ENTER,
  KEY_PAGE_UP,
  KEY_PAGE_DOWN,
  KEY_DELETE,
  KEY_UP,
  KEY_DOWN,
  type MenuNav,
} from "../../../src/keyCodes";
import { setMenuModalActive } from "./menuModal";
import { applyCasing } from "./promptCasing";
import { clampAction, flattenMenu, nextRow, repeatDue, stepAction, type FlatEntry } from "./menuNav";
import type { PromptState } from "./PromptOverlay";

const MOD_SHIFT = 1 << 0; // DPF modifier mask bit for Shift (mirrors Base.hpp kModifierShift), on the "key" bus
const GAMEPAD_CAPTURE_AXIS = 0.6; // a stick must pass this (past the play threshold) to bind as an axis token

export interface MenuInputOptions {
  items: readonly MenuItem[];
  onClose: () => void;
  inputActive: boolean;
}

export function useMenuInput({ items, onClose, inputActive }: MenuInputOptions) {
  const inputActiveRef = useRef(inputActive);
  inputActiveRef.current = inputActive;

  const [openItems, setOpenItems] = useState<Set<string>>(() => new Set());
  // The focus highlight, driven ONLY by explicit nav / click / rebuild (never by LVGL onFocus events, so
  // no stray-focus suppression is needed). LVGL owns actual keypad focus; this just paints the row.
  const [focusedId, setFocusedId] = useState<string>("");
  // The armed capture row (a "capture" item awaiting its next key), or "". The ref is set synchronously so
  // the key-bus handler and onItemKey see the armed state within the same event; the state repaints the row.
  const [capturingId, capturingIdRef, setCapturing] = useStateRef("");
  // Which action each "actionCycler" row is showing, keyed by item id. Renderer-owned transient state, like
  // `openItems` above: the tree is rebuilt from scratch every render and carries no selection, and a row the
  // user never touched sits on its first (safest) action. The ref mirrors it so LVGL's CLICKED → activate and
  // the gamepad's Select read the index the arrows just set, within the same event.
  const [, actionIdxRef, setActionIdx] = useStateRef<Map<string, number>>(() => new Map());
  const setActionIndex = useCallback(
    (id: string, index: number) => setActionIdx(new Map(actionIdxRef.current).set(id, index)),
    [actionIdxRef, setActionIdx],
  );
  // Clamped on read: the tree is rebuilt under the index, and a row's list can come back shorter (Remove Override
  // drops out once the override is gone).
  const actionIndexOf = useCallback(
    (item: MenuItem) => clampAction(actionIdxRef.current.get(item.id) ?? 0, item.actions?.length ?? 0),
    [],
  );
  // The last "frame" tick (ms), the UI's only monotonic clock (LVGL tick, u32), for hold-to-repeat timing.
  const tickRef = useRef(0);
  // The held d-pad button's repeat state, or null: slot = `${pad}:${name}` (release matches on it), the
  // nav it drives, when the hold started, and when the last repeat fired.
  const holdRepeatRef = useRef<{ slot: string; nav: MenuNav; since: number; last: number } | null>(null);
  // Edge-wrap arming, per direction: the OS auto-repeats a held arrow as a STREAM of press=true events
  // (no press=false until the physical release), so "the first press of a hold" (the only press allowed
  // to wrap the cursor to the far end) is a press=true with no press=false in between. Tracked here on
  // the "key" bus (which runs ahead of the LVGL keypad nav it arms), consumed by onItemKey, reset on
  // release. The gamepad path doesn't use these: it passes `fresh` explicitly (its press event is the
  // fresh one; the synthesized repeats are not).
  const arrowHeldRef = useRef({ up: false, down: false });
  const arrowFreshRef = useRef({ up: false, down: false });
  // The live text/confirm prompt overlay, or null. The ref mirrors the state so the once-mounted key
  // handler reads the latest; the state drives the render.
  const [promptState, promptStateRef, setPrompt] = useStateRef<PromptState | null>(null);

  // Signal App's Esc handler while a capture/prompt modal is armed, so Esc cancels the modal instead of
  // closing the menu. Flipped from an effect (post-render) so it stays set through the synchronous Esc.
  useEffect(() => {
    setMenuModalActive(!!capturingId || promptState != null);
    return () => setMenuModalActive(false);
  }, [capturingId, promptState]);

  // id → the row's LVGL object, and the current flat (visible) list. Refs are keyed by stable id (not index) so
  // separators can sit in the list without breaking alignment.
  const refsByIdRef = useRef<Map<string, unknown>>(new Map());
  // The authoritative focus cursor, a ref so a handler reads the row the same event just moved to; `focusedId`
  // paints it. Moved only by explicit nav / click / rebuild.
  const focusedIdRef = useRef<string>("");
  // Edge-detected stick nav (a held stick fires one move, not a stream). Its own direction state, separate
  // from useGamepadInput's - this one drives the menu.
  const axisEdge = useAxisEdges();

  const flat = flattenMenu(items, openItems);
  const flatRef = useRef<FlatEntry[]>(flat);
  flatRef.current = flat;
  // Rebuild the keypad group whenever the disabled state of any visible row changes, not just the visible
  // set. Every non-separator visible row is a group member (disabled ones included, see orderedRefs), so the
  // rebuild's real job here is to re-run focusTarget: when the row the cursor sits on toggles disabled in
  // place (the Audio "Apply" row greying out after a commit), focusTarget keeps the cursor on it instead of
  // yanking it to the first focusable row. Separators are excluded (never focusable).
  const focusableKey = flat.map((f) => (f.item.kind === "separator" || f.item.disabled ? "" : f.item.id)).join(",");

  // Every non-separator visible row is a group member, disabled rows included. Arrow / click nav skips
  // disabled rows in onItemKey / activate (and focusTarget never *selects* a disabled row), so a disabled row
  // can only ever be the LVGL-focused object if the cursor is already sitting on one (e.g. Apply right after a
  // commit); it stays inert there. Keeping them in the group is what lets focusTarget hold the cursor on a row
  // that just turned disabled rather than being forced off it.
  const orderedRefs = useCallback(
    () =>
      flatRef.current
        .filter((f) => f.item.kind !== "separator")
        .map((f) => refsByIdRef.current.get(f.item.id))
        .filter((x) => x != null),
    [],
  );

  // Keep the previously-focused row as long as it's still VISIBLE, even if it just became disabled (the Audio
  // "Apply" row greys out after committing; the selection should stay on it, not jump to the first row). Only
  // fall back to the first focusable row if the focused id is gone from the list entirely. Sync focusedIdRef.
  const focusTarget = useCallback(() => {
    const visible = flatRef.current.filter((f) => f.item.kind !== "separator").map((f) => f.item.id);
    const focusable = flatRef.current.filter((f) => f.item.kind !== "separator" && !f.item.disabled).map((f) => f.item.id);
    let id = focusedIdRef.current;
    if (!visible.includes(id)) id = focusable[0] ?? "";
    focusedIdRef.current = id;
    setFocusedId(id);
    return id ? refsByIdRef.current.get(id) : undefined;
  }, []);

  const focus = useFocusGroup(orderedRefs, { deps: [focusableKey], focusTarget, active: inputActive });

  const activate = useCallback(
    (item: MenuItem) => {
      if (item.disabled) return; // greyed row: fully inert, don't even move the highlight
      focusedIdRef.current = item.id; // so the rebuild keeps this row focused
      setFocusedId(item.id);
      // Capture / prompt rows arm from the key bus (below), not here: an Enter/click here would race the
      // captured/confirming Enter, so LVGL's CLICKED on those rows is a no-op.
      if (item.kind === "capture" || item.kind === "prompt") return;
      if (item.kind === "submenu") {
        const opening = !openItems.has(item.id);
        setOpenItems((prev) => {
          const next = new Set(prev);
          if (next.has(item.id)) next.delete(item.id);
          else next.add(item.id);
          return next;
        });
        // Opening is the one moment a package hears that its rows are about to be looked at (the MIDI checklist's port
        // listing, the Driver row's drivers), so the hook runs here and never on a render.
        if (opening) item.onOpen?.();
        return;
      }
      // An actionCycler runs the verb it is currently showing; every other leaf runs its own onSelect. The
      // verb may ask to stay open on its own account (a `Select` you can run repeatedly), overriding the row.
      let keepOpen = item.keepOpen;
      if (item.kind === "actionCycler") {
        const picked = item.actions?.[actionIndexOf(item)];
        picked?.onSelect();
        keepOpen = picked?.keepOpen ?? item.keepOpen;
      } else item.onSelect?.();
      if (!keepOpen) onClose();
    },
    [onClose, actionIndexOf, openItems],
  );

  // Move the cursor onto a row without acting on it: the mouse path for an action-cycler's row body, where
  // only the element's own cells run anything. LVGL focuses a clicked row by itself, but a click that lands
  // on a child label leaves the group where it was, so the focus is moved explicitly here.
  const focusRow = useCallback(
    (item: MenuItem) => {
      if (item.disabled) return;
      focusedIdRef.current = item.id;
      setFocusedId(item.id);
      const ref = refsByIdRef.current.get(item.id);
      if (ref) focus(ref);
    },
    [focus],
  );

  // Run the open prompt's onConfirm: a returned error string keeps it open (shown red); null closes it.
  const confirmPrompt = useCallback(() => {
    const ps = promptStateRef.current;
    if (!ps) return;
    const err = ps.spec.onConfirm(ps.value);
    if (err) setPrompt({ ...ps, error: err });
    else setPrompt(null);
  }, [setPrompt]);

  // Left/Right on the focused row: an actionCycler steps which verb it shows (renderer-owned index, wrapping
  // like every other cycler here); anything else hands off to its own onCycle. Nothing is invoked either way.
  const stepItem = useCallback(
    (item: MenuItem, dir: 1 | -1) => {
      if (item.kind !== "actionCycler") return item.onCycle?.(dir);
      const count = item.actions?.length ?? 0;
      if (count === 0) return;
      setActionIndex(item.id, stepAction(actionIndexOf(item), dir, count));
    },
    [actionIndexOf, setActionIndex],
  );

  const onItemKey = useCallback(
    (e: LvKeyEvent & { fresh?: boolean }) => {
      e.stopPropagation?.(); // else bubbles to the scroll View
      if (capturingIdRef.current || promptStateRef.current) return; // freeze nav while a modal is armed
      const entries = flatRef.current;
      const cur = entries.findIndex((f) => f.item.id === focusedIdRef.current);
      if (cur < 0) return;
      const item = entries[cur].item;
      // Left/Right cycle the focused item's value; focus does not move. A disabled row is fully inert (the
      // cursor can sit on one, e.g. Apply after a commit, but cycling it would still change the value).
      if (e.key === ELvKey.LV_KEY_RIGHT) return item.disabled ? undefined : stepItem(item, 1);
      if (e.key === ELvKey.LV_KEY_LEFT) return item.disabled ? undefined : stepItem(item, -1);
      let dir: 1 | -1;
      if (e.key === ELvKey.LV_KEY_DOWN) dir = 1;
      else if (e.key === ELvKey.LV_KEY_UP) dir = -1;
      else return;
      // Edge-wrap: only the FIRST press of a hold wraps to the far end: a repeat of a still-held key
      // stops at the edge (a held button shouldn't bounce the cursor back up the list). A gamepad press
      // passes `fresh` explicitly; a keyboard press is fresh iff the "key" bus saw a release since its
      // last press (read-and-clear below, so only the first event of the hold may wrap).
      const d = dir === 1 ? "down" : "up";
      let fresh: boolean;
      if (e.fresh !== undefined) fresh = e.fresh;
      else {
        fresh = arrowFreshRef.current[d];
        arrowFreshRef.current[d] = false;
      }
      const next = nextRow(entries, cur, dir, fresh);
      if (next < 0) return;
      const nextId = entries[next].item.id;
      focusedIdRef.current = nextId;
      setFocusedId(nextId);
      const nextRef = refsByIdRef.current.get(nextId);
      if (nextRef) focus(nextRef); // move keypad focus; the scroll-follow effect keeps the row on-screen
    },
    [focus, stepItem],
  );

  // Modal key input for "capture" and "prompt" rows. Letter keys reach the UI only on the raw "key" bus,
  // not through LVGL's focus-group nav, so arm / type / bind live here. Esc cancels the armed modal;
  // App's Esc handler defers while one is active (menuModal), so the menu stays open.
  useNativeEvent("key", (code, press, mod = 0) => {
    // Arrow hold-tracking for edge-wrap (the LVGL keypad nav it arms runs a beat later, off the indev):
    // the first press of a hold arms a one-shot wrap for its direction; the release disarms it. An inactive menu
    // tracks the hold too, and arms nothing.
    if (code === KEY_UP || code === KEY_DOWN) {
      const d = code === KEY_UP ? "up" : "down";
      if (press) {
        if (!arrowHeldRef.current[d]) arrowFreshRef.current[d] = inputActiveRef.current; // not held before → fresh press
        arrowHeldRef.current[d] = true;
      } else {
        arrowHeldRef.current[d] = false;
        arrowFreshRef.current[d] = false;
      }
    }
    if (!inputActiveRef.current || !press) return;
    const itemById = (id: string): MenuItem | undefined => flatRef.current.find((f) => f.item.id === id)?.item;

    // 1. An open prompt owns all input.
    const prompt = promptStateRef.current;
    if (prompt) {
      if (code === KEY_ESCAPE) return setPrompt(null); // cancel, no callback
      if (code === KEY_ENTER) return confirmPrompt();
      if (prompt.spec.confirm) return; // yes/no dialog: only Enter/Esc
      if (code === KEY_BACKSPACE) return setPrompt({ ...prompt, value: prompt.value.slice(0, -1), error: "" });
      if (code >= 0x20 && code <= 0x7e) {
        // DPF's key code is unshifted (always lowercase for letters); apply Shift / the prompt's casing here.
        const ch = applyCasing(String.fromCharCode(code), (mod & MOD_SHIFT) !== 0, prompt.spec.casing);
        if (!prompt.spec.filter || prompt.spec.filter(ch)) {
          setPrompt({ ...prompt, value: (prompt.value + ch).slice(0, 48), error: "" });
        }
      }
      return;
    }

    // 2. An armed capture row consumes the next key, but only a keyboard-source row; a gamepad-source row
    //    waits for the pad bus (below) and ignores stray keys. Esc cancels either.
    const armed = capturingIdRef.current;
    if (armed) {
      if (code === KEY_ESCAPE) return setCapturing(""); // cancel, bind nothing
      if (itemById(armed)?.capture?.source === "gamepad") return; // gamepad row: keep listening on the pad bus
      setCapturing("");
      const name = dpfCodeToKeyName(code);
      if (name == null) return; // an unbindable key, treated as cancel
      itemById(armed)?.capture?.onCapture(name);
      return;
    }

    // 3. Idle: PageUp/PageDown drive a cycler's COARSE step (the arrows do the fine step via the LVGL keypad
    //    path; Page keys aren't LVGL-translated so they only reach here). Then Enter arms a focused
    //    capture/prompt row; Backspace clears a focused capture row.
    const focused = itemById(focusedIdRef.current);
    if (!focused) return;
    // Per-row hotkey (a recent entry opts in): Del invokes its delete.
    if (code === KEY_DELETE && focused.onDelete) return focused.onDelete();
    if (code === KEY_PAGE_UP) return focused.onCoarseStep?.(1);
    if (code === KEY_PAGE_DOWN) return focused.onCoarseStep?.(-1);
    // Enter on an actionCycler row runs its verb from HERE rather than from the row's onClick, because that
    // onClick is the MOUSE's path and the mouse must not run a verb by landing on the row body: LVGL routes
    // keypad Enter through the same CLICKED event, so the two can't share a handler. (LVGL still delivers
    // that CLICKED afterwards; it lands on focusRow, which is a no-op on the row already under the cursor.)
    if (focused.kind === "actionCycler" && code === KEY_ENTER) return activate(focused);
    if (focused.kind === "capture") {
      if (code === KEY_ENTER) setCapturing(focused.id);
      else if (code === KEY_BACKSPACE) focused.capture?.onClear();
    } else if (focused.kind === "prompt" && code === KEY_ENTER && focused.prompt) {
      setPrompt({ spec: focused.prompt, value: focused.prompt.initial ?? "", error: "" });
    }
  });

  // Apply a resolved menu-nav action from the gamepad, reusing the exact primitives the keyboard drives:
  // Up/Down/Left/Right feed onItemKey (a synthetic {key} is fine, it optional-chains stopPropagation);
  // Back closes the menu. Select reproduces BOTH the key-bus idle arming AND LVGL's Enter→CLICKED activate,
  // since the gamepad bus never reaches the keypad indev (so there's no CLICKED to lean on). `fresh`
  // marks the first press of a hold (edge-wrap allowed) vs a synthesized repeat (stops at the edge).
  const applyMenuNav = useCallback(
    (nav: MenuNav, fresh = false) => {
      if (nav === "up") return onItemKey({ key: ELvKey.LV_KEY_UP, fresh });
      if (nav === "down") return onItemKey({ key: ELvKey.LV_KEY_DOWN, fresh });
      if (nav === "left") return onItemKey({ key: ELvKey.LV_KEY_LEFT });
      if (nav === "right") return onItemKey({ key: ELvKey.LV_KEY_RIGHT });
      if (nav === "back") return onClose();
      const focused = flatRef.current.find((f) => f.item.id === focusedIdRef.current)?.item;
      if (!focused) return;
      if (focused.kind === "capture") return setCapturing(focused.id);
      if (focused.kind === "prompt" && focused.prompt) {
        return setPrompt({ spec: focused.prompt, value: focused.prompt.initial ?? "", error: "" });
      }
      activate(focused);
    },
    [onItemKey, onClose, activate, setCapturing, setPrompt],
  );

  // Hold-to-repeat: while a directional nav button stays down, re-fire it on the ticks repeatDue names, the gamepad twin
  // of the OS key repeat the arrows already get. A prompt/capture modal freezes the repeat (input is owned) but does
  // not drop the hold, so releasing first cancels cleanly. An inactive menu does drop it: it hears no release, and
  // getting the input back is not a new press.
  useNativeEvent("frame", (tick) => {
    const t = tick ?? 0;
    tickRef.current = t;
    const rep = holdRepeatRef.current;
    if (!rep) return;
    if (!inputActiveRef.current) {
      holdRepeatRef.current = null;
      return;
    }
    if (!repeatDue(t, rep.since, rep.last)) return;
    rep.last = t;
    if (promptStateRef.current || capturingIdRef.current) return; // a modal owns input: freeze the repeat
    applyMenuNav(rep.nav);
  });

  // Gamepad: bind a rebind row when one is armed, else navigate the menu like the keyboard. menuOpen already
  // gates useGamepadInput off while the menu is up, so game routing never competes for these events.
  useNativeEvent("gamepad-button", (pad, name, press) => {
    if (!inputActiveRef.current) return;
    const slot = `${pad}:${name}`;
    if (!press) {
      // A release stops THAT button's repeat (any other still-held button's repeat keeps running).
      if (holdRepeatRef.current?.slot === slot) holdRepeatRef.current = null;
      return; // the menu acts on press only
    }

    // 1. An open prompt owns the pad: A confirms, B cancels; ignore the rest.
    if (promptStateRef.current) {
      if (name === "a") confirmPrompt();
      else if (name === "b") setPrompt(null);
      return;
    }
    // 2. An armed capture row consumes the button: a gamepad-source row binds its SDL name; a
    //    keyboard-source row (still listening on the key bus) cancels on Back. Either way nav stays frozen.
    const armed = capturingIdRef.current;
    if (armed) {
      const item = flatRef.current.find((f) => f.item.id === armed)?.item;
      if (item?.capture?.source === "gamepad") {
        setCapturing("");
        item.capture.onCapture(name); // raw SDL button name is the token
      } else if (name === "b") {
        setCapturing(""); // cancel a keyboard-armed row via Back
      }
      return;
    }
    // 3. Idle: drive nav (d-pad moves + cycles, A selects, B backs out) exactly like the keyboard. The
    //    press is FRESH (a new physical press): a held button's repeats come from the frame handler.
    const nav = menuNavForButton(name);
    if (!nav) return;
    applyMenuNav(nav, true);
    // Arm hold-to-repeat for directional nav only: select/back fire exactly once per press (a held A must
    // not re-confirm, a held B must not stack backs-out). A newer press re-arms, so switching d-pad
    // buttons mid-hold moves the repeat to the new button.
    if (nav !== "select" && nav !== "back") {
      holdRepeatRef.current = { slot, nav, since: tickRef.current, last: tickRef.current };
    }
  });
  useNativeEvent("gamepad-axis", (pad, axisName, value) => {
    const stick = axisName === "leftx" || axisName === "lefty"; // the stick that navigates
    // An inactive menu follows where the stick is and does nothing with it, so the next push after it is one.
    if (!inputActiveRef.current) {
      if (stick) axisEdge(pad, axisName, value);
      return;
    }

    // 1. An armed gamepad-source row binds a deliberate stick flick as a half-axis token. The stick is followed while a
    //    row is armed, so the rest of the binding flick is not a push; a change of direction ends the repeat it armed.
    const stickSlot = `axis:${pad}:${axisName}`;
    const armed = capturingIdRef.current;
    if (armed) {
      if (stick && axisEdge(pad, axisName, value) && holdRepeatRef.current?.slot === stickSlot) {
        holdRepeatRef.current = null;
      }
      if (Math.abs(value) < GAMEPAD_CAPTURE_AXIS) return; // ignore drift; a deliberate flick binds
      const item = flatRef.current.find((f) => f.item.id === armed)?.item;
      if (item?.capture?.source !== "gamepad") return;
      setCapturing("");
      item.capture.onCapture(`${axisName}${value < 0 ? "-" : "+"}`); // half-axis token
      return;
    }
    if (promptStateRef.current) return; // a prompt owns input; don't drift the axis-dir map

    // 2. Idle: the left stick navigates like the d-pad, edge-detected via the axisToken hysteresis. A
    //    deliberate push fires one move AND arms the hold-to-repeat (a held stick keeps moving, like a held
    //    d-pad button); returning to centre disarms it. A flip through the other side re-arms in the new
    //    direction. The slot is `axis:`-prefixed so a stick release can only cancel a stick-armed repeat
    //    (never a d-pad button's), and vice versa.
    if (!stick) return;
    const edge = axisEdge(pad, axisName, value);
    if (!edge) return;
    const nav = menuNavForAxisToken(edge.to); // null when centred
    if (nav) {
      applyMenuNav(nav, true); // a deliberate push is a fresh press (repeats come from the frame handler)
      holdRepeatRef.current = { slot: stickSlot, nav, since: tickRef.current, last: tickRef.current };
    } else if (holdRepeatRef.current?.slot === stickSlot) {
      holdRepeatRef.current = null; // back to centre: stop the repeat
    }
  });

  return {
    flat,
    flatRef,
    refsByIdRef,
    focusedId,
    capturingId,
    openItems,
    prompt: promptState,
    actionIndexOf,
    onItemKey,
    activate,
    focusRow,
    stepItem,
  };
}
