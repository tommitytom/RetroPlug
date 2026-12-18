// The fixture console's descriptor (docs/downloadable-packs-part3b-plan.md): one console, "fixture", whose ROM is a
// 16-byte .rpfix. It declares two construct-time fields (layout, which moves the node's build, and sdRoot, the card's
// folder), two live ones (transpose, and pace, a speed knob whose fast value changes nothing the core renders), two
// params its role config carries (level, and expansionVolume, which a driven
// cart takes from its system) and the streams its tap modes report, so the tests that need those have them without
// an outside pack.
import { label, intIn, type ConsoleDescriptor, type ConsolesContribution } from "@retroplug/core/consoles";

const LAYOUT_VALUES = ["mix", "split", "splitRef", "voices"] as const;
const PACE_VALUES = ["auto", "exact", "fast"] as const;
const VOICES = ["voice.a", "voice.b"];
const CHANNELS = ["channels.a", "channels.b", "channels.c", "channels.d", "channels.e"];
const mono = (ports: readonly string[]) => ports.map((port) => ({ port, stereo: false }));
const MAGIC = [0x52, 0x50, 0x46, 0x58, 0x1a]; // "RPFX" 0x1A

export const TONE: ConsoleDescriptor = {
  id: "consolefix.tone",
  core: "consolefix",
  nodeType: "rp.consolefix.tone",
  // `driveRealCart` is the opt-out of a real cart a test registers (it ships none: README.md, "The real cart").
  platforms: [{ id: "fixture", label: "Fixture Console", extensions: [".rpfix"], realCartOptOut: "driveRealCart" }],
  // Rank 9: never wins a tie with a real console's detection.
  detect: { prefixBytes: 16, rank: 9, run: (b) => (MAGIC.every((v, i) => b[i] === v) ? "fixture" : null) },
  hasBattery: (h) => h.length > 6 && (h[6] & 1) !== 0,
  settingFields: { transpose: intIn(-24, 24), pace: label(PACE_VALUES) },
  // The role stores `auto`, `exact` or `fast`; the graph build resolves `auto` per host, so the node takes the other
  // two.
  speedKnobs: { pace: { exact: "exact", perf: "fast" } },
  // sdRoot's fallback is undefined: a config naming no card leaves the node's settings without one, so no configless
  // fixture system's document carries the field.
  constructFields: {
    layout: { takes: label(LAYOUT_VALUES), fallback: "mix" },
    sdRoot: { takes: (v) => typeof v === "string", fallback: undefined },
  },
  configParams: ["level", "expansionVolume"],
  streams: (mode) =>
    mode === 1 ? mono(VOICES)
    : mode === 2 ? mono([...VOICES, "voice.ref"])
    : mode === 3 ? mono(CHANNELS)
    : [{ port: "mix", stereo: true }],
  exportModes: { field: "layout", values: LAYOUT_VALUES },
  capabilities: { channelTap: true },
  // Each split's tapMode is the mode its configPatch names, as the NES's are: the mode a node is built in, and the
  // mode the engine arms for a lone system under that split.
  splits: {
    pins: { names: ["a", "b"], configPatch: { layout: "split" }, tapMode: 1 },
    channels: { names: ["a", "b", "c", "d", "e"], configPatch: { layout: "voices" }, tapMode: 3 },
  },
};

export default { consoles: [TONE] } satisfies ConsolesContribution;
