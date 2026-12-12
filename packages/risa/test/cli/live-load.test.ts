// Native cold-boot proof for Load-to-working: the battery loadSongToWorkingInSav produces is accepted by
// the REAL risa firmware and boots showing the loaded song. Boot the released 2.2.1 PAL ROM with a risa-written v2
// battery (one song, its name read from the golden), read the live 64 KB via readSram, Load song 0 into the working
// region, then cold-boot from it (a fresh load of the ROM over the produced battery) and confirm the firmware kept the
// working song (its name at bank-1 0x1E8C) and the catalog. Skips, counted, when the resources tree
// (`-- --resources <dir>`) holds no released ROM or risa-written battery.
// Moved from packages/retroplug/test-native/risa-load.test.ts (part 6d-1): the ROM is the released one, and the
// cold boot is a remove plus a load over the produced battery where the old seam swapped the battery in place.
import { test, expect, bootSession } from "retroplug-cli";
import { app, oracleFile, oracleJson, releasedRom, stage } from "./rig.js";

const s = bootSession();
const {
  loadSongToWorkingInSav, listSongs, decodeSongName, expandRecordToWorking, recordBytesAt, normalizeSaveContainer,
  CURRENT_LAYOUT,
} = await app();

const NAME_OFF = 0x2000 + 0x1e8c; // bank 1 (0x2000) + SONG_NAME_OFFSET: the working-song name
const CUR_ENTRY_OFF = 0x2000 + 0x1e94; // bank 1 + SAVE_CURRENT_ENTRY_OFFSET: the working-song slot link

test("Load-to-working: the produced battery cold-boots risa onto the loaded song", () => {
  const rom = releasedRom(s, "2.2.1");
  const battery = oracleFile(s, "v2_blumarbl.bin"); // current v2, one song
  const songName: string = oracleJson(s, "v2_blumarbl")[0].name;

  const romPath = stage(s, "load.nes", rom);
  const savPath = stage(s, "load-src.sav", battery);

  const audio = s.audio;
  const systems = s.project.systems;
  const id = (systems.loadRom(romPath, { explicitSav: savPath }) as { system: number }).system;
  audio.renderAudio(1500); // boot + settle

  // Load song 0 into the working region on the LIVE battery readSram returns.
  const live = s.backend.readSram(id)!;
  expect(listSongs(live).some((song: { name: string }) => song.name === songName)).toBeTruthy();
  const loaded = loadSongToWorkingInSav(live, 0);
  expect(loaded).toBeTruthy();

  // The splice matches the pure codec on the real live bytes, and the catalog is preserved - except at the
  // 'current entry' link byte, which Load stamps with the slot it came from (a bare record expansion leaves
  // it 0xFF). Compare around it, then assert it explicitly.
  const expectedWorking = expandRecordToWorking(recordBytesAt(normalizeSaveContainer(live).save, CURRENT_LAYOUT, 0)!);
  expect(
    loaded!
      .slice(0, 0x8000)
      .every((b: number, i: number) => (i === CUR_ENTRY_OFF ? b === 0 : b === expectedWorking[i])),
  ).toBeTruthy();

  // Cold-boot from it (the produced battery staged, the ROM loaded over it), then settle. The load builds a new core
  // under a new id, so read the battery back from that id.
  systems.removeSystem(id);
  const loadedPath = stage(s, "load-working.sav", loaded!);
  const id2 = (systems.loadRom(romPath, { explicitSav: loadedPath }) as { system: number }).system;
  expect(id2).toBeTruthy();
  audio.renderAudio(1500);

  // The firmware accepted the battery and kept the working song: its name reads back as the loaded song's, and the
  // catalog (banks 4-7) still lists it.
  const back = s.backend.readSram(id2)!;
  expect(back.length).toBe(0x10000);
  const workingName = decodeSongName(back.slice(NAME_OFF, NAME_OFF + 8));
  console.log(`[risa-load] working-song name after cold boot: "${workingName}"`);
  expect(workingName).toBe(songName);
  expect(listSongs(back).some((song: { name: string }) => song.name === songName)).toBeTruthy();

  // And the firmware kept the link Load stamped: it reads this byte into lds_current_entry on boot, marks
  // the song with '>' in its FILE list, and pre-selects that slot on SAVE. Leaving it 0xFF is what made the
  // cart append a duplicate of the song the user had just loaded, with the host never involved.
  console.log(`[risa-load] working->slot link after cold boot: ${back[CUR_ENTRY_OFF]}`);
  expect(back[CUR_ENTRY_OFF]).toBe(0);
  systems.removeSystem(id2);
});
