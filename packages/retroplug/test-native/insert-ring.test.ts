// An audio insert end to end, on the fixture console's ring modulator (consolefix, packages/native/test/packs/
// console-fixture): the role `consolefix-ring` is attached only to tone-ring.rpfix, switched on by its `enabled` field
// and carrying `frequency` as the node's param. Enabling publishes `sys-<id>/consolefix-ring` with the param in the
// document; a frequency edit while it is placed is a live setParam and no document. The audio is read from fresh boots
// under RETROPLUG_DETERMINISTIC=1, so the same notes give the same bytes: dry, wet, and wet-then-disabled (which is dry
// again), and a saved project reloaded renders what the live-edited session did.
import { test, expect } from "@retroplug/testing";
import { bootSession, type Session } from "../src/bootSession";

declare const __CONFIG_DIR__: string;
declare const __CONSOLEFIX_ROMS__: string;
const RING_ROM = __CONSOLEFIX_ROMS__ + "/tone-ring.rpfix";
const TONE_ROM = __CONSOLEFIX_ROMS__ + "/tone.rpfix";
const KIND = "consolefix-ring";

interface Booted {
  s: Session;
  id: number;
  /** Every document the session's backend was sent, parsed. */
  docs: { nodes: { id: string; type: string; params?: Record<string, number> }[] }[];
}

function boot(rom = RING_ROM): Booted {
  const s = bootSession();
  const docs: Booted["docs"] = [];
  const be = s.backend;
  const send = be.setGraph.bind(be);
  be.setGraph = (request) => {
    docs.push(JSON.parse(request.document));
    return send(request);
  };
  const id = s.project.systems.addSystem(rom);
  if (id == null) throw new Error("the fixture console did not build");
  return { s, id, docs };
}

/** A note's worth of audio after a short warm-up, the same call sequence on every boot. */
function play(s: Session): Float32Array {
  s.audio.renderAudio(100);
  s.audio.stageMidiIn([0x90, 69, 100]);
  return s.audio.renderAudio(600);
}

const same = (a: Float32Array, b: Float32Array): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);
const rms = (a: Float32Array): number => Math.sqrt(a.reduce((t, v) => t + v * v, 0) / Math.max(1, a.length));

test("only the ring ROM carries the role, and enabling publishes the node with its param", () => {
  const plain = boot(TONE_ROM);
  const plainRoles = plain.s.project.systems.view().find((v) => v.id === plain.id)!.roles.map((r) => r.kind);
  expect(plainRoles.includes(KIND), "no other ROM's role list moves").toBe(false);
  plain.s.project.systems.removeSystem(plain.id);

  const { s, id, docs } = boot();
  const sys = s.project.systems;
  expect(sys.view().find((v) => v.id === id)!.roles.map((r) => r.kind).includes(KIND)).toBe(true);
  const placed = () => docs[docs.length - 1].nodes.find((n) => n.id === `sys-${id}/${KIND}`);
  expect(placed()).toBe(undefined);

  expect(sys.setRoleConfig(id, KIND, { enabled: true, frequency: 200 })).toBeTruthy();
  expect(placed()?.type).toBe("rp.consolefix.ring");
  expect(placed()?.params).toEqual({ frequency: 200 });

  const before = docs.length;
  expect(sys.setRoleConfig(id, KIND, { frequency: 400 })).toBeTruthy();
  expect(docs.length, "a frequency edit publishes nothing").toBe(before);
  expect(sys.setRoleConfig(id, KIND, { enabled: false })).toBeTruthy();
  expect(placed(), "disabling takes the node out").toBe(undefined);
  sys.removeSystem(id);
});

test("wet differs from dry, a live frequency edit changes the sound, and disabled equals dry", () => {
  const dry = boot();
  const dryAudio = play(dry.s);
  dry.s.project.systems.removeSystem(dry.id);

  const wet = boot();
  wet.s.project.systems.setRoleConfig(wet.id, KIND, { enabled: true, frequency: 30 });
  const wetAudio = play(wet.s);
  wet.s.project.systems.removeSystem(wet.id);

  const off = boot();
  off.s.project.systems.setRoleConfig(off.id, KIND, { enabled: true, frequency: 30 });
  off.s.project.systems.setRoleConfig(off.id, KIND, { enabled: false });
  const offAudio = play(off.s);
  off.s.project.systems.removeSystem(off.id);

  const live = boot();
  live.s.project.systems.setRoleConfig(live.id, KIND, { enabled: true, frequency: 30 });
  live.s.project.systems.setRoleConfig(live.id, KIND, { frequency: 400 });
  const liveAudio = play(live.s);
  live.s.project.systems.removeSystem(live.id);

  expect(rms(dryAudio), "the tone sounds").toBeGreaterThan(1e-3);
  expect(rms(wetAudio), "the ring node is not silent").toBeGreaterThan(1e-3);
  expect(same(dryAudio, wetAudio), "wet differs from dry").toBe(false);
  expect(same(wetAudio, liveAudio), "the live frequency changes the wet sound").toBe(false);
  expect(same(dryAudio, offAudio), "wet then disabled is dry byte for byte").toBe(true);
});

test("a saved project reloads to the audio the live-edited session rendered", () => {
  const a = boot();
  a.s.project.systems.setRoleConfig(a.id, KIND, { enabled: true });
  a.s.project.systems.setRoleConfig(a.id, KIND, { frequency: 200 });
  const path = `${__CONFIG_DIR__}/insert-ring.rplg`;
  expect(a.s.project.save(path)).toBeTruthy();
  const liveAudio = play(a.s);
  a.s.project.newProject();

  const b = bootSession();
  const outcome = b.project.load(path);
  expect(outcome.kind).toBe("loaded");
  const loaded = play(b);
  b.project.newProject();

  expect(rms(liveAudio)).toBeGreaterThan(1e-3);
  expect(same(liveAudio, loaded), "the reloaded project renders what the live edit did").toBe(true);
});
