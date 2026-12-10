// A construct-time role-config edit carries a work-RAM working song across the rebuild it causes, on a REAL fixture
// core: the path SystemsStore.setRoleConfig takes when a field the node reads only at construct moves (the consolefix
// role's `layout` here; smsggdj's FM Audio was the cart case), which is its own entry to the carry, beside the System
// menu's Reset that test-ui/working-song-trackfix.test.ts drives. The song is written into the booted cart's RAM, the
// layout moves, and the rebuilt cart (a new id) holds the song once its boot latch is up, still unsaved.
//
// The runner loads consolefix and trackfix for this file (CONSOLE_FIXTURE_FILES). Run with:
// `pnpm test:native trackfix-construct-carry`.
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { buildAppRegistry } from "../src/appHost";
import { RecentStore } from "../src/recentStore";
import { ProjectStore } from "../src/projectStore";
import { TF_RAM, nameBytes } from "../../native/test/packs/console-fixture/tracker/ts/format";

declare const __TRACKFIX_PACK__: string;
declare const __CONFIG_DIR__: string;

const ROM_SRC = __TRACKFIX_PACK__ + "/roms/trackfix.rpfix";
const TICK_MS = 50;
const NOTE = 67;

test("a construct-time layout edit rebuilds the cart and carries its unsaved working song across", () => {
  const be = createRealBackend();
  const rom = `${__CONFIG_DIR__}/tf-carry.rpfix`;
  expect(be.writeFile(rom, be.readFile(ROM_SRC)!)).toBeTruthy();
  const audio = createAudioDriver();
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  project.systems.setBatteryFlush(false);
  const before = project.systems.addSystem(rom)!;
  expect(typeof before).toBe("number");

  /** Render until system `id`'s boot latch is up, running the frame tick's carry settle as the UI does. */
  const bootUp = (id: () => number): boolean => {
    for (let t = 0; t < 3000; t += TICK_MS) {
      audio.renderAudio(TICK_MS);
      if (project.systems.hasCarries()) project.systems.settleCarries();
      if (be.readRam(id())?.[TF_RAM.BOOTED] === 1 && !project.systems.hasCarries()) return true;
    }
    return false;
  };
  expect(bootUp(() => before)).toBe(true);

  // Compose: a name, a note and the cart's own UNSAVED flag.
  expect(be.writeRam(before, TF_RAM.NAME, nameBytes("KEEP"))).toBeTruthy();
  expect(be.writeRam(before, TF_RAM.NOTE, Uint8Array.of(NOTE))).toBeTruthy();
  expect(be.writeRam(before, TF_RAM.EDITED, Uint8Array.of(1))).toBeTruthy();
  audio.renderAudio(TICK_MS);
  expect(be.readRam(before)![TF_RAM.NOTE]).toBe(NOTE);

  // The layout is read only at construct, so the edit rebuilds the system under a new id.
  expect(project.systems.setRoleConfig(before, "consolefix", { layout: "split" })).toBe(true);
  const after = project.systems.primary()!.id;
  expect(after !== before, "the layout edit did not rebuild the cart").toBe(true);
  expect(project.systems.view()[0].roles.find((r) => r.kind === "consolefix")!.config.layout).toBe("split");
  expect(project.systems.hasCarries()).toBe(true); // the song is held until the new cart is its own

  // The new cart boots blank; the carry lands once its latch is up, and the writes on the next blocks.
  expect(bootUp(() => after)).toBe(true);
  audio.renderAudio(TICK_MS);
  const ram = be.readRam(after)!;
  expect(ram[TF_RAM.NOTE]).toBe(NOTE);
  expect([...ram.subarray(TF_RAM.NAME, TF_RAM.NAME + TF_RAM.NAME_LEN)]).toEqual([...nameBytes("KEEP")]);
  expect(ram[TF_RAM.EDITED]).toBe(1); // still unsaved: a rebuild is not a save

  project.systems.removeSystem(after);
});
