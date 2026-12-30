// The app controller: owns the menu open/close state and swaps between the start menu (empty project)
// and the system grid (with the instance menu swapping into a tile).
//
// App-level input is owned HERE. Esc always cancels an active overlay (a universal back, independent of
// bindings). Beyond that, the rebindable app actions (resolved from the active bindings) drive open/close
// the menu (default Esc / leftshoulder) and cycle the focused instance (default Tab / rightshoulder). The
// start menu (empty project) is always open. When the grid shows without a menu, the keypad is pointed at
// the sink group so arrow keys don't leak into the clickable tiles.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { setKeyboardGroup } from "lvgljs";

import type { SystemInfo } from "@retroplug/core/host";
import { useContributionsVersion } from "./stores/useContributions";
import { useStores, useSystems, useProjectSettings, useUserConfig, useRecent, useBindings } from "./stores/useStores";
import { useSinkGroup } from "./lvgl/FocusProvider";
import { Box, useNativeEvent } from "@retroplug/ui-react";
import { useWindowSize, requestWindowSize, isWindowSizeControlled, setWindowTitle } from "./lvgl/useWindowSize";
import { useCloseGuard } from "./app/useCloseGuard";
import { useProjectModals } from "./app/useProjectModals";
import { useFileBrowser } from "./app/useFileBrowser";
import { useSongImport } from "./app/useSongImport";
import { useSongWatch } from "./app/useSongWatch";
import { useSramAutoSave } from "./app/useSramAutoSave";
import { useJobPump } from "./app/useJobPump";
import { useUiServices } from "./app/useUiServices";
import { usePackStatusRevision } from "./app/usePackStatus";
import { usePackHints } from "./app/usePackHints";
import { hintFor } from "./app/packHints";
import { currentPackRoms } from "./app/packRoms";
import { topOverlay } from "./app/overlay";
import { native } from "./host/nativeHooks";
import { useGameInput } from "./input/useGameInput";
import { useGamepadInput } from "./input/useGamepadInput";
import { SystemGrid } from "./screens/grid/SystemGrid";
import { Menu } from "./screens/menu/Menu";
import { gridContentSize, hitTestTile, resolveZoom, SystemLayout } from "./screens/grid/layout";
import { buildInstanceMenu, buildStartMenu, composeWindowTitle, trackerCartLabel, type MenuContext } from "./screens/menu/menuDefs";
import { watchRomFiles } from "./screens/menu/assetRom";
import type { MenuTree } from "@retroplug/ui/menu";
import { isMenuModalActive } from "./screens/menu/menuModal";
import { buildKeyToAction, buildGamepadToAction, KEY_ESCAPE } from "../src/keyCodes";
import { resolveDropAction } from "../src/fileDrop";
import { createUiHost } from "./host/uiHost";
import { contributedActionIds, contributedActions } from "./host/menuContributions";
import { windowViewOrReport, windowViewOf } from "./host/viewContributions";
import { runActions } from "./input/appActions";
import { withActionDefaults } from "../src/bindingMap";
import { ViewWindow } from "./views/ViewWindow";
import { useGridCells } from "./views/SideViews";
import { closeFiles, filesFocus, filesHeld, filesOpen, pruneFiles, storagesKnown } from "./views/files/filesState";
import { viewAppliesTo } from "./views/viewSession";
import { resolveTracker } from "../src/trackerRegistry";

const MOUSE_BUTTON_RIGHT = 2; // DPF kMouseButtonRight (left=1, right=2, middle=3) — the "mouse" bus button field

export function App() {
  const stores = useStores();
  // A commit to the registries (a pack's rows, builders, actions, views) re-renders the app: the menus are built from
  // them on every render, and the action maps below are memoised over the registry's list.
  useContributionsVersion();
  usePackStatusRevision(); // an install, remove or keep re-renders: Settings > Packs draws what is true now
  const systems = useSystems();
  const cells = useGridCells(systems);
  // The Files view's session state: the cell that has the keyboard (held), which cells are open, and the storage
  // answers the System submenu's rows are built from (the menu rebuilds when one arrives).
  useSyncExternalStore(filesFocus.subscribe, filesFocus.get);
  useSyncExternalStore(filesOpen.subscribe, filesOpen.get);
  useSyncExternalStore(storagesKnown.subscribe, storagesKnown.get);
  const held = filesHeld((id) => stores.project.systems.currentId(id));
  // A project dropped on the window or a removed system must not leave a stale focus that swallows every key.
  useEffect(() => pruneFiles((id) => stores.project.systems.currentId(id)), [stores, systems]);
  useEffect(() => watchRomFiles(stores.project.systems), [stores]); // the menu's ROM caches follow the files
  usePackHints(systems); // a ROM a cart pack matches gets a Suggested Pack row; the row's data re-renders the app
  const settings = useProjectSettings();
  const userConfig = useUserConfig();
  const recent = useRecent();
  const bindings = useBindings();
  const sink = useSinkGroup();
  const windowSize = useWindowSize();
  const closeGuard = useCloseGuard(stores);
  const modals = useProjectModals(stores);
  const browser = useFileBrowser(stores); // in-app file browser overlay (openFileBrowser)
  const songImport = useSongImport(stores);
  useSongWatch(stores); // records the focused cart's song in Recent when it changes (incl. loads made inside the cart)
  useSramAutoSave(stores); // mirrors each battery to its .sav under the Continuous preference (no-op otherwise)
  useJobPump(stores); // settles capability jobs as their completions arrive (no native call while none is pending)
  const version = useMemo(() => stores.backend.version(), [stores.backend]); // static; shown in the menu title

  const [menuOpen, setMenuOpen] = useState(true);
  const [menuSystemId, setMenuSystemId] = useState<number | null>(null);
  // The window view that is open, if any: its id and the system it is showing. It replaces the grid but is NOT an
  // input overlay - the cart keeps playing and keys still reach its joypad, so it doesn't gate `playing`.
  //
  // `host.views.open` looks the id up in the generated registry, so every window view is a package's.
  const [openView, setOpenView] = useState<{ id: string; systemId: number } | null>(null);
  // The UI's host (docs/modular-graph-phase-f4b-design.md section 3.2), built once over the stores: the groups a cart's
  // or a console's UI code reaches the shell through. Its `views` group opens the generated registry's window views,
  // and its import picker is useSongImport's overlay, which is resolved against the live system an import names rather
  // than the snapshot the caller held.
  const beginImport = useCallback(
    (sys: SystemInfo, source: Uint8Array): void => {
      const live = stores.project.systems.view().find((s) => s.id === sys.id);
      if (live) songImport.begin(live, source);
    },
    [stores, songImport.begin],
  );
  const openViewOf = useCallback(
    (id: string, systemId: number): void => {
      const open = windowViewOrReport(id);
      if ("report" in open) {
        console.warn(open.report);
        return;
      }
      const sys = stores.project.systems.view().find((s) => s.id === systemId);
      if (!sys) {
        console.warn(`[views] ${id} was asked for the system ${systemId}, which is not in the project`);
        return;
      }
      if (!viewAppliesTo(open.view, sys)) {
        console.warn(`[views] ${id} does not apply to the system ${systemId}`);
        return;
      }
      setOpenView({ id, systemId });
    },
    [stores],
  );
  const uiHost = useMemo(
    () => createUiHost(stores, { views: { open: openViewOf }, beginImport, menuOpen }),
    [stores, beginImport, openViewOf, menuOpen],
  );
  // The product's UI services: the devices whose state lives in the native host (the N8 Pro's card job, a control
  // surface's scan and its startup restore) started, subscribed and polled at their own cadences.
  useUiServices(uiHost);
  // Everything that lives in the native host rather than a store is a package's UI service now (`useUiServices`):
  // the audio device's settings, the MIDI stream's ports and the host transport, each subscribed or polled by the
  // package that owns it, so this file names none of them.
  // The cartridge sound chip sits at ONE level, whether you are hearing the emulator or a real console: a system's
  // "Expansion Volume" knob drives the core's expansion channels, and the driven cart's node carries the same value as
  // its own `expansionVolume` param, which the node sends to the cart's master-volume register (and again on every
  // reconnect). The graph does that; the UI pushes nothing.

  const empty = systems.length === 0;
  // The full-window overlay that owns the window + input, if any. Priority order: the file browser first (a
  // browse can be raised from a modal - relink → Locate - so it must sit above it), then the close prompt,
  // the project modals, the song import. The same order decides what Esc cancels.
  const overlay = topOverlay([browser, closeGuard, modals, songImport]);
  const overlayActive = overlay !== null; // a stable effect dep (the hooks return a fresh object each render)
  // "In play": a tile is showing and no menu/overlay owns input. Gates game input AND the cycle actions.
  const playing = !empty && !menuOpen && !overlay && !held;
  // App-action lookups (open menu / cycle instances, and each package's contributed actions), rebuilt only when the
  // profile changes. The profile is filled with the contributed actions' defaults first (design 5.6), so an id the
  // user has never edited reads its default; a `[]` the user wrote stays empty. The value is a LIST per key: one press
  // can carry the shell's action and a package's, and each runs.
  // The registry's list: the same array until a commit adds actions, so a stable dep.
  const actionIds = contributedActionIds();
  const actionBindings = useMemo(
    () => withActionDefaults(bindings, contributedActions().map((entry) => entry.action)),
    [bindings, actionIds],
  );
  const keyToAction = useMemo(
    () => buildKeyToAction(actionBindings.keyboardActions, actionIds),
    [actionBindings, actionIds],
  );
  const padToAction = useMemo(
    () => buildGamepadToAction(actionBindings.gamepadActions, actionIds),
    [actionBindings, actionIds],
  );
  const resolvedZoom = resolveZoom(settings.zoom, userConfig.defaultZoom);

  // The standalone OS window title: version + the focused tracker cart's "<song> - <ROM name>" when one is
  // loaded (LSDj / risa), else the project's display name (its own name, else the one derived from the
  // systems). Re-renders on the project channel (load / adopt / name / new / focus / song-load). Pushed to
  // native via the __rp_setWindowTitle seam (inert elsewhere).
  const focusedSys = systems.find((s) => s.id === stores.project.systems.focused());
  const cartLabel = focusedSys ? trackerCartLabel(stores.backend, focusedSys) : null;
  const windowTitle = composeWindowTitle(version, stores.project.displayName(), cartLabel);

  // Menu-open invariant on empty transitions: empty → the start menu (always open); first system → close.
  useEffect(() => {
    setMenuOpen(empty);
    if (empty) setMenuSystemId(null);
  }, [empty]);

  // Keep the instance menu on its system: re-anchor it when an in-place rebuild gave the system a new id,
  // and CLOSE it when the system is gone for good. Leaving a dead id in place used to strand the menu
  // open-but-invisible, so the next Esc was spent closing a menu nobody could see.
  useEffect(() => {
    if (!menuOpen || menuSystemId == null) return;
    const cur = stores.project.systems.currentId(menuSystemId);
    if (cur === menuSystemId) return;
    if (cur === null) {
      setMenuOpen(empty);
      setMenuSystemId(null);
    } else {
      setMenuSystemId(cur);
    }
  }, [menuOpen, menuSystemId, systems, empty]);

  // Only one Menu takes input: a Files cell that gets the keyboard while the instance menu is open (a click on it)
  // closes the instance menu, so the cell's Menu claims the keypad in the commit that removes the other.
  useEffect(() => {
    if (held && menuOpen && !empty) {
      setMenuOpen(false);
      setMenuSystemId(null);
    }
  }, [held, menuOpen, empty]);

  // Close any window view whose system goes away (removed, or the project reloaded): a stale id would otherwise
  // strand the UI on a screen with nothing to draw. The check is generic over the open view, not the HD player alone.
  useEffect(() => {
    if (openView != null && !systems.some((sys) => sys.id === openView.systemId)) setOpenView(null);
  }, [openView, systems]);

  // Idle: point the keypad at the sink when the grid shows without a menu. Not while a modal overlay owns
  // the keypad (close prompt / project modal) — else closing the menu to raise one steals its focus.
  useEffect(() => {
    if (!empty && !menuOpen && !overlayActive && !held && sink) setKeyboardGroup(sink);
  }, [empty, menuOpen, sink, overlayActive, held]);

  // Fit the window to the grid when the instance count / zoom / layout changes. Deliberately NOT reactive to
  // windowSize: re-asserting the size on every observed resize fights a host/compositor that reverts our
  // size (Renoise on XWayland snaps its embed back to 480×432, and re-requesting just oscillated forever),
  // and can't help where it matters anyway — after a drag Hyprland ignores client resizes entirely. So we set
  // the size on a real change and otherwise leave the window to fitZoom. The initial size is also applied
  // pre-map by the editor (PluginUI::applyInitialWindowSize) so the window opens correct.
  useEffect(() => {
    if (empty || isWindowSizeControlled()) return;
    const { width, height } = gridContentSize(cells.length, settings.layout as SystemLayout, resolvedZoom);
    requestWindowSize(width, height);
  }, [empty, cells.length, settings.layout, resolvedZoom]);

  // Keep the OS window title in sync with the project name / version.
  useEffect(() => setWindowTitle(windowTitle), [windowTitle]);

  // Open/close the instance menu. NOT the overlay-cancel path (that's hardwired to Esc below): the start menu
  // is always open, and a capture/prompt modal owns the press (Menu handles it) via the isMenuModalActive
  // deferral — load-bearing so a gamepad rebind can bind the open-menu button instead of the toggle fighting it.
  const toggleMenuCore = () => {
    if (empty) return;
    if (isMenuModalActive()) return;
    if (menuOpen) {
      setMenuOpen(false);
      setMenuSystemId(null);
    } else {
      filesFocus.set(null); // the menu takes the keyboard; a Files cell does not keep it
      setMenuSystemId(stores.project.systems.focused());
      setMenuOpen(true);
    }
  };

  // Dispatch a resolved press's action ids: the shell's three (open/close the menu, or cycle the focused instance,
  // the cycles only in play), then each contributed action, which gets the focused system or null on the start screen.
  // A contributed action does not fire while the menu is modal (a text prompt, or a capture row armed): the prompt
  // takes the printable codes off the same key bus, so a letter a user types there must not also run a package's action
  // (design section 7, E10). OpenMenu defers the same way for its own reason; the shell's other two keep today's
  // behaviour.
  const runResolved = (ids: readonly string[]): void => {
    runActions(
      ids,
      {
        OpenMenu: toggleMenuCore,
        CycleNext: () => {
          if (playing) stores.project.systems.focusNext(1);
        },
        CyclePrev: () => {
          if (playing) stores.project.systems.focusNext(-1);
        },
      },
      isMenuModalActive() ? [] : contributedActions(),
      uiHost,
      empty || focusedSys?.placeholder ? null : stores.project.systems.focused(),
    );
  };

  useNativeEvent("key", (key, press) => {
    if (!press) return;
    // Esc always cancels an active overlay — a universal back, independent of the (rebindable) OpenMenu key.
    if (key === KEY_ESCAPE) {
      if (overlay) return void overlay.onClose();
      if (openView != null) return void setOpenView(null); // a window view → back to the grid
    }
    if (overlay) return; // an overlay owns input; actions don't fire under it
    if (held) {
      // A Files cell owns the keys. Menu has no keyboard Esc of its own, so Esc closes the cell here, which hands the
      // keyboard back to play, unless a prompt open in the cell's Menu is the one to take it (it cancels the prompt and
      // keeps the focus). Closed rather than left unfocused: a keyboard or a pad has no way back into an open cell.
      const focused = filesFocus.get();
      if (key === KEY_ESCAPE && !isMenuModalActive() && focused !== null) {
        const currentId = (id: number) => stores.project.systems.currentId(id);
        closeFiles(currentId(focused) ?? focused, currentId);
      }
      return;
    }
    runResolved(keyToAction.get(key) ?? []);
  });
  // Gamepad app actions. Overlays (close prompt / project modal) render a <Menu>, so they're cancelled by the
  // Menu B button — the gamepad handler just defers under them.
  useNativeEvent("gamepad-button", (_pad, name, press) => {
    if (!press) return;
    if (overlay || held) return;
    runResolved(padToAction.get(name) ?? []);
  });

  // Right-click an instance → open its menu (anchored to the clicked tile, which also becomes focused). The
  // native editor emits the "mouse" bus as [button, press, x, y]; a left click already focuses/opens rows via
  // LVGL, so we act only on the right button. Ignored on the start screen (its menu is always open) and while
  // a capture/prompt or a full-window overlay owns input.
  useNativeEvent("mouse", (button, press, x, y) => {
    if (button !== MOUSE_BUTTON_RIGHT || !press) return;
    if (empty || isMenuModalActive() || overlay) return;
    const idx = hitTestTile(
      x, y, cells.length, settings.layout as SystemLayout, settings.zoom, userConfig.defaultZoom, windowSize,
    );
    if (idx == null) return; // must land on an instance
    const targetId = cells[idx].system.id; // a side panel anchors its own system's menu
    stores.project.systems.setFocus(targetId); // focus the right-clicked instance, then anchor its menu
    filesFocus.set(null);
    setMenuSystemId(targetId);
    setMenuOpen(true);
  });

  // Drag-and-drop: a dropped ROM / .sav / project routes by instance count. On the start screen or a
  // single instance it loads as a project (the guarded "Load…" behaviour); in a multi-instance project it
  // cold-boot replaces the tile under the cursor (falling back to the focused tile), or loads a bare .sav
  // into that tile. The native editor pushes the OS drop onto the "file-drop" channel (newline-joined
  // paths + window-space x/y); inert in the headless harness, which never emits it.
  // The latest handler, so a drop repeated once its pack is installed reads the systems as they are then.
  const dropRef = useRef<(paths: string[], x: number, y: number, offer: boolean) => void>(() => {});
  useNativeEvent("file-drop", (joined, x, y) => {
    const paths = String(joined ?? "").split("\n").filter((p) => p.length > 0);
    if (paths.length === 0) return;
    dropRef.current(paths, x, y, true);
  });
  // Assigned during render on purpose: the handler must read this render's systems, and nothing renders from it.
  dropRef.current = (paths, x, y, offer) => {
    // A drop onto a side panel counts as no tile (a ROM replaces a system, never a panel): the focused tile takes it.
    const hit = hitTestTile(
      x, y, cells.length, settings.layout as SystemLayout, settings.zoom, userConfig.defaultZoom, windowSize,
    );
    const idx = hit != null && cells[hit].kind === "system" ? hit : null;
    const targetId = idx != null ? cells[idx].system.id : stores.project.systems.focused();
    const target = systems.find((s) => s.id === targetId);
    const action = resolveDropAction(
      stores.backend,
      {
        count: systems.length,
        targetId,
        onTile: idx != null,
        targetSongExtensions: target ? (resolveTracker(target.roles)?.songImport?.extensions ?? []) : [],
        siblingRom: (sav) => stores.project.systems.resolveSiblingRom(sav),
      },
      paths,
    );
    switch (action.type) {
      case "loadProject":
        modals.loadProject(action.path);
        break;
      case "loadRom":
        modals.loadRomAsProject(action.romPath, action.explicitSav);
        break;
      // Both replace what the target cart holds, so an unsaved work-RAM song there is offered a save first.
      case "replace":
        modals.guardSongReplace(action.id, () =>
          stores.project.systems.replaceSystem(action.id, action.romPath, action.explicitSav ? { explicitSav: action.explicitSav } : undefined),
        );
        break;
      case "loadSram":
        modals.guardSongReplace(action.id, () => stores.project.systems.loadSram(action.id, action.sav));
        break;
      case "patchSongs": {
        const sys = systems.find((s) => s.id === action.id);
        const importer = sys ? resolveTracker(sys.roles)?.songImport : undefined;
        if (sys && importer) importer.import(uiHost, sys, action.paths);
        break;
      }
      case "pairSav":
        void stores.fileSelection.pairDroppedSav(action.sav).then((rom) => {
          if (rom) modals.loadRomAsProject(rom, action.sav);
        });
        break;
      // A file no installed pack opens: when the index has a pack that would, offer it, and run this drop again once
      // it is loaded. A file the index does not match stays ignored.
      case "ignore": {
        // Offer for the first unclassified file the index has a pack for; a stray readme beside a ROM is passed over.
        const unclassified = offer ? (action.paths ?? []) : [];
        void (async () => {
          for (const path of unclassified) {
            if (await modals.offerRom(path, () => dropRef.current(paths, x, y, false), "drop")) break;
          }
        })();
        break;
      }
    }
  };

  // Game input: route keyboard/gamepad to the focused instance's joypad only while in play (a tile showing,
  // no menu/overlay) — otherwise arrows/Enter belong to menu navigation.
  // A placeholder has no core to press a button on: the input goes to the focused system only when it is live.
  useGameInput({ active: playing && !focusedSys?.placeholder, focusedId: stores.project.systems.focused() });
  useGamepadInput({ active: playing && !focusedSys?.placeholder, focusedId: stores.project.systems.focused() });

  // Exit (standalone Exit menu row): route through the SAME native close path the window-close button
  // uses — __rp_onCloseRequested raises the unsaved-changes prompt and vetoes when dirty; a clean project
  // quits immediately via __rp_quitWindow. Inert in a DAW / the harness (neither global installed).
  const requestExit = (): void => {
    const veto = native.__rp_onCloseRequested?.() ?? false;
    if (!veto) native.__rp_quitWindow?.();
  };

  const ctx: MenuContext = {
    stores,
    host: uiHost,
    settings,
    userConfig,
    bindings,
    systems,
    recent,
    version,
    newProject: modals.newProject,
    notify: modals.notify,
    loadProject: modals.loadProject,
    loadRomAsProject: modals.loadRomAsProject,
    offerRom: modals.offerRom,
    offerPacks: modals.offerPacks,
    packHints: hintFor,
    packRoms: () => currentPackRoms(stores.backend),
    guardSongReplace: modals.guardSongReplace,
    requestExit,
    beginSongImport: beginImport,
  };

  // A full-window overlay (file browser / close prompt / project modal / song import) draws above
  // everything and owns the keypad; the start menu (empty project) is the same full-window menu, always open.
  if (overlay) return <FullWindowMenu size={windowSize} zoom={resolvedZoom} tree={overlay.tree} onClose={overlay.onClose} />;
  if (empty) return <FullWindowMenu size={windowSize} zoom={resolvedZoom} tree={buildStartMenu(ctx)} onClose={() => {}} />;

  // A window view takes the whole window in place of the grid. A stale id (its system was removed, or the project
  // reloaded) falls through to the grid here and is cleared by the effect above.
  if (openView != null && systems.some((sys) => sys.id === openView.systemId)) {
    const { width, height } = windowSize;
    const view = windowViewOf(openView.id);
    if (view) {
      const system = systems.find((sys) => sys.id === openView.systemId) ?? null;
      return (
        <ViewWindow
          view={view}
          host={uiHost}
          system={system}
          systemId={openView.systemId}
          width={width}
          height={height}
        />
      );
    }
  }

  // The anchor FOLLOWS its system through an in-place rebuild (a keep-open row like FM Audio resets the
  // cart, which comes back under a new id): resolved here so this render already shows the rebuilt cart's
  // menu, and synced into state by the effect above.
  const anchorId = menuOpen && menuSystemId != null ? stores.project.systems.currentId(menuSystemId) : null;
  const anchored = anchorId != null ? systems.find((sys) => sys.id === anchorId) : undefined;
  const menuTree = anchored ? buildInstanceMenu({ ...ctx, system: anchored }) : undefined;
  return (
    <SystemGrid
      host={uiHost}
      menuSystemId={menuTree ? anchorId : null}
      menuTree={menuTree}
      onMenuClose={() => {
        setMenuOpen(false);
        setMenuSystemId(null);
      }}
    />
  );
}

/** A <Menu> filling the window on a black backdrop: every overlay, and the start menu. */
function FullWindowMenu({
  size,
  zoom,
  tree,
  onClose,
}: {
  size: { width: number; height: number };
  zoom: number;
  tree: MenuTree;
  onClose: () => void;
}) {
  const { width, height } = size;
  return (
    <Box style={{ width, height, "background-color": "#000000" }}>
      <Menu width={width} height={height} zoom={zoom} tree={tree} onClose={onClose} />
    </Box>
  );
}
