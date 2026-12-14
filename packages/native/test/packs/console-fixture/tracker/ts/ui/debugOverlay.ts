// A TEST FIXTURE: trackfix's debug overlay flag and the app action that flips it, a copy of risa's
// (risa's repo, ts/ui/debugOverlay.ts). It exists so the shell's action machinery has a second package's action on the
// same default key as risa's, which `overlay-actions` holds. Off at start and not persisted; the backtick flips it.
import { createSignal } from "@retroplug/ui/menu";
import type { UiAction } from "@retroplug/ui/contribution";

// A pack's halves are separate bundles, so the ui half (the action) and the views half (the overlay) each carry their
// own copy of this module; a module-level signal would be two flags. Both halves run in the one UI context, so the
// flag lives on its global object and whichever half loads first makes it. (A package linked into the product shares
// one module and needs none of this.)
const shared = globalThis as { __trackfixDebug?: ReturnType<typeof createSignal<boolean>> };

export const trackfixDebug = (shared.__trackfixDebug ??= createSignal(false));

export const trackfixDebugOverlay: UiAction = {
  id: "trackfix.debug-overlay",
  label: "trackfix Debug Overlay",
  keys: ["`"],
  run: () => trackfixDebug.set(!trackfixDebug.get()),
};
