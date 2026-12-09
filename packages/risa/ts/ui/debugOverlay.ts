// risa's debug overlay flag and the app action that flips it: the risa twin of LSDj's (docs/modular-graph-phase-f4c
// design section 6.2). Off at start and not persisted, as the LSDj one is; the default backtick binding flips both.
import { createSignal } from "@retroplug/ui/menu";
import type { UiAction } from "@retroplug/ui/contribution";

// As a pack, the ui half (the action) and the views half (the overlay's `visible`) are bundled apart, so each would
// get a signal of its own from this module and the toggle would never reach the overlay. They load into one UI
// context, so the signal is kept on its global object, and whichever half loads first makes the one both read.
const shared = globalThis as { __rpRisaDebug?: ReturnType<typeof createSignal<boolean>> };
export const risaDebug = (shared.__rpRisaDebug ??= createSignal(false));

export const risaDebugOverlay: UiAction = {
  id: "risa.debug-overlay",
  label: "risa Debug Overlay",
  keys: ["`"],
  run: () => risaDebug.set(!risaDebug.get()),
};
