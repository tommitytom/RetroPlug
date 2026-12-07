// The ring modulator insert, heard end to end on the CLI's embedded mGB synth: fresh boots under
// RETROPLUG_DETERMINISTIC=1 play the same notes dry, wet (the role enabled) and wet then disabled. Wet differs from
// dry, and disabled is dry again byte for byte.
import { test, expect, bootSession } from "retroplug-cli";

const KIND = "__ID__";

type Edit = (set: (partial: Record<string, unknown>) => void) => void;

/** A fresh boot of the embedded mGB: `before` edits its role before any audio, 300 ms render, `after` edits it with the
 *  insert running, then the same note is played. */
function render(before?: Edit, after?: Edit): Float32Array {
  const s = bootSession();
  const systems = s.project.systems;
  const id = systems.loadEmbedded("mgb");
  if (id == null) throw new Error("the embedded mGB did not load");
  const roles = systems.view().find((v) => v.id === id)!.roles.map((r) => r.kind);
  expect(roles.includes(KIND), "the provider attached the role to the ROM").toBe(true);
  const set = (partial: Record<string, unknown>) => {
    expect(systems.setRoleConfig(id, KIND, partial), `setRoleConfig ${JSON.stringify(partial)}`).toBeTruthy();
  };
  before?.(set);
  s.audio.renderAudio(300);
  after?.(set);
  s.audio.stageMidiIn([0x90, 69, 100]);
  const out = s.audio.renderAudio(600);
  systems.removeSystem(id);
  return out;
}

const same = (a: Float32Array, b: Float32Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const rms = (a: Float32Array): number => Math.sqrt(a.reduce((t, v) => t + v * v, 0) / Math.max(1, a.length));

test("wet differs from dry, and a running insert switched off is dry byte for byte", () => {
  const dry = render();
  const wet = render((set) => set({ enabled: true, frequency: 30 }));
  const off = render((set) => set({ enabled: true, frequency: 30 }), (set) => set({ enabled: false }));
  expect(rms(dry), "the synth sounds").toBeGreaterThan(1e-3);
  expect(rms(wet), "the ring node is not silent").toBeGreaterThan(1e-3);
  expect(same(dry, wet), "wet differs from dry").toBe(false);
  expect(same(dry, off), "disabled equals dry").toBe(true);
});
