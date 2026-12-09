// The risa half of the render baseline's cases (render-baseline's four risa renders, render-chunks' risa case): a cart
// file, listed under risa in scripts/cart-tests.json, which leaves with risa. The cases and their records are the ones
// the baseline held when they lived in render-cases.ts; risa-render-baseline.test.ts and render-chunks.test.ts run
// them through the same engine-job path (render-cases.ts's renderCase).
//
// risa's ROM and its battery come from the fixture tree (RETROPLUG_RESOURCES_DIR): ecoli_soul to its HFF stop, at PAL
// and NTSC; blumarbl's split renders, fixed. The cases SKIP without them.
import { savBytes } from "@retroplug/risa/testFixtures";
import { type Backend, type RenderSpec } from "./render-cases";

declare const __RESOURCES_DIR__: string;

const RISA = __RESOURCES_DIR__ + "/roms/risa/risa-v2.2.1/risa-2.2.1-pal.nes";
const ECOLI = __RESOURCES_DIR__ + "/roms/risa/ecoli_soul.srm"; // a song whose last track HFFs (59 s at PAL)

const NES_CHANNELS = ["_square1", "_square2", "_triangle", "_noise", "_dmc"];
const NES_PINS = ["_pulse", "_tnd", "_expansion"];

const blumarblSav = (scratch: string) => `${scratch}-blumarbl.srm`;

export const RISA_CASES: RenderSpec[] = [
  {
    name: "risa/ecoli/hff/mix",
    spec: () => ({ rom: RISA, sav: ECOLI }),
    outputs: [""],
  },
  {
    name: "risa/ecoli/hff/region-ntsc/mix",
    spec: () => ({ rom: RISA, sav: ECOLI, roles: [{ kind: "mesen", config: { region: "ntsc" } }] }),
    outputs: [""],
  },
  {
    name: "risa/blumarbl/fixed-3s/channels",
    spec: (d) => ({ rom: RISA, sav: blumarblSav(d), songIndex: 0, durationMs: 3000, split: "channels" }),
    outputs: NES_CHANNELS,
    silent: ["_square1", "_triangle", "_dmc"], // its first three seconds play on the other two
  },
  {
    name: "risa/blumarbl/fixed-3s/pins",
    spec: (d) => ({ rom: RISA, sav: blumarblSav(d), songIndex: 0, durationMs: 3000, split: "pins" }),
    outputs: NES_PINS,
  },
];

export const risaCaseNamed = (name: string): RenderSpec => {
  const c = RISA_CASES.find((k) => k.name === name);
  if (!c) throw new Error(`no risa render case named ${name}`);
  return c;
};

/** The ROM and batteries the risa cases need, or why they are not all there. */
export function missingRisaFixture(be: Backend): string | null {
  const missing = [RISA, ECOLI].filter((p) => !be.fileExists(p));
  return missing.length ? `missing ${missing.join(", ")}` : null;
}

/** Write the battery the risa cases read under `scratch` (a path prefix of this run's own). */
export function writeRisaScratch(be: Backend, scratch: string): void {
  if (!be.writeFile(blumarblSav(scratch), savBytes("v2_blumarbl")))
    throw new Error(`cannot write ${blumarblSav(scratch)}`);
}
