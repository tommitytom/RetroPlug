// The confirm-on-Load gate against REAL cores + REAL carts - the twin of test/tracker/workingSongDirty.test.ts
// (which covers the byte-level corpus; risa's real-catalog half is its pack's
// working-dirty.test.ts). The thing only a
// booted core can prove:
//
//   1. NO FALSE POSITIVES ON A LIVE CART. LSDj is documented as rewriting working RAM every frame
//      (sramAutoSave.ts's whole reason for a semantic signature), so the risk is that the working song
//      drifts from its slot on its own and the prompt fires on every Load until users stop reading it.
//      The cart is verified LIVE (non-zero audio) so a "stable" result can't come from a dead core.
//
// Every cart is copied into the test's temp config dir first: the Load path WRITES the .sav, so pointing
// this at the shared resources tree would destroy the fixture's working song (which is exactly the bug
// under test, and exactly how it was destroyed once already).
import { test, expect, skip } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { RecentStore } from "../src/recentStore";
import { ProjectStore } from "../src/projectStore";
import { buildAppRegistry } from "../src/appHost";
import { mutateLiveSav } from "../src/tracker/liveSav";
import { lsdjSongCatalog } from "@retroplug/lsdj/lsdjSongCatalog";

declare const __RESOURCES_DIR__: string;
declare const __CONFIG_DIR__: string;

const LSDJ_ROM = __RESOURCES_DIR__ + "/roms/tripledipper942.gbc";
const LSDJ_SAV = __RESOURCES_DIR__ + "/roms/tripledipper942.sav";
const START = 7;

const peak = (a: Float32Array): number => {
  let m = 0;
  for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > m) m = v; }
  return m;
};

test("lsdj: a loaded song stays clean across 30s of PLAYBACK on a real core (no false positives)", () => {
  const be = createRealBackend();
  if (!be.fileExists(LSDJ_ROM) || !be.fileExists(LSDJ_SAV)) skip("no LSDj cart");

  // Copy - the Load below writes the .sav.
  const rom = __CONFIG_DIR__ + "/lsdj.gbc", sav = __CONFIG_DIR__ + "/lsdj.sav";
  expect(be.writeFileAtomic(rom, be.readFile(LSDJ_ROM)!)).toBeTruthy();
  expect(be.writeFileAtomic(sav, be.readFile(LSDJ_SAV)!)).toBeTruthy();

  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  const audio = createAudioDriver();
  expect(project.systems.addSystem(rom) != null).toBeTruthy();
  audio.renderAudio(3000);

  // working := slot 0 through the catalog's own load, so the two start provably identical.
  expect(mutateLiveSav(be, project.systems, project.systems.view()[0], (s) => lsdjSongCatalog.load(s, 0))).toBeTruthy();
  audio.renderAudio(2000);

  const id0 = project.systems.view()[0].id;
  expect(lsdjSongCatalog.workingSongDirty!(project.systems.readSram(id0)!)).toBe(false);

  // Start playback: this is what makes LSDj advance (and its clocks tick).
  audio.pressButton(id0, START, true);
  audio.renderAudio(100);
  audio.pressButton(id0, START, false);

  let sawAudio = false;
  for (const ms of [1000, 5000, 14000, 10000]) {
    const buf = audio.renderAudio(ms);
    if (peak(buf) > 0.001) sawAudio = true;
    const id = project.systems.view()[0].id;
    const live = project.systems.readSram(id);
    expect(live != null).toBeTruthy();
    // THE assertion: nothing the running cart does on its own may look like an unsaved edit.
    expect(lsdjSongCatalog.workingSongDirty!(live!)).toBe(false);
  }
  // Guards the guard: a silent/dead core would make the loop above pass trivially.
  expect(sawAudio).toBe(true);
  console.log("[working-dirty] lsdj: clean across 30s of verified playback");
});
