// The SDK's mock projects (mockProjects): a store graph over an in-memory backend that runs no core, with the tracker
// host's verbs bound to it, proved on trackfix, RetroPlug's own fixture tracker cart: the test writes the cart's work
// RAM and battery itself, and the shell's Save, unsaved-changes list and slot tracking answer as over the real engine.
// Run by tools/run-cli-ts-tests.sh section 9f with trackfix on the pack path (the default mode) or installed (the pack
// mode).
import { test, expect, bootSession, mockProjects } from "retroplug-cli";

(globalThis as { __rp_timersPumped?: boolean }).__rp_timersPumped = false; // a Save's first look decides
const s = bootSession();
const mock = await mockProjects(s);

// trackfix's 16-byte ROM: "RPFX" 0x1A, version 1, flags 3 (battery and tracker), 0, the title.
const ROM = Uint8Array.from([0x52, 0x50, 0x46, 0x58, 0x1a, 1, 3, 0, ...Array.from("TRAKFIX1", (c) => c.charCodeAt(0))]);
/** trackfix's work RAM: the boot latch up, the edited flag, a 4-character name and a note. */
function ram(name: string, note: number, edited: boolean): Uint8Array {
  const r = new Uint8Array(16);
  r[9] = 1;
  r[10] = edited ? 1 : 0;
  for (let i = 0; i < 4; i++) r[11 + i] = i < name.length ? name.charCodeAt(i) : 0x20;
  r[15] = note;
  return r;
}

test("a mock project carries trackfix with no core, and the tracker host saves its song into the battery", async () => {
  const m = mock.create();
  const { backend, project } = m;
  backend.seed("/roms/tf.rpfix", ROM);
  const id = project.systems.addSystem("/roms/tf.rpfix")!;
  backend.setSram(id, new Uint8Array(32));
  backend.seed("/roms/tf.sav", new Uint8Array(32));
  project.save("/proj/p.rplg");
  backend.setRam(id, ram("LIVE", 70, true));
  expect(m.hasUnsavedChanges()).toBe(true);
  expect(m.unsavedChanges().some((i) => i.kind === "song" && i.name === "LIVE")).toBe(true);
  const sys = project.systems.systems()[0];
  expect(m.savEditWouldDiscard(sys)).toBe(true);
  expect(await m.saveWorkingSong(sys)).toEqual({ kind: "saved", index: 0, replaced: false });
  expect(backend.readRam(id)![10]).toBe(0); // the cart's own flag, cleared as its save clears it
  expect(backend.readSram(id)![3]).toBe(0x54); // the battery's magic, "TF", now written
  // The song is in the live battery now, so what is unsaved is the battery itself (the teardown flush writes it).
  expect(m.unsavedChanges().map((i) => i.kind)).toEqual(["sram"]);
  backend.seed("/roms/tf.sav", backend.readSram(id)!);
  expect(m.hasUnsavedChanges()).toBe(false);
  expect(m.savEditWouldDiscard(sys)).toBe(false);
  expect(m.songLoadWouldDiscard(sys)).toBe(false);
  project.systems.observeWorkingSongs();
  expect(project.systems.workingSongImage(id)!.slot!.index).toBe(0);
  expect(m.mutateLiveSav(sys, (sav) => sav.slice())).toBe(true);
});

test("each project is fresh and its own, and the session's engine builds nothing for it", () => {
  const a = mock.create();
  const b = mock.create();
  a.backend.seed("/roms/only-a.rpfix", ROM);
  expect(a.backend.readFile("/roms/only-a.rpfix")).toEqual(ROM);
  expect(b.backend.readFile("/roms/only-a.rpfix")).toBe(null);
  expect(a.project.systems.addSystem("/roms/only-a.rpfix") !== null).toBe(true);
  expect(b.project.systems.systems().length).toBe(0);
  expect(s.audio.systemCount()).toBe(0);
});
