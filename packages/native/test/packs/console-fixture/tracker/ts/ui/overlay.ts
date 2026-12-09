// A TEST FIXTURE: trackfix's debug overlay, one line `TRACKFIX <working name>` over every trackfix tile while its flag
// is on. It exists so the shell's tile readouts have a vehicle with no real cart; it copies risa's overlay
// (packages/risa/ts/ui/overlayView.ts): a readout whose sampler reads the system's RAM snapshot each frame. It is a
// readout, so it needs no React and its module is plain TypeScript.
import type { Host } from "@retroplug/core/host";
import { isPlaced } from "@retroplug/core/systemRoles";
import type { ReadoutFrame, TileView } from "@retroplug/ui/contribution";
import { TF_RAM, nameOf } from "../format";
import { trackfixDebug } from "./debugOverlay";

/** The overlay's line: the name in RAM bytes 11 to 14 once the cart has booted, `--` before. */
export function overlayLine(ram: Uint8Array): string {
  const booted = ram.length >= TF_RAM.LEN && ram[TF_RAM.BOOTED] === 1;
  return `TRACKFIX ${booted ? nameOf(ram.subarray(TF_RAM.NAME, TF_RAM.NAME + TF_RAM.NAME_LEN)) || "(unnamed)" : "--"}`;
}

export const overlayView = {
  id: "trackfix-overlay",
  label: "trackfix Debug Overlay",
  placement: "tile",
  visible: trackfixDebug,
  when: (sys) => isPlaced(sys, "trackfix"),
  body: {
    kind: "readout",
    open: (host: Host<"systems">, systemId: number) => ({
      sample: () => {
        const ram = host.systems.readRam(systemId);
        if (!ram) return undefined;
        const frame: ReadoutFrame = { lines: [overlayLine(ram)], playing: ram[TF_RAM.GATE] === 1 };
        return frame;
      },
    }),
  },
} satisfies TileView;
