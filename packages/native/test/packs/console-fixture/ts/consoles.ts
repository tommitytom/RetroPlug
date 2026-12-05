// The fixture console's descriptor (docs/downloadable-packs-part3b-plan.md): one console, "fixture", whose ROM is a
// 16-byte .rpfix. It declares a construct-time field (layout, which moves the node's build), a live one (transpose), a
// param its role config carries (level) and the two streams its split layout reports, so the tests that need those
// have them without an outside pack.
import { label, intIn, type ConsoleDescriptor, type ConsolesContribution } from "@retroplug/core/consoles";

const LAYOUT_VALUES = ["mix", "split"] as const;
const MAGIC = [0x52, 0x50, 0x46, 0x58, 0x1a]; // "RPFX" 0x1A

export const TONE: ConsoleDescriptor = {
  id: "consolefix.tone",
  core: "consolefix",
  nodeType: "rp.consolefix.tone",
  platforms: [{ id: "fixture", label: "Fixture Console", extensions: [".rpfix"] }],
  // Rank 9: never wins a tie with a real console's detection.
  detect: { prefixBytes: 16, rank: 9, run: (b) => (MAGIC.every((v, i) => b[i] === v) ? "fixture" : null) },
  hasBattery: (h) => h.length > 6 && (h[6] & 1) !== 0,
  settingFields: { transpose: intIn(-24, 24) },
  constructFields: { layout: { takes: label(LAYOUT_VALUES), fallback: "mix" } },
  configParams: ["level"],
  streams: (mode) =>
    mode === 1
      ? [
          { port: "voice.a", stereo: false },
          { port: "voice.b", stereo: false },
        ]
      : [{ port: "mix", stereo: true }],
  exportModes: { field: "layout", values: LAYOUT_VALUES },
  splits: { pins: { names: ["a", "b"], configPatch: { layout: "split" } } },
  // No tapMode and no capabilities.channelTap: the engine arms no tap for the fixture, and a split routing wires the
  // streams of the layout the node was built in. The menu's Pins rows need only `splits.pins`.
};

export default { consoles: [TONE] } satisfies ConsolesContribution;
