// The row helpers and host gates more than one of the menu's topic modules uses.

import type { SystemView } from "../../../src/systemsStore";
import { shortenMiddle } from "../../../src/pathUtil";
import { savEditWouldDiscard } from "../../../src/tracker/liveSav";
import { native } from "../../host/nativeHooks";
import type { MenuItem } from "@retroplug/ui/menu";
import { action } from "@retroplug/ui/menu";
import type { MenuContext } from "./menuContext";

export const OFF_ON = ["Off", "On"]; // boolean toggles rendered as 2-value cyclers (Left/Right + Enter step)

/** True only in a standalone host (the SDL handheld build or the DPF JACK standalone), which installs
 *  __rp_isStandalone; a DAW-hosted editor and the headless harness leave it undefined. Gates the "Exit"
 *  row — a DAW owns the plugin window, so it must not offer to quit. */
export function isStandalone(): boolean {
  return native.__rp_isStandalone === true;
}

// --- item helpers -------------------------------------------------------------------------------------
/** A row that asks yes/no before running `run`, then closes the prompt. */
export function yesNoRow(id: string, label: string, title: string, hint: string, run: () => void): MenuItem {
  return {
    id,
    label,
    kind: "prompt" as const,
    keepOpen: true,
    prompt: {
      title,
      hint,
      confirm: true,
      onConfirm: () => {
        run();
        return null;
      },
    },
  };
}

/** `action`, behind a yes/no confirm when running it would throw away an unsaved working song that lives
 *  outside the battery (smsggdj). For the rows that REPLACE what the cart holds - Load SRAM, Load State,
 *  New SRAM, Replace / Remove Instance - so carrying the song across, as Reset does, would be wrong; but
 *  saying nothing lost the song. Asked when the menu is built, and only on a positive signal (see
 *  savEditWouldDiscard): elsewhere it is exactly `action`. Confirms BEFORE any file picker, as the Songs
 *  menu does, so cancelling the picker costs nothing. */
export function songGuardedAction(ctx: Pick<MenuContext, "stores">, sys: SystemView, id: string, label: string, run: () => void): MenuItem {
  if (!savEditWouldDiscard(ctx.stores.project.systems, sys)) return action(id, label, run);
  const title = `${label.replace(/\.\.\.$/, "")}? The working song has unsaved changes - they will be lost.`;
  return yesNoRow(id, label, title, "Enter to continue  |  Esc to cancel", run);
}

// Compose a "<prefix><dir>" menu label that stays on ONE line: the path is middle-elided so the whole label
// (plus the " >" LVGL appends to a submenu row) fits before it wraps. The budget is prefix-aware — a fixed
// path budget overflowed for a long prefix like "Default Render Dir: ", wrapping the row.
const DIR_LABEL_MAX = 38; // total label chars that fit on a row at the default window width (leaves room for " >")
export function dirLabel(prefix: string, dir: string): string {
  return `${prefix}${shortenMiddle(dir, Math.max(6, DIR_LABEL_MAX - prefix.length))}`;
}
