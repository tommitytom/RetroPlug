// useSramAutoSave - drive the Continuous SRAM auto-save preference.
//
// This is SramAutoSaver.pump()'s caller. Without one the "Continuous" setting, offered in Settings and persisted
// in the user config, gives a user who picks it (believing their battery is mirrored to disk as they work)
// exactly the same protection as OnProjectSave.
//
// Same shape as useSongWatch: a frame-tick counter, one long-lived saver in a ref. pump() self-gates on
// the preference, so OnProjectSave costs one enum read per poll and nothing else.
//
// Editor-driven, like the file watcher and the song watch: a DAW instance whose editor is closed mirrors
// nothing until it's opened again. (The battery still reaches disk on project save via flushDirtySram.)

import { useRef } from "react";

import type { AppStores } from "../../src/appStores";
import { SramAutoSaver } from "../../src/sramAutoSave";
import { useFrameDivider } from "@retroplug/ui-react";

// ~2 s at 60 fps. Deliberately slower than useSongWatch's 0.5 s: that polls a header-only name parse,
// whereas a battery check can reach sramSignature's full encodeSong(decodeSong(...)) round-trip. The raw
// hash gate in SramAutoSaver keeps the steady state to one whole-battery FNV, and 2 s is a small window
// of exposure against a crash while staying invisible in a profile.
const POLL_FRAMES = 120;

export function useSramAutoSave(stores: AppStores): void {
  const saver = useRef<SramAutoSaver | null>(null);
  saver.current ??= new SramAutoSaver(stores.backend, stores.project.systems, stores.userConfig);

  useFrameDivider(POLL_FRAMES, () => {
    // One system per tick: bounded per-frame work, so a multi-cart project can't stall a frame.
    saver.current!.pump(1);
  });
}
