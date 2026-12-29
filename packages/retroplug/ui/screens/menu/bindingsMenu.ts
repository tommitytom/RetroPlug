// The keyboard and gamepad bindings editors.

import { contributedActions } from "../../host/menuContributions";
import { defaultBindingMap, withActionDefaults, type BindingMap } from "../../../src/bindingMap";
import { keyDisplayName } from "../../../src/keyCodes";
import { isValidProfileName, isValidProfileChar } from "../../../src/bindingsStore";
import type { MenuItem } from "@retroplug/ui/menu";
import { action, cycler, separator, submenu } from "@retroplug/ui/menu";
import type { MenuContext } from "./menuContext";

// GB button display/edit order (mirrors the legacy bindings editor).
const GB_BUTTONS = ["Right", "Left", "Up", "Down", "A", "B", "Select", "Start"];

// The rebindable app actions (AppAction id → display label), shown below the GB buttons in each channel's
// editor. Same capture plumbing as a GB row, but written into the keyboardActions/gamepadActions section.
const APP_ACTION_ROWS: { id: string; label: string }[] = [
  { id: "OpenMenu", label: "Open Menu" },
  { id: "CycleNext", label: "Cycle Instances" },
  { id: "CyclePrev", label: "Cycle Instances (Back)" },
];

type BindingsChannel = "keyboard" | "gamepad";

/** The bindings editor for one channel: a profile switcher, one capture row per GB button (Enter arms, the
 *  next key/button rebinds, Backspace clears), a channel reset, and named-profile management (New / Rename /
 *  Delete). Write-through / edit-active — every edit + profile switch re-resolves and the live joypad follows
 *  via useGameInput / useGamepadInput. Both channels share this; only the active profile, the channel key,
 *  and the capture source differ. */
export function bindingsChildren(ctx: MenuContext, channel: BindingsChannel): MenuItem[] {
  const bindings = ctx.stores.bindings;
  const userConfig = ctx.stores.userConfig;
  const kbName = ctx.userConfig.activeKeyboardBindings;
  const gpName = ctx.userConfig.activeGamepadBindings;
  const activeName = channel === "keyboard" ? kbName : gpName;
  const setActive = (n: string): boolean =>
    channel === "keyboard" ? userConfig.setActiveKeyboardBindings(n) : userConfig.setActiveGamepadBindings(n);
  const profiles = bindings.availableProfiles();
  const chMap = ctx.bindings[channel]; // resolved active channel map — recomputed each render
  // Distinct id prefix per channel; "bind" for keyboard keeps its existing row ids stable.
  const idp = channel === "keyboard" ? "bind" : "bind-gp";
  const label = channel === "keyboard" ? "Keyboard" : "Gamepad";

  const actionsKey: "keyboardActions" | "gamepadActions" = channel === "keyboard" ? "keyboardActions" : "gamepadActions";
  // The active app-action map, filled with the contributed actions' defaults first (design 5.6): a profile with no
  // entry for a contributed id shows the action's default, and only an id the user wrote (a key or `[]`) is theirs.
  const contributed = ctx.actions ?? contributedActions();
  const actMap = withActionDefaults(ctx.bindings, contributed.map((entry) => entry.action))[actionsKey];

  // The bound-names half of a row label ("-" when unbound). Gamepad names are the raw SDL names and show
  // as-is; keyboard names get their display form, so a space reads "Space" rather than an invisible glyph.
  const shown = (names: string[] | undefined) =>
    names?.length ? (channel === "keyboard" ? names.map(keyDisplayName) : names).join(", ") : "-";

  const withChannel = (m: BindingMap, chan: Record<string, string[]>): BindingMap =>
    channel === "keyboard" ? { ...m, keyboard: chan } : { ...m, gamepad: chan };
  const write = (edit: (m: BindingMap) => BindingMap) => {
    const map = bindings.loadProfile(activeName) ?? defaultBindingMap();
    bindings.saveProfile(activeName, edit(map));
  };
  const setBtn = (btn: string, vals: string[]) => write((m) => withChannel(m, { ...m[channel], [btn]: vals }));
  const setAction = (id: string, vals: string[]) => write((m) => ({ ...m, [actionsKey]: { ...m[actionsKey], [id]: vals } }));

  // Create a named copy of the current bindings and make it active. Errors surface in the prompt's red line.
  const newProfile = (raw: string): string | null => {
    const n = raw.trim();
    if (!isValidProfileName(n)) return "Invalid name (A-Z, 0-9, _, -).";
    if (profiles.includes(n)) return "Profile already exists.";
    const cur = bindings.loadProfile(activeName) ?? defaultBindingMap();
    if (!bindings.saveProfile(n, { ...cur, name: n })) return "Save failed.";
    setActive(n);
    return null;
  };
  const renameActive = (raw: string): string | null => {
    const n = raw.trim();
    if (n === activeName) return null; // no-op rename
    if (!isValidProfileName(n)) return "Invalid name (A-Z, 0-9, _, -).";
    if (profiles.includes(n)) return "Profile already exists.";
    return bindings.renameProfile(activeName, n) ? null : "Rename failed."; // repoints the active ref
  };
  // Deletable = neither active channel's profile, so nothing shown is un-deletable.
  const deletable = profiles.filter((p) => p !== kbName && p !== gpName);
  const deleteChildren: MenuItem[] = deletable.length
    ? deletable.map((p) => ({
        id: `${idp}-del-${p}`,
        label: p,
        kind: "prompt" as const,
        keepOpen: true,
        prompt: {
          title: `Delete profile "${p}"?`,
          hint: "Enter to delete  |  Esc to cancel",
          confirm: true,
          onConfirm: () => {
            bindings.deleteProfile(p);
            return null;
          },
        },
      }))
    : [action(`${idp}-del-none`, "(no other profiles)", () => {})];

  const captureRows: MenuItem[] = GB_BUTTONS.map((btn) => ({
    id: `${idp}-${btn}`,
    label: `${btn}: ${shown(chMap[btn])}`,
    kind: "capture" as const,
    keepOpen: true,
    capture: {
      source: channel,
      onCapture: (name: string) => setBtn(btn, [name]),
      onClear: () => setBtn(btn, []),
    },
  }));

  // The app-action rows: the shell's three (Open Menu / Cycle Instances / Cycle Instances (Back)), then one per
  // contributed action in registration order. Same capture plumbing as a GB row, written into the actions section
  // under the action's own id (a dot included, which nothing here or in Menu parses). The "<label>: " head is kept so
  // Menu's "Press a key/button…" swap works.
  const actionRows: MenuItem[] = [
    ...APP_ACTION_ROWS.map((a) => ({ id: a.id, label: a.label })),
    ...contributed.map(({ action }) => ({ id: action.id, label: action.label })),
  ].map((a) => ({
    id: `${idp}-act-${a.id}`,
    label: `${a.label}: ${shown(actMap[a.id])}`,
    kind: "capture" as const,
    keepOpen: true,
    capture: {
      source: channel,
      onCapture: (name: string) => setAction(a.id, [name]),
      onClear: () => setAction(a.id, []),
    },
  }));

  return [
    cycler(`${idp}-profile`, "Profile", profiles, Math.max(0, profiles.indexOf(activeName)), (n) => setActive(profiles[n])),
    separator(`${idp}-sep-top`),
    ...captureRows,
    separator(`${idp}-sep-actions`),
    ...actionRows,
    separator(`${idp}-sep-reset`),
    // This channel only — the GB buttons AND the app actions — preserving the profile's OTHER channel.
    action(`${idp}-reset`, `Reset ${label} to Defaults`, () =>
      write((m) => ({ ...withChannel(m, defaultBindingMap()[channel]), [actionsKey]: defaultBindingMap()[actionsKey] })),
    ),
    separator(`${idp}-sep-mgmt`),
    { id: `${idp}-new`, label: "New Profile...", kind: "prompt", keepOpen: true, prompt: { title: "New profile name:", filter: isValidProfileChar, onConfirm: newProfile } },
    { id: `${idp}-rename`, label: "Rename...", kind: "prompt", keepOpen: true, prompt: { title: `Rename "${activeName}" to:`, initial: activeName, filter: isValidProfileChar, onConfirm: renameActive } },
    submenu(`${idp}-delete`, "Delete Profile", deleteChildren),
  ];
}
