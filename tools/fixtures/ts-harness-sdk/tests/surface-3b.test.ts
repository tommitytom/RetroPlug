// The calls part 3b declared for the cases that moved to a console pack, each called once on a live Game Boy through
// the public SDK: a declaration that names a member the session does not have fails here, at run time, as well as in
// the typecheck.
import { test, expect, bootSession, MemoryRegion } from "retroplug-cli";

test("the part 3b surface answers on a live system", () => {
  const s = bootSession();
  const id = s.project.systems.loadEmbedded("mgb");
  expect(id != null).toBe(true);
  s.audio.renderAudio(200);
  const dir = s.backend.configDir();
  expect(typeof dir).toBe("string");
  expect(dir.length > 0).toBe(true);
  expect(s.backend.getFrame(id!)!.width).toBe(160);
  expect(s.backend.readRam(id!) !== null).toBe(true);
  expect(s.backend.readState(id!) !== null).toBe(true);
  expect(MemoryRegion.Ram).toBe(0);
  const row = s.project.systems.view()[0];
  expect(row.platform).toBe("gb");
  expect(row.core).toBe("sameboy");
  expect(row.roles.some((r) => r.kind === "mgb")).toBe(true);
  // mGB is cart type 0x02 (MBC1+RAM, no battery): the row's flag is the battery flag, so false. SameBoy publishes the
  // cart's RAM as a battery anyway (a divergence: spec/07 "SameBoy publishes a no-battery cart's RAM as its battery"),
  // so these calls are made for their declared types and the divergent answers are not pinned.
  expect(row.battery).toBe(false);
  const sram = s.backend.readSram(id!);
  expect(sram === null || sram instanceof Uint8Array).toBe(true);
  const sysSram = s.project.systems.readSram(id!);
  expect(sysSram === null || sysSram instanceof Uint8Array).toBe(true);
  expect(typeof s.backend.writeSram(id!, 0, new Uint8Array([1]))).toBe("boolean");
  expect(typeof s.project.systems.saveSram(id!, dir + "/mgb.sav")).toBe("boolean");
  expect(s.project.systems.setGain(id!, -6)).toBe(true);
  expect(s.project.systems.readRam(id!) !== null).toBe(true);
  expect(s.project.systems.writeRam(id!, 0, new Uint8Array([1]))).toBe(true);
  const dup = s.project.systems.duplicateSystem(id!);
  expect(dup != null).toBe(true);
  expect(s.audio.systemCount()).toBe(2);
  expect(s.audio.setPpq(0)).toBe(true);
  expect(typeof s.audio.buildTarget()).toBe("string");
  const r = s.audio.renderBlocks(2, [{ frames: 256 }, { frames: 256, midi: [{ frame: 0, bytes: [0x90, 60, 100] }] }]);
  expect(r.lanes.length).toBe(2);
  expect(r.lanes[0].length).toBe(512);
  expect(s.project.setAudioRouting("twoPerInstance")).toBe(true);
  expect(s.project.setMidiRouting("sendToAll")).toBe(true);
  // A fresh battery cold-boots the system in place and answers the id it now has.
  expect(s.project.systems.newSram(dup!) != null).toBe(true);
  // A reset boots the ROM bytes that are there now, from the resource the store holds for the system.
  expect(s.project.systems.systems().every((e) => typeof e.resources.rom === "number")).toBe(true);
  // A project written here (one embedded mGB) loads as that many systems; a file that is no project is an error.
  const projectPath = dir + "/one-mgb.rplg";
  const doc = { schemaVersion: "4", settings: {}, systems: [{
    platform: "gb",
    core: "sameboy",
    embeddedRom: "mgb",
    roles: [{ kind: "sameboy", config: {} }, { kind: "mgb", config: {} }],
  }] };
  expect(s.backend.writeFile(projectPath, new TextEncoder().encode(JSON.stringify(doc)))).toBe(true);
  const loaded = s.project.load(projectPath);
  expect(loaded.kind).toBe("loaded");
  expect(loaded.kind === "loaded" ? loaded.systems : -1).toBe(1);
  expect(s.project.systems.systems().length).toBe(1);
  expect(s.project.load(dir + "/absent.rplg").kind).toBe("error");
  s.project.newProject();
  expect(s.project.systems.systems().length).toBe(0);
});
