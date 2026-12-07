// The ring modulator insert, heard end to end on the CLI's embedded mGB synth: fresh boots under
// RETROPLUG_DETERMINISTIC=1 play the same notes dry, wet (the role enabled) and wet then disabled. Wet differs from
// dry, and disabled is dry again byte for byte.
import { test, expect, bootSession } from "retroplug-cli";

const KIND = "__ID__";

/** A fresh boot of the embedded mGB; `edit` runs on its roles before any audio, then the same notes are played. */
function render(edit?: (set: (partial: Record<string, unknown>) => void) => void): Float32Array {
  const s = bootSession();
  const systems = s.project.systems;
  const id = systems.loadEmbedded("mgb");
  if (id == null) throw new Error("the embedded mGB did not load");
  const roles = systems.view().find((v) => v.id === id)!.roles.map((r) => r.kind);
  expect(roles.includes(KIND), "the provider attached the role to the ROM").toBe(true);
  edit?.((partial) => {
    expect(systems.setRoleConfig(id, KIND, partial), `setRoleConfig ${JSON.stringify(partial)}`).toBeTruthy();
  });
  s.audio.renderAudio(300);
  s.audio.stageMidiIn([0x90, 69, 100]);
  const out = s.audio.renderAudio(600);
  systems.removeSystem(id);
  return out;
}

const same = (a: Float32Array, b: Float32Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const rms = (a: Float32Array): number => Math.sqrt(a.reduce((t, v) => t + v * v, 0) / Math.max(1, a.length));

test("wet differs from dry, and wet then disabled is dry byte for byte", () => {
  const dry = render();
  const wet = render((set) => set({ enabled: true, frequency: 30 }));
  const off = render((set) => {
    set({ enabled: true, frequency: 30 });
    set({ enabled: false });
  });
  expect(rms(dry), "the synth sounds").toBeGreaterThan(1e-3);
  expect(rms(wet), "the ring node is not silent").toBeGreaterThan(1e-3);
  expect(same(dry, wet), "wet differs from dry").toBe(false);
  expect(same(dry, off), "disabled equals dry").toBe(true);
});
