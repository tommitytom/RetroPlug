// The per-chip BlipToaster half of the per-ROM DAW parameter projection (midi/parameterMap.test.ts holds the shell's:
// the slot arithmetic, the routing-mode reachability rule and the per-system budget over mGB and a test-local role).
// The per-chip CC sets, their detection off the iNES mapper, and the reachability of BlipToaster's DMC and FM voices
// are the cart's own knowledge, so they stay with the cart.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { MidiRouting } from "@retroplug/core/midiRouting";

import { blipToasterChip, inesMapper } from "@retroplug/bliptoaster/romDetect";
import { MGB_PARAMETERS } from "@retroplug/mgb/parameters";
import { BLIPTOASTER_SPECS } from "@retroplug/bliptoaster/parameters";
import { expandRomSpec, type RomParameter } from "@retroplug/core/romParameters";
import { buildAppRegistry } from "../../src/appHost";
import {
  CC_SLOTS_PER_SYSTEM,
  MAX_PARAMETER_SYSTEMS,
  projectParameterMap,
  type ParameterSystem,
} from "../../src/parameterMap";

// The product's registry, which is what answers a role's `parameters`: the table a ROM exposes is its cart's, and the
// shell asks the role type rather than holding a copy.
const registry = buildAppRegistry();
/** The lanes a role kind contributes for `config`, as the projection and this file read them. */
const parametersOf = (kind: string, config: Record<string, unknown> = {}): readonly RomParameter[] | undefined =>
  registry.roleType(kind)?.parameters?.(config);

const bt = (chip: string): ParameterSystem => ({ roles: [{ kind: "bliptoaster", config: { chip } }] });

// An iNES header prefix with the given mapper number.
const inesHeader = (mapper: number): Uint8Array => {
  const h = new Uint8Array(16);
  h[0] = 0x4e; h[1] = 0x45; h[2] = 0x53; h[3] = 0x1a;
  h[6] = (mapper & 0x0f) << 4;
  h[7] = mapper & 0xf0;
  return h;
};

test("BlipToaster 2A03 exposes the full core CC set, not a curated pick", () => {
  const names = expandRomSpec(BLIPTOASTER_SPECS["2a03"]).map((p) => p.name);
  // the ones the first cut dropped
  for (const n of [
    "Pulse 1 MOD Hack", "Pulse 1 MOD Rate", "Pulse 1 Fine Bend", "Pulse 1 Envelope Mode",
    "Pulse 1 Gate Length", "Pulse 1 Sweep Direction", "Pulse 1 Velocity Curve", "Pulse 1 Sustain Pedal",
    "Triangle Linear Reload", "Noise Envelope Rate", "DMC Wave Traveler", "DMC Traveler Speed",
    "DMC Traveler Step", "DMC Address Override", "DMC Start Address", "DMC Direct PCM", "DMC DAC Value",
  ])
    expect(names.includes(n)).toEqual(true);
  // ...and the ones that must never become lanes: panic messages and the RPN handshake
  for (const cc of [120, 121, 123, 100, 101, 6, 38])
    expect(expandRomSpec(BLIPTOASTER_SPECS["2a03"]).some((p) => p.cc === cc)).toEqual(false);
});

test("triangle has no volume and pulses have no linear reload", () => {
  const core = expandRomSpec(BLIPTOASTER_SPECS["2a03"]);
  expect(core.some((p) => p.name === "Triangle Volume")).toEqual(false);
  expect(core.some((p) => p.name === "Pulse 1 Linear Reload")).toEqual(false);
  expect(core.some((p) => p.name === "Triangle Linear Reload")).toEqual(true);
});

test("each BlipToaster build adds its own voices and controls", () => {
  const named = (chip: string) => expandRomSpec(BLIPTOASTER_SPECS[chip]).map((p) => p.name);
  expect(named("vrc6").includes("VRC6 Saw Overdrive")).toEqual(true);
  expect(named("vrc7").includes("FM 3 Volume")).toEqual(true);
  expect(named("s5b").includes("Square C Volume")).toEqual(true);
  expect(named("n163").includes("Wave 3 Volume")).toEqual(true);
  expect(named("mmc5").includes("MMC5 Pulse 2 Envelope Mode")).toEqual(true);
  // MMC5's squares have no sweep, unlike the 2A03 pulses they mirror
  expect(named("mmc5").includes("MMC5 Pulse 1 Sweep Rate")).toEqual(false);
  // the base build has none of them
  expect(named("2a03").some((n) => /VRC6|FM |Square [ABC]|Wave \d|MMC5/.test(n))).toEqual(false);
});

test("chip-global controls get ONE lane, not one per voice", () => {
  // The VRC7 custom patch is a single shared user instrument (OPLL has only one), and the S5B
  // envelope + noise generator are chip-wide. Duplicating them per voice would be a lie.
  const vrc7 = expandRomSpec(BLIPTOASTER_SPECS.vrc7);
  expect(vrc7.filter((p) => p.name === "FM Attack").length).toEqual(1);
  expect(vrc7.filter((p) => p.cc === 73).length).toEqual(1);
  const s5b = expandRomSpec(BLIPTOASTER_SPECS.s5b);
  expect(s5b.filter((p) => p.cc === 29).length).toEqual(1);
  // ...while a genuinely per-voice control is repeated
  expect(vrc7.filter((p) => p.cc === 7 && p.name.startsWith("FM ")).length).toEqual(6);
});

test("no lane for CC76-79, or for CC1 on the VRC7 FM / S5B voices: the ROM no longer has an LFO", () => {
  // BlipToaster dropped its software vibrato/tremolo LFO (2026-10-22) - CC76-79 do nothing, and CC1 was an alias of
  // its vibrato depth on the FM and 5B voices. Vibrato and tremolo are the DAW's to play, as pitch bend and CC7, and
  // a lane that moves nothing is worse than none.
  for (const chip of Object.keys(BLIPTOASTER_SPECS)) {
    const params = expandRomSpec(BLIPTOASTER_SPECS[chip]);
    expect(params.some((p) => p.cc >= 76 && p.cc <= 79)).toEqual(false);
  }
  const vrc7 = expandRomSpec(BLIPTOASTER_SPECS.vrc7);
  expect(vrc7.some((p) => p.cc === 1 && (p.name.startsWith("FM ") || p.name.startsWith("Poly")))).toEqual(false);
  const s5b = expandRomSpec(BLIPTOASTER_SPECS.s5b);
  expect(s5b.some((p) => p.cc === 1 && p.name.startsWith("Square "))).toEqual(false);
  // ...while the 2A03 pulses keep CC1 as duty
  expect(expandRomSpec(BLIPTOASTER_SPECS["2a03"]).some((p) => p.cc === 1)).toEqual(true);
});

test("VRC7 drops CC15, which that build does not implement", () => {
  expect(expandRomSpec(BLIPTOASTER_SPECS.vrc7).some((p) => p.cc === 15)).toEqual(false);
  expect(expandRomSpec(BLIPTOASTER_SPECS["2a03"]).some((p) => p.cc === 15)).toEqual(true);
});

test("no ROM table overflows its system's slot budget", () => {
  // The projection truncates, so an over-long table silently loses entries instead of failing.
  const sizes: Record<string, number> = { mgb: MGB_PARAMETERS.length };
  for (const chip of Object.keys(BLIPTOASTER_SPECS)) sizes[chip] = expandRomSpec(BLIPTOASTER_SPECS[chip]).length;
  for (const [name, n] of Object.entries(sizes)) {
    if (n > CC_SLOTS_PER_SYSTEM) throw new Error(`${name} needs ${n} lanes, budget is ${CC_SLOTS_PER_SYSTEM}`);
    expect(n > 0).toEqual(true);
  }
});

test("an unknown or absent chip falls back to the 2A03 core", () => {
  const core = expandRomSpec(BLIPTOASTER_SPECS["2a03"]).length;
  expect(parametersOf("bliptoaster", { chip: "fictional" })?.length).toEqual(core);
  expect(parametersOf("bliptoaster", {})?.length).toEqual(core);
  expect(parametersOf("bliptoaster")?.length).toEqual(core);
});

test("the chip comes off the iNES mapper, with 69 resolving to the base build", () => {
  expect(inesMapper(inesHeader(85))).toEqual(85);
  expect(blipToasterChip(inesHeader(5))).toEqual("mmc5");
  expect(blipToasterChip(inesHeader(19))).toEqual("n163");
  expect(blipToasterChip(inesHeader(24))).toEqual("vrc6");
  expect(blipToasterChip(inesHeader(85))).toEqual("vrc7");
  // FME-7 is BOTH the base build's kit-banking mapper and the Sunsoft 5B mapper, and the two ROMs are
  // otherwise header-identical, so it resolves to the subset that is never wrong.
  expect(blipToasterChip(inesHeader(69))).toEqual("2a03");
  expect(blipToasterChip(inesHeader(0))).toEqual("2a03");
});

test("an unreachable voice leaves its slot unclaimed rather than mis-routing", () => {
  // FourChannelsPerInstance cannot address a ROM's fifth voice onward, so DMC and every VRC7 FM lane go.
  const four = projectParameterMap([bt("vrc7"), bt("vrc7")], MidiRouting.FourChannelsPerInstance, registry);
  expect(four.some((s) => s.name.startsWith("DMC "))).toEqual(false);
  expect(four.some((s) => s.name.startsWith("FM "))).toEqual(false);
  expect(four.some((s) => s.name === "Pulse 1 Duty")).toEqual(true);
  // OneChannelPerInstance reaches only voice 1, so nothing but Pulse 1 survives.
  const one = projectParameterMap([bt("vrc7"), bt("vrc7")], MidiRouting.OneChannelPerInstance, registry);
  expect(one.every((s) => s.name.startsWith("Pulse 1 "))).toEqual(true);
  expect(one.length > 0).toEqual(true);
});

test("claimed slots pack from 0 with no gaps, so dropping one does not shift the rest apart", () => {
  const map = projectParameterMap([bt("vrc7")], MidiRouting.FourChannelsPerInstance, registry);
  expect(map.map((s) => s.slot)).toEqual(map.map((_, i) => i));
});

// The bounds check on the real tables, as parameterMap.test.ts ran it before 81f58bc96 (the shell file runs it on a
// test-local table now): the VRC7, MMC5 and N163 builds beside mGB.
const mgb: ParameterSystem = { roles: [{ kind: "mgb" }] };

test("every claimed slot stays inside the pool and is claimed once", () => {
  const map = projectParameterMap([bt("vrc7"), bt("mmc5"), mgb, bt("n163")], MidiRouting.SendToAll, registry);
  for (const s of map) {
    expect(s.slot >= 0 && s.slot < MAX_PARAMETER_SYSTEMS * CC_SLOTS_PER_SYSTEM).toEqual(true);
    expect(s.cc >= 0 && s.cc <= 127).toEqual(true);
    expect(s.channel >= 0 && s.channel <= 15).toEqual(true);
  }
  expect(new Set(map.map((s) => s.slot)).size).toEqual(map.length);
});
