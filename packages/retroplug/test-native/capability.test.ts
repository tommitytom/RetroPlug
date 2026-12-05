// Capability jobs over the real host (src/capability.ts, docs/modular-graph-phase-c5-design.md section 6): a running
// Game Boy (SameBoy, running mGB, the Game Boy ROM committed at packages/mgb/rom/mGB.gb) answers backend.capability()
// with exactly what the system-id calls answer for it (readRam, readSram, and readFilePrefix on the ROM it was built from), and a write through it and one through writeRam land in the same
// region, each visible to the other's read. Rendering on the calling thread (no audio thread), every job completes at
// its submission; with the audio driver's thread running, a write completes at a block boundary, and the submission
// waits through the driver's native sleep until it does, since this host fires no timer and has no frame tick. The
// queue, the block-boundary completion and the threading are held by retroplug-engine-graph-test "[capability]".
import { test, expect, skip } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { setJobWait } from "../src/capability";
import { createAudioDriver } from "../src/audioDriver";
import { directGraph } from "../src/graph/directGraph";

const graph = directGraph();

declare const __MGB_ROM__: string;

const ROM = __MGB_ROM__;
const HEADER_LENGTH = 0x150; // a Game Boy header ends at 0x14f

// The write offsets (0x6000 and up) lie inside the 32 KB readRam serves (the CGB work RAM, asserted below) and in a
// stretch mGB never writes. By its code: mGB never writes SVBK (the ROM holds no `E0 70` nor `EA 70 FF`), so its CPU
// reaches only readRam[0..0x1fff]. By observation: a snapshot of readRam every 100 ms over four seconds of boot and a
// playing note changed 91 bytes, none at or above 0x1ff8 (see write-ram.test.ts). A write there reads back as written.
const OFFSET = 0x6000;
const WORK_RAM_LENGTH = 0x8000;

// The cartridge title field as the header stores it (0x134..0x143), up to its first byte that is not printable ASCII.
function headerTitle(header: Uint8Array): string {
  let title = "";
  for (let i = 0x134; i < 0x144 && header[i] >= 0x20 && header[i] < 0x7f; i++) title += String.fromCharCode(header[i]);
  return title;
}

test("capability() and the system-id calls agree on a running system, reads and writes alike", async () => {
  const be = createRealBackend();
  if (!be.fileExists(ROM)) skip(`capability: missing ${ROM}`);
  const audio = createAudioDriver();
  const id = 1;
  expect(
    graph.add(
      { romPath: ROM, platform: "gb", core: "sameboy", embeddedRom: "", savPath: null, statePath: null },
      id,
    ),
  ).toBeTruthy();
  audio.renderAudio(500);
  const node = `sys-${id}`;

  const ram = be.readRam(id)!;
  expect(await be.capability(node, "memory.regions")).toEqual([{ name: "ram", size: ram.length }]);
  expect(await be.capability(node, "memory.read", { region: "ram" })).toEqual(ram);
  expect(await be.capability(node, "sram.dump")).toEqual(be.readSram(id)!);
  expect(ram.length).toBe(WORK_RAM_LENGTH); // SameBoy's readRam is the 32 KB of CGB work RAM, the bound OFFSET lies in
  const header = be.readFilePrefix(ROM, HEADER_LENGTH)!;
  expect(await be.capability(node, "rom.header", { length: HEADER_LENGTH })).toEqual(header);
  // The title field at 0x134 holds 'M' 'G' 'B' 0x00 (the byte after it ends the printable run), and 0x143 is 0x80.
  expect(headerTitle(header)).toBe("MGB");
  expect(await be.capability(node, "rom.title")).toBe("MGB");

  // A write through the job lands where readRam reads, at once on this host; one through writeRam lands where the job
  // reads, at the next block as it always has.
  const offset = OFFSET;
  expect(await be.capability(node, "memory.write", { region: "ram", offset, bytes: Uint8Array.from([0xde, 0xad]) })).toBe(undefined);
  expect(be.readRam(id)!.slice(offset, offset + 2)).toEqual(Uint8Array.from([0xde, 0xad]));
  expect(be.writeRam(id, offset + 2, Uint8Array.from([0xbe, 0xef]))).toBeTruthy();
  audio.renderAudio(20);
  expect(await be.capability(node, "memory.read", { region: "ram", offset, length: 4 })).toEqual(Uint8Array.from([0xde, 0xad, 0xbe, 0xef]));

  let refusal = "";
  await be.capability(node, "sram.restore", { bytes: new Uint8Array(1) }).catch((e: Error) => (refusal = e.message));
  expect(refusal.includes("restored by rebuilding it")).toBe(true);
  expect(be.pumpJobs()).toBe(0);
  expect(graph.remove(id)).toBeTruthy();
});

test("with the audio thread running, capability() settles a write with no timer and no frame tick", async () => {
  const be = createRealBackend();
  if (!be.fileExists(ROM)) skip(`capability: missing ${ROM}`);
  const audio = createAudioDriver();
  const id = 2;
  expect(
    graph.add(
      { romPath: ROM, platform: "gb", core: "sameboy", embeddedRom: "", savPath: null, statePath: null },
      id,
    ),
  ).toBeTruthy();
  audio.renderAudio(200);
  expect(audio.startAudio()).toBeTruthy();
  const node = `sys-${id}`;
  const offset = OFFSET + 0x10;
  // Held without awaiting first: a promise that never settled would hang an await, so its settling is checked after
  // two microtask turns, which is all a settled promise needs (the submission waited for the block itself).
  let state = "pending";
  const write = be.capability(node, "memory.write", { region: "ram", offset, bytes: Uint8Array.from([0x12, 0x34]) });
  write.then(() => (state = "resolved"), (e: Error) => (state = `rejected: ${e.message}`));
  await Promise.resolve();
  await Promise.resolve();
  expect(state).toBe("resolved");
  expect(await be.capability(node, "memory.read", { region: "ram", offset, length: 2 })).toEqual(Uint8Array.from([0x12, 0x34]));
  expect(audio.stopAudio()).toBeTruthy();
  expect(be.pumpJobs()).toBe(0);
  expect(graph.remove(id)).toBeTruthy();
});

test("two real backends over one engine settle each other's completions", async () => {
  // Native's completion queue is one per engine, and a runtime binds one engine, so the queue TS holds is one too
  // (src/realBackend.ts): a job one backend submits is settled by whichever backend pumps next. Here the submission
  // returns pending, as a host whose control plane has its own tick does, and the second backend's pumps are the only
  // ones that drain; a per-backend queue would leave the promise waiting forever.
  const be1 = createRealBackend();
  const be2 = createRealBackend();
  if (!be1.fileExists(ROM)) skip(`capability: missing ${ROM}`);
  const audio = createAudioDriver();
  const id = 3;
  expect(
    graph.add(
      { romPath: ROM, platform: "gb", core: "sameboy", embeddedRom: "", savPath: null, statePath: null },
      id,
    ),
  ).toBeTruthy();
  audio.renderAudio(200);
  expect(audio.startAudio()).toBeTruthy();
  const node = `sys-${id}`;
  const offset = OFFSET + 0x20;
  setJobWait(null);
  let state = "pending";
  const write = be1.capability(node, "memory.write", { region: "ram", offset, bytes: Uint8Array.from([0x56, 0x78]) });
  write.then(() => (state = "resolved"), (e: Error) => (state = `rejected: ${e.message}`));
  await Promise.resolve();
  expect(state).toBe("pending");
  // The audio thread applies and publishes the write on its own turns; draining through the OTHER backend is what
  // lets the tick settle, and the microtask turns are how this thread sees it.
  for (let tick = 0; tick < 5000 && state === "pending"; ++tick) {
    be2.pumpJobs();
    await Promise.resolve();
    await Promise.resolve();
  }
  expect(state).toBe("resolved");
  expect(audio.stopAudio()).toBeTruthy();
  expect(await be1.capability(node, "memory.read", { region: "ram", offset, length: 2 })).toEqual(Uint8Array.from([0x56, 0x78]));
  expect(be1.pumpJobs()).toBe(0);
  expect(graph.remove(id)).toBeTruthy();
});
