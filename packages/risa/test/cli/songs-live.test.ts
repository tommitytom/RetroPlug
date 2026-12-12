// M1 native smoke: prove the risa catalog reader works on bytes that came through RetroPlug's REAL
// readSram seam (not just a fixture file). Boot the released 2.2.1 PAL ROM with a risa-written v2 battery that carries
// a known song, read the live 64 KB WRAM back, and list it. Skips, counted, when the resources tree
// (`-- --resources <dir>`) holds no released ROM or risa-written battery.
// Moved from packages/retroplug/test-native/risa-songs.test.ts (part 6d-1).
import { test, expect, bootSession } from "retroplug-cli";
import { app, oracleFile, oracleJson, releasedRom, stage } from "./rig.js";

const s = bootSession();
const { listSongs } = await app();

test("risa catalog reader lists songs from a live battery via readSram", () => {
  const rom = releasedRom(s, "2.2.1");

  // A v2 battery carrying one known song - the same oracle-verified fixture the golden test uses; its name is the
  // golden's.
  const battery = oracleFile(s, "v2_blumarbl.bin");
  const songName: string = oracleJson(s, "v2_blumarbl")[0].name;

  const id = (s.project.systems.loadRom(stage(s, "songs.nes", rom), {
    explicitSav: stage(s, "songs.sav", battery),
  }) as { system: number }).system;
  expect(typeof id).toBe("number");
  expect(s.project.systems.view()[0].platform).toBe("nes");

  s.audio.renderAudio(1500); // boot + settle

  const sram = s.backend.readSram(id);
  expect(sram != null).toBeTruthy();
  expect(sram!.length).toBe(0x10000);

  const songs = listSongs(sram!);
  console.log(`[risa-songs] live battery lists ${songs.length} song(s): ${songs.map((x: any) => x.name).join(", ")}`);
  // The seeded current-format catalog survives the cold boot: the reader sees the known song via readSram.
  expect(songs.some((x: { name: string }) => x.name === songName)).toBeTruthy();
  s.project.systems.removeSystem(id);
});
