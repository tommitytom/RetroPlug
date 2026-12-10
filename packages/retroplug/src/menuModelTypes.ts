// The shapes of the headless menu model (docs/downloadable-packs-part6b1-plan.md): the instance menu the UI composes,
// as data, and what running one of its rows did. The SDK's menuModel (cli/sdk.ts) hands them to a session and the
// model (ui/headless/menuModel.ts) builds them; cli/sdk-types.d.ts declares the same shapes for consumers, and
// cli/sdkSurfaceCheck.ts holds the two equal.

/** A verb of an actionCycler row, in the order Left/Right walks them. */
export interface MenuVerb {
  readonly id: string;
  readonly label: string;
  readonly keepOpen?: true;
}

/** A prompt row's overlay: what it asks, what it starts with, and how a keystroke is cased. */
export interface MenuPrompt {
  readonly title: string;
  readonly initial?: string;
  readonly hint?: string;
  readonly confirm?: true;
  readonly casing?: "mixed" | "upper";
}

/** One row of the composed menu, MenuItem's fields (packages/ui/ts/menu/menuTree.ts) without its callbacks. A flag is
 *  present only when true, as the item builders attach them. */
export interface MenuNode {
  readonly id: string;
  readonly label: string;
  readonly kind: "action" | "submenu" | "separator" | "cycler" | "actionCycler" | "capture" | "prompt";
  readonly disabled?: true;
  readonly keepOpen?: true;
  readonly warn?: true;
  readonly children?: readonly MenuNode[];
  readonly actions?: readonly MenuVerb[];
  readonly prompt?: MenuPrompt;
}

/** A system's instance menu: its title and rows. */
export interface MenuSnapshot {
  readonly title: string;
  readonly items: readonly MenuNode[];
}

/** How a row is run: the answers to the file dialogs it opens, in order; a dialog with no answer left is cancelled. */
export interface MenuRunOptions {
  readonly browse?: string | null | readonly (string | null)[];
}

/** A file dialog a row opened, with the options it opened with. */
export interface MenuDialog {
  readonly title: string;
  readonly patterns: readonly string[];
  readonly saving?: boolean;
  readonly defaultName?: string;
  readonly startDir?: string;
  readonly directory?: boolean;
}

/** MIDI a row staged at one node, by the node's raw id (`sys-<id>`, `cart-<id>`). */
export interface MenuStaged {
  readonly nodeId: string;
  readonly bytes: readonly number[];
}

/** What running a row did. */
export interface MenuRunResult {
  /** The id the anchored system goes by now (a rebuild gives it a new one); null once it is gone. */
  readonly system: number | null;
  /** Whether the menu stays open after the row, by the menu's rule (a verb's own keepOpen, else its row's). */
  readonly keepOpen: boolean;
  readonly dialogs: readonly MenuDialog[];
  readonly staged: readonly MenuStaged[];
  /** A prompt's answer: null accepted, a string the error its overlay would show. Absent for any other row. */
  readonly error?: string | null;
}

/** The instance menus of a session's systems, rebuilt from the stores on every call, as the UI rebuilds them per
 *  render. Rows are addressed by id (a composed menu's ids are unique); a verb of an actionCycler row by its own id. */
export interface MenuModel {
  /** System `systemId`'s instance menu. An id a rebuild replaced is followed; an absent one throws. */
  instance(systemId: number): MenuSnapshot;
  /** Enter on a row: an action's or a cycler's onSelect, a submenu's onOpen, an actionCycler's first verb, or the verb
   *  `id` names. Refuses a disabled or absent row, a prompt and a capture. */
  select(systemId: number, id: string, opts?: MenuRunOptions): Promise<MenuRunResult>;
  /** Left (-1) or Right (1) on a cycler. */
  cycle(systemId: number, id: string, dir: 1 | -1, opts?: MenuRunOptions): Promise<MenuRunResult>;
  /** Type `value` into a prompt row, through its casing and its filter, and confirm it. `value` replaces the field
   *  (as if it had been cleared first); a yes/no prompt takes no keys, so it confirms its `initial` (or "") whatever
   *  `value` is. */
  confirm(systemId: number, id: string, value: string, opts?: MenuRunOptions): Promise<MenuRunResult>;
  /** The project's own settings (layout, routings, zoom, its sections), as a plain JSON copy: read-only, so a test can
   *  hold that a row wrote none. */
  projectSettings(): Record<string, unknown>;
}
