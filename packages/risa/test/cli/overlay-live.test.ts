// The risa debug overlay's readout over a LIVE core: the released 2.2.1 PAL ROM is booted, and the views half's readout
// (the one the overlay strip draws) reads the system's work RAM and its ROM and names the version it identifies, as the
// strip shows it. The readout's lines over synthetic RAM and the toggle are ui-views.test.ts's. Skips, counted, when
// the resources tree (`-- --resources <dir>`) holds no released ROM.
// Moved from packages/retroplug/test-ui/risa-overlay.test.ts's readout half (part 6d-1).
import { test, expect, bootSession, MemoryRegion } from "retroplug-cli";
import { app, releasedRom, stage, viewsHalf } from "./rig.js";

const s = bootSession();
const { identifyRisaVersion } = await app();
const { overlayView } = await viewsHalf();

/** A host member the readout never calls: a view reaching for one more fails here. */
function unused(): never {
  throw new Error("the readout called a host member it does not use");
}

test("the overlay's readout names the version identified from the live PRG", () => {
  const rom = releasedRom(s, "2.2.1");
  const path = stage(s, "overlay-live.nes", rom);
  const id = s.project.systems.addSystem(path);
  expect(id != null).toBe(true);
  try {
    s.audio.renderAudio(1000); // boot + settle

    // The version the cart carries, read from the PRG the core is running.
    const prg = s.backend.readMemory(id!, MemoryRegion.Rom)!;
    expect(identifyRisaVersion(prg)).toBe("2.2.1");

    // The readout's host: the session's own files, system list and work RAM.
    const view = s.project.systems.view().find((v) => v.id === id)!;
    const system = { ...view, placed: view.roles.map((r) => r.kind) };
    expect(overlayView.when?.(system)).toBeTruthy();
    const host = {
      files: {
        readFile: (p: string) => s.backend.readFile(p),
        readPrefix: unused,
        writeFile: unused,
        writeFileAtomic: unused,
        fileExists: unused,
      },
      systems: {
        view: () => [system],
        readRam: (sid: number) => s.backend.readRam(sid),
        readSram: unused,
        setRoleConfig: unused,
        reload: unused,
        loadSram: unused,
        savPathOf: unused,
        nodeIdOf: unused,
        drivenCart: unused,
        stageNodeMidi: unused,
        capability: unused,
      },
    };
    const sampler = overlayView.body.kind === "readout" ? overlayView.body.open(host, id!) : null;
    expect(sampler != null).toBeTruthy();
    const frame = sampler!.sample();
    console.log(`[overlay-live] ${JSON.stringify(frame)}`);
    expect(frame != null).toBeTruthy();
    expect(frame.lines.length).toBe(3);
    expect(frame.lines[1].includes("v2.2.1")).toBe(true); // the version identified from the live image
  } finally {
    s.project.systems.removeSystem(id!);
  }
});
