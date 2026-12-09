// A TEST FIXTURE: trackfix's debug overlay flag and the app action that flips it, a copy of risa's
// (packages/risa/ts/ui/debugOverlay.ts). It exists so the shell's action machinery has a second package's action on the
// same default key as risa's, which `overlay-actions` holds. Off at start and not persisted; the backtick flips it.
import { createSignal } from "@retroplug/ui/menu";
import type { UiAction } from "@retroplug/ui/contribution";

export const trackfixDebug = createSignal(false);

export const trackfixDebugOverlay: UiAction = {
  id: "trackfix.debug-overlay",
  label: "trackfix Debug Overlay",
  keys: ["`"],
  run: () => trackfixDebug.set(!trackfixDebug.get()),
};
