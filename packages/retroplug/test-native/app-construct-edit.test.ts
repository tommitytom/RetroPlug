// A construct-time edit lands with no manual Reset (docs/modular-graph-phase-c3-design.md section 2): those fields are
// read once, when a system's node builds its core, so SystemsStore.setRoleConfig rebuilds the system itself - a new id,
// the ROM read again from its source, the live battery carried - and the new value is in the document that replaces the
// old one. The console is the fixture console (consolefix, packages/native/test/packs/console-fixture), which RetroPlug
// owns: its `layout` (mix or split) is a construct-time field its core reads once, and work RAM byte 2 is that layout
// as the core holds it, so each case watches a real core change behaviour, not just the document. What this file proves
// is the shell's half (the store, the loader and the engine's rebuild); the Mesen console's own construct-time fields
// (a NES's FIFO profile and channel export, an SMS's FM switch) move to the Mesen repo (part 3b).
//
//  - a layout edit reaches the core with no Reset (RAM byte 2), and changes how many streams the node produces, which
//    the per-channel render returns;
//  - a construct-time edit then a reset of the old id answers a live system.
// And what a rebuild CARRIES: a construct-time edit and a reset the battery, a duplicate the whole machine, a load-state
// the file it was given. A Game Boy has no construct-time field of its own (its model and the rest are applied live), so
// its rebuilds are the reset path itself. Every rebuild reads the ROM again, so a file a user rebuilt on disk is what
// the next boot runs, and one that has gone fails the rebuild instead of booting nothing. A stored core config written
// by an older build holds only the fields it knew, and every document names the rest at their defaults: an edit must
// stay live rather than move its node's rebuild key under a live id.
//
// Run with: `pnpm test:native app-construct-edit`.
import { test, expect, skip } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { MemoryRegion, type Backend } from "../src/backend";
import { createAudioDriver, type AudioDriver } from "../src/audioDriver";
import { RecentStore } from "../src/recentStore";
import { ProjectStore } from "../src/projectStore";
import { buildAppRegistry } from "../src/appHost";

declare const __CONFIG_DIR__: string;
declare const __RESOURCES_DIR__: string;
declare const __CONSOLEFIX_ROMS__: string;
const TONE = __CONSOLEFIX_ROMS__ + "/tone.rpfix";
const TONE_BATTERY = __CONSOLEFIX_ROMS__ + "/tone-battery.rpfix";
const REFUSED = __CONSOLEFIX_ROMS__ + "/refused.rpfix";
const LSDJ = __RESOURCES_DIR__ + "/roms/lsdj/lsdj9_4_2.gb";

// The fixture's work RAM byte for the layout (ConsoleFixture.hpp, RamByte): 0 mix, 1 split.
const RAM_LAYOUT = 2;

const rms = (a: Float32Array): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return a.length ? Math.sqrt(s / a.length) : 0;
};

function session(): { be: Backend; audio: AudioDriver; project: ProjectStore } {
  const be = createRealBackend();
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  // A rebuild flushes the battery it replaces to the cart's sibling .sav; these are measurements against the fixtures
  // on disk, so nothing here may write to one (the offline render's own setting, setBatteryFlush).
  project.systems.setBatteryFlush(false);
  return { be, audio: createAudioDriver(project.graph), project };
}

/** A copy of a fixture ROM in this file's scratch folder, so a case may rewrite or delete it. */
function copyRom(be: Backend, from: string, name: string): string {
  const to = `${__CONFIG_DIR__}/${name}`;
  expect(be.writeFileAtomic(to, be.readFile(from)!)).toBe(true);
  return to;
}

/** A note on, then a block that carries it to the core. */
function playNote(audio: AudioDriver, note: number): void {
  audio.stageMidiIn([0x90, note, 100]);
  audio.renderAudio(50);
}

test("a construct-time layout edit reaches the core with no Reset: its RAM names the new layout", () => {
  const { be, project } = session();
  const id = project.systems.addSystem(TONE)!;
  expect(be.readMemory(id, MemoryRegion.Ram)![RAM_LAYOUT]).toBe(0); // the default layout is mix

  expect(project.systems.setRoleConfig(id, "consolefix", { layout: "split" })).toBe(true);
  const rebuilt = project.systems.view()[0].id;
  expect(rebuilt === id).toBe(false); // a construct-time field: the node is rebuilt under a new id
  expect(be.readMemory(rebuilt, MemoryRegion.Ram)![RAM_LAYOUT]).toBe(1); // split, with no Reset pressed

  // And back again, with no Reset: a third id.
  expect(project.systems.setRoleConfig(rebuilt, "consolefix", { layout: "mix" })).toBe(true);
  const back = project.systems.view()[0].id;
  expect(back === rebuilt).toBe(false);
  expect(back === id).toBe(false);
  expect(be.readMemory(back, MemoryRegion.Ram)![RAM_LAYOUT]).toBe(0);
  project.systems.removeSystem(back);
});

test("the pre-C3 contract still holds: a construct-time edit then reset(old id) answers a live system", () => {
  const { be, audio, project } = session();
  const store = project.systems;
  const id = store.addSystem(TONE)!;
  // A caller written before the store rebuilt inside setRoleConfig applied the construct-time knob, then reset the id
  // it was holding, which is how it learned the id of the system that carried it. Two edits chain two rebuilds.
  expect(store.setRoleConfig(id, "consolefix", { layout: "split" })).toBe(true);
  const split = store.view()[0].id;
  expect(split === id).toBe(false);
  expect(store.setRoleConfig(split, "consolefix", { layout: "mix" })).toBe(true);
  const mixed = store.view()[0].id;
  expect(mixed === split).toBe(false);
  const next = store.reset(id);
  expect(next === null).toBe(false);
  expect(next === split).toBe(false);
  expect(next === mixed).toBe(false);
  expect(store.view().map((e) => e.id)).toEqual([next as number]);
  expect(store.view()[0].roles.find((r) => r.kind === "consolefix")!.config.layout).toBe("mix");
  // The answer is a system the engine is running: its state is published, and a raw MIDI note plays it.
  expect(be.readState(next as number) !== null).toBe(true);
  audio.renderAudio(100);
  audio.stageMidiIn([0x90, 60, 100]);
  const level = rms(audio.renderAudio(300));
  console.log(`[construct-edit] reset of a replaced id: rms ${level.toFixed(5)}`);
  expect(level > 0.001).toBeTruthy();
  store.removeSystem(next as number);
});

test("a layout edit changes the per-channel streams with no Reset", () => {
  const { be, audio, project } = session();
  const id = project.systems.addSystem(TONE)!;
  audio.renderAudio(100);
  expect(audio.renderAudioPerChannel(id, 200).length).toBe(1); // mix: one stereo stream

  expect(project.systems.setRoleConfig(id, "consolefix", { layout: "split" })).toBe(true);
  const rebuilt = project.systems.view()[0].id;
  expect(rebuilt === id).toBe(false);
  expect(be.readState(rebuilt) !== null).toBe(true);
  audio.renderAudio(100);
  // The two voices as separate streams: the layout is what the node builds the core with, so they appear without a
  // Reset.
  expect(audio.renderAudioPerChannel(rebuilt, 200).length).toBe(2);
  project.systems.removeSystem(rebuilt);
});

test("a battery carries across a construct-time rebuild: the new core holds the old one's SRAM", () => {
  const { be, audio, project } = session();
  // A battery cart (flag bit 0) in the scratch folder: each note counts into its SRAM (a 16-bit count, then the note).
  const rom = copyRom(be, TONE_BATTERY, "construct-edit-battery.rpfix");
  const id = project.systems.addSystem(rom)!;
  for (const note of [60, 64, 67]) playNote(audio, note);
  const battery = new Uint8Array(be.readSram(id)!);
  expect(battery.slice(0, 3)).toEqual(new Uint8Array([3, 0, 67])); // three notes, the last being 67

  expect(project.systems.setRoleConfig(id, "consolefix", { layout: "split" })).toBe(true);
  const rebuilt = project.systems.view()[0].id;
  expect(rebuilt === id).toBe(false);
  // The battery came across with the rebuild: the seed is the old core's SRAM, not the blank cartridge a cold boot
  // would give.
  expect(new Uint8Array(be.readSram(rebuilt)!)).toEqual(battery);
  console.log(`[construct-edit] a battery carried across a layout rebuild: ${battery.length} bytes`);
  project.systems.removeSystem(rebuilt);
  be.deleteFile(rom);
});

test("duplicate takes the whole machine, reset carries the battery, load-state takes the file", () => {
  const { be, project } = session();
  if (!be.fileExists(LSDJ)) skip(`no ROM at ${LSDJ}`);
  const store = project.systems;
  const id = store.addSystem(LSDJ)!;
  // A distinguishing byte in the live battery, read back by every verb below: load a copy with its last byte flipped,
  // so a rebuild that cold-boots the cart (a blank battery) cannot pass the comparisons.
  const seeded = new Uint8Array(be.readSram(id)!);
  expect(seeded.length).toBeGreaterThan(0x8000);
  seeded[seeded.length - 1] ^= 0xff;
  const batteryPath = "/tmp/construct-edit-battery.sav";
  expect(be.writeFileAtomic(batteryPath, seeded)).toBe(true);
  const source = store.loadSram(id, batteryPath)!;
  const battery = new Uint8Array(be.readSram(source)!);
  expect(battery).toEqual(seeded);

  // Duplicate: the savestate, which carries work RAM as well as the battery.
  const dup = store.duplicateSystem(source)!;
  expect(new Uint8Array(be.readState(dup)!)).toEqual(new Uint8Array(be.readState(source)!));

  // Reset: the battery the core was running, not a cold one. (A Game Boy's config has no construct-time field - its
  // model and the rest are applied live - so this console's rebuilds are the reset path itself.)
  const reset = store.reset(source)!;
  expect(new Uint8Array(be.readSram(reset)!)).toEqual(battery);

  // Load state: the file's bytes, not the live machine.
  const statePath = "/tmp/construct-edit-state.ss0";
  const saved = new Uint8Array(be.readState(reset)!);
  expect(store.saveState(reset, statePath)).toBe(true);
  const loaded = store.loadState(reset, statePath)!;
  expect(loaded !== reset).toBe(true);
  expect(new Uint8Array(be.readState(loaded)!)).toEqual(saved);
  store.removeSystem(loaded);
  store.removeSystem(dup);
});

test("a sparse stored fixture config keeps a live edit, a param and a later live edit live", () => {
  const { be, project } = session();
  const store = project.systems;
  // A project saved before the role schema grew its construct-time fields: its core config holds only what that build
  // knew. Every document names every construct-time field at the node's default, so the document the running node was
  // planned from and the one an edit sends agree on what its core was built with.
  const roles = [{ kind: "consolefix", config: { transpose: 2 } }];
  const id = store.adopt({ romPath: TONE, core: "consolefix", roles })!;
  expect(store.setRoleConfig(id, "consolefix", { transpose: 5 })).toBe(true);
  expect(store.view()[0].id).toBe(id); // a live setting: a document under the id the running node holds
  expect(store.setRoleConfig(id, "consolefix", { level: 40 })).toBe(true);
  expect(store.view()[0].id).toBe(id); // a param: set live, no document
  // The publish after the param-only edit names the whole config again, construct-time fields included: still the same
  // node, so it plans rather than being refused for a new core under a live id.
  expect(store.setRoleConfig(id, "consolefix", { transpose: 0 })).toBe(true);
  expect(store.view()[0].id).toBe(id);
  const second = store.addSystem(TONE)!;
  expect(store.view().map((e) => e.id)).toEqual([id, second]);
  // The one edit that is a rebuild still rebuilds, and the new core has the new value (two systems, so the RAM mirror
  // rather than a per-channel render).
  expect(store.setRoleConfig(id, "consolefix", { layout: "split" })).toBe(true);
  const rebuilt = store.view()[0].id;
  expect(rebuilt === id).toBe(false);
  expect(store.view()[0].id).toBe(rebuilt);
  expect(be.readMemory(rebuilt, MemoryRegion.Ram)![RAM_LAYOUT]).toBe(1);
  store.removeSystem(rebuilt);
  store.removeSystem(second);
});

test("a ROM rewritten on disk is what reset and a construct-time edit boot; a deleted one fails its rebuild", () => {
  const { be, project } = session();
  const store = project.systems;
  const temp = copyRom(be, TONE, "construct-edit-rom.rpfix");
  // The ROM's title is its bytes 8-15, which readMemory(Rom) answers for a live core.
  const titleOf = (id: number): string =>
    new TextDecoder().decode(new Uint8Array(be.readMemory(id, MemoryRegion.Rom)!).slice(8, 16));
  // The same 16 bytes under another title.
  const retitled = (): Uint8Array => {
    const bytes = new Uint8Array(be.readFile(TONE)!);
    bytes.set(new TextEncoder().encode("RETITLED"), 8);
    return bytes;
  };
  const id = store.addSystem(temp)!;
  expect(titleOf(id)).toBe("TONE    ");
  // Rewrite the ROM on disk, then Reset: the reset boots the bytes that are there now, not the resource the old node
  // read (the pre-C3 behaviour, when every in-place rebuild handed the build the ROM's path).
  be.writeFileAtomic(temp, retitled());
  const reset = store.reset(id)!;
  expect(titleOf(reset)).toBe("RETITLED");
  // A construct-time edit is an in-place rebuild too, so it reads the file again (here back to the first image).
  be.writeFileAtomic(temp, be.readFile(TONE)!);
  expect(store.setRoleConfig(reset, "consolefix", { layout: "split" })).toBe(true);
  const rebuilt = store.view()[0].id;
  expect(rebuilt === reset).toBe(false);
  expect(titleOf(rebuilt)).toBe("TONE    ");
  const rebuiltResources = store.systems()[0].resources;
  // A ROM deleted since it was booted fails the rebuild rather than silently succeeding on the old bytes: the verb
  // answers null, the system is the one that was, and its core still runs the image it booted. This is what every
  // in-place verb did before C3 parked a core, and what a node's re-read costs: the file is read again, so a gone
  // file is a gone boot.
  be.deleteFile(temp);
  expect(store.reset(rebuilt)).toBe(null);
  expect(store.view().map((e) => e.id)).toEqual([rebuilt]);
  expect(store.systems()[0].resources).toEqual(rebuiltResources);
  expect(titleOf(rebuilt)).toBe("TONE    ");
  store.removeSystem(rebuilt);
  be.deleteFile(temp);
});

test("a project with one unreadable ROM loads the rest, with a note", () => {
  const { be } = session();
  // A ROM this build cannot boot: a fixture ROM of version 0, which the console refuses. It classifies as a fixture ROM
  // by its magic, so a load reaches the file and the engine's BUILD is what fails - the case a saved project has to
  // survive, since a node whose build fails refuses its document and the load drops that system.
  const projectPath = "/tmp/rp-construct-edit-bad.rplg";
  const fixture = (romPath: string) => ({
    platform: "fixture",
    core: "consolefix",
    romPath,
    roles: [{ kind: "consolefix", config: {} }],
  });
  const systems = [
    fixture(TONE),
    fixture(REFUSED),
    { platform: "gb", core: "sameboy", embeddedRom: "mgb", roles: [{ kind: "sameboy", config: {} }, { kind: "mgb", config: {} }] },
  ];
  be.writeFileAtomic(projectPath, new TextEncoder().encode(JSON.stringify({ schemaVersion: "4", settings: {}, systems })));

  const fresh = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  fresh.systems.setBatteryFlush(false);
  const notes: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]): void => void notes.push(args.map(String).join(" "));
  let outcome: unknown;
  try {
    outcome = fresh.load(projectPath);
  } finally {
    console.warn = warn;
  }
  console.log(`[construct-edit] a load with one unreadable ROM: ${JSON.stringify(outcome)}; notes: ${notes.join(" | ")}`);
  expect(outcome).toEqual({ kind: "loaded", systems: 2 }); // the two good systems, not the whole project lost
  expect(fresh.systems.systems().length).toBe(2);
  // Both are placed on the engine: a placed system's savestate snapshot answers a read.
  for (const e of fresh.systems.systems()) expect(be.readState(e.id) !== null).toBe(true);
  expect(notes.some((n: string) => n.includes("loads without it"))).toBe(true); // the note names what the load skipped
  be.deleteFile(projectPath);
});
