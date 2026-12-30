// The console descriptor registry (src/consoles.ts) held to recorded answers: the classification, battery, system-node
// field and stream tables of ./recorded.ts, over the inputs of ./cases.ts. Where a console's data lives must not move
// what the shell answers, so each table is asked through the shell's own code paths: the knob rows through systemKnobs
// and droppedKnobs, the streams through the perChannel shape buildGraph wires, and the classification table through
// classifyRom's tiered reader.
//
// A failure of a recorded table is a real change to what the shell answers. An intentional one re-records the tables it
// moves (classify, battery, knobs, streams) in the same commit, and the diff of recorded.ts is what to review:
//
//   RP_CONSOLE_RECORD_UPDATE=1 pnpm test consoles/registry                    every table
//   RP_CONSOLE_RECORD_UPDATE=<table>[,<table>...] pnpm test consoles/registry  those alone
//
// It is refused in CI (../_rerecord.ts), and the plain rerun is the check.
//
// The rest of the file is what the descriptor's own shape has to hold: the registered platform and core sets
// projectConfig validates against, the splits' tap modes, a console that misdeclares itself, and the contributions the
// generated list builds.
import { test, expect } from "@retroplug/testing";
import { tjs } from "@retroplug/testing/tjs";
import { onRerecord } from "../_rerecord";
import "../_trackfix";
import { toneRom } from "../systems/fixtures";
import { classifyRom } from "../../src/systemsStore";
import { realCartsRegistry } from "../../src/contributions/consoleRegistries";
import {
  consoleDescriptors,
  consoleFor,
  detectPlatform,
  detectorAnswer,
  platformEntry,
  registeredCores,
  registeredPlatforms,
  romHasBattery,
  sniffLengths,
} from "../../src/consoles";
import {
  buildGraph,
  droppedKnobs,
  exportModeOf,
  systemKnobs,
  type GraphModel,
  type GraphSystem,
} from "../../src/graph/buildGraph";
import { defaultCoreFor, systemNodeTypeFor } from "../../src/platform";
import type { ConsoleDescriptor } from "../../src/consoles";
import type { HostBackend } from "../../src/backend";
import { coreSchema, parseConfig, platformSchema } from "../../src/projectConfig";
import { BATTERY_CASES, CLASSIFY_CASES, FOREIGN_FIELDS, KNOB_TYPES, KNOB_VALUES, OWN_FIELDS, STREAM_MODES } from "./cases";
import {
  RECORDED_BATTERY,
  RECORDED_CLASSIFY,
  RECORDED_KNOBS,
  RECORDED_STREAMS,
  type RecordedKnob,
  type RecordedStreams,
} from "./recorded";

// The recorded answers are JSON text ("-" for absent), so a value round-trips by that spelling.
const ABSENT = "-";
const spell = (v: unknown): string => (v === undefined ? "undefined" : JSON.stringify(v));

/** What classifyRom answers for each case, and the lengths it read of it. A reader that records what it was asked for:
 *  classifyRom is the one place ROM bytes enter TS, so its reads are the registry's. */
function classifyAnswers(): { platform: string; reads: number[] }[] {
  return CLASSIFY_CASES.map((c) => {
    const reads: number[] = [];
    const reader = {
      readFilePrefix: (_path: string, length: number) => {
        reads.push(length);
        return c.bytes.subarray(0, length);
      },
    } as unknown as HostBackend;
    return { platform: String(classifyRom(reader, `/x${c.ext ?? ""}`)), reads };
  });
}

const batteryAnswers = (): boolean[] => BATTERY_CASES.map((c) => romHasBattery(c.header, c.platform));

/** One row per (type, field, value) of the cases: systemKnobs for the node's settings, construct fields and params, and
 *  droppedKnobs for what the document leaves out. */
function knobAnswers(): RecordedKnob[] {
  return KNOB_TYPES.flatMap((type) =>
    [...OWN_FIELDS[type], ...FOREIGN_FIELDS[type]].flatMap((field) =>
      KNOB_VALUES.map((value): RecordedKnob => {
        const config = { [field]: value };
        const answers = systemKnobs({ type, coreConfig: config });
        const of = (o: Record<string, unknown>) =>
          Object.prototype.hasOwnProperty.call(o, field) ? spell(o[field]) : ABSENT;
        const dropped = droppedKnobs(type, config).length > 0;
        return [type, field, spell(value), of(answers.settings), of(answers.construct), of(answers.params), dropped];
      }),
    ),
  );
}

// The platform each recorded node type runs, as the store places it: the model only needs one a console registers.
const PLATFORM_OF: Readonly<Record<string, string>> = {
  "rp.sameboy.gb": "gb",
};

/** The streams each type reports in each mode, read off the one shape that prints them: a lone system in the perChannel
 *  shape wires stream k to its own output bus, so the out node's `buses` and the ports the wires leave say which
 *  streams a mode reports - and exportModeOf is measured on the way, since it is what the shape chooses the mode by. */
function streamAnswers(): RecordedStreams[] {
  const labels = ["mix", "stereoModPins", "pinsPlusRef", "individualMono"];
  return KNOB_TYPES.flatMap((type) =>
    STREAM_MODES.map((mode): RecordedStreams => {
      // The recorded type (the Game Boy) declares no export modes, so every mode is reached under the one routing; a
      // console's pins and channels splits are held by the build-graph goldens' fixture-console rows.
      const routing = "onePerInstance";
      const system = {
        id: 1,
        platform: PLATFORM_OF[type],
        type,
        linkGroup: 0,
        exportMode: exportModeOf(type, { channelExportMode: labels[mode] }),
        resources: { rom: 1 },
        romName: "rom1",
        pipeline: [],
        coreConfig: { channelExportMode: labels[mode] },
      } as unknown as GraphSystem;
      const built = buildGraph({
        systems: [system],
        routing: routing as GraphModel["routing"],
        shape: { kind: "perChannel" },
      });
      const out = built.document.nodes.find((node) => node.id === "out")!;
      const ports = built.document.wires
        .filter((wire) => wire.to.startsWith("out.out."))
        .map((wire) => ({
          at: Number(wire.to.slice("out.out.".length).split("-")[0]),
          port: wire.from.slice("sys-1.".length),
        }))
        .sort((a, b) => a.at - b.at)
        .map((wire) => wire.port);
      return [type, mode, out.settings?.buses as number[], ports];
    }),
  );
}

/** What tells two rows of a table apart: a knob's type, field and value, a stream's type and mode. */
const knobKey = (row: RecordedKnob): string => row.slice(0, 3).join(" ");
const streamKey = (row: RecordedStreams): string => row.slice(0, 2).join(" ");

/** The rows of `recorded` and `fresh` that differ, a row only one of them has among them. */
function differing<T>(recorded: readonly T[], fresh: readonly T[], key: (row: T) => string): string[] {
  const rows = (list: readonly T[]) => new Map(list.map((row) => [key(row), JSON.stringify(row)]));
  const [was, now] = [rows(recorded), rows(fresh)];
  return [...new Set([...was.keys(), ...now.keys()])]
    .filter((k) => was.get(k) !== now.get(k))
    .map((k) => `${k}: ${now.get(k) ?? "no such case"} (recorded ${was.get(k) ?? "nothing"})`);
}

/** `fresh` in the order `recorded` holds its rows, a new row last. */
function inRecordedOrder<T>(recorded: readonly T[], fresh: readonly T[], key: (row: T) => string): T[] {
  const at = new Map(recorded.map((row, i) => [key(row), i]));
  const rank = (row: T): number => at.get(key(row)) ?? recorded.length;
  return [...fresh].sort((a, b) => rank(a) - rank(b));
}

/** A literal as recorded.ts spells it: JSON with a space after each comma. */
const literal = (v: unknown): string => (Array.isArray(v) ? `[${v.map(literal).join(", ")}]` : JSON.stringify(v));

/** A table's lines, `perLine` entries to each. */
function tableLines(entries: readonly unknown[], perLine: number): string {
  const lines: string[] = [];
  for (let i = 0; i < entries.length; i += perLine) {
    lines.push(`  ${entries.slice(i, i + perLine).map(literal).join(", ")},`);
  }
  return lines.join("\n");
}

const TABLES: Readonly<Record<string, { readonly constant: string; lines(): string }>> = {
  classify: {
    constant: "RECORDED_CLASSIFY",
    lines: () => tableLines(classifyAnswers().map((a) => a.platform), 8),
  },
  battery: { constant: "RECORDED_BATTERY", lines: () => tableLines(batteryAnswers(), 14) },
  knobs: {
    constant: "RECORDED_KNOBS",
    lines: () => tableLines(inRecordedOrder(RECORDED_KNOBS, knobAnswers(), knobKey), 1),
  },
  streams: {
    constant: "RECORDED_STREAMS",
    lines: () => tableLines(inRecordedOrder(RECORDED_STREAMS, streamAnswers(), streamKey), 1),
  },
};

onRerecord("RP_CONSOLE_RECORD_UPDATE", Object.keys(TABLES), async (names) => {
  const path = "test/consoles/recorded.ts";
  let source = new TextDecoder().decode(await tjs.readFile(path));
  for (const name of names) {
    const { constant, lines } = TABLES[name];
    const open = source.indexOf(" = [\n", source.indexOf(`export const ${constant}:`)) + " = [\n".length;
    const close = source.indexOf("\n];\n", open);
    source = source.slice(0, open) + lines() + source.slice(close);
  }
  await tjs.writeFile(path, source);
});

test("a ROM classifies as recorded, reading one tier at a time until a detector claims it", () => {
  const wrong: string[] = [];
  const readWrong: string[] = [];
  const answers = classifyAnswers();
  expect(RECORDED_CLASSIFY.length).toBe(CLASSIFY_CASES.length);
  CLASSIFY_CASES.forEach((c, i) => {
    const { platform: got, reads } = answers[i];
    const where = `${c.name}${c.ext === undefined ? "" : ` ${c.ext}`}`;
    if (got !== RECORDED_CLASSIFY[i]) wrong.push(`${where}: ${got} (recorded ${RECORDED_CLASSIFY[i]})`);
    // The tiers are the registry's prefix lengths, shortest first: a file one tier's detectors claim costs the reads
    // up to that tier, and anything else reads every tier.
    const lengths = sniffLengths();
    const tier = lengths.findIndex((n) => detectPlatform(c.bytes.subarray(0, n), undefined) !== "unknown");
    const cheap = tier < 0 ? "unknown" : detectPlatform(c.bytes.subarray(0, lengths[tier]), undefined);
    const want = tier < 0 ? [...lengths] : lengths.slice(0, tier + 1);
    if (JSON.stringify(reads) !== JSON.stringify(want)) {
      readWrong.push(`${where}: the reads ${reads.join(",")} (want ${want.join(",")})`);
    }
    if (cheap !== "unknown" && got !== cheap) {
      wrong.push(`${where}: answered ${got} at the deep tier, the cheap one said ${cheap}`);
    }
  });
  if (wrong.length) console.log(`# classification differs:\n#   ${wrong.join("\n#   ")}`);
  if (readWrong.length) console.log(`# reads differ:\n#   ${readWrong.join("\n#   ")}`);
  expect(wrong).toEqual([]);
  expect(readWrong).toEqual([]);
});

test("the battery rule gives the recorded answers", () => {
  const wrong: string[] = [];
  const answers = batteryAnswers();
  expect(RECORDED_BATTERY.length).toBe(BATTERY_CASES.length);
  BATTERY_CASES.forEach((c, i) => {
    if (answers[i] !== RECORDED_BATTERY[i]) wrong.push(`${c.name}: ${answers[i]} (recorded ${RECORDED_BATTERY[i]})`);
  });
  if (wrong.length) console.log(`# battery differs:\n#   ${wrong.join("\n#   ")}`);
  expect(wrong).toEqual([]);
});

test("a ROM is read in two tiers, the cheap one first, and the deep one only when the first declines", () => {
  // A reader that records what it was asked for: classifyRom is the one place ROM bytes enter TS, so its reads are the
  // registry's reads.
  const reads: number[] = [];
  const bytes: Record<string, Uint8Array> = {};
  const reader = {
    readFilePrefix: (path: string, length: number) => {
      reads.push(length);
      const whole = bytes[path] ?? new Uint8Array();
      return whole.subarray(0, Math.min(length, whole.length));
    },
  } as unknown as HostBackend;
  const load = (path: string, b: Uint8Array) => {
    bytes[path] = b;
    reads.length = 0;
    return classifyRom(reader, path);
  };

  // The fixture's magic answers in the first, 16-byte read and pays nothing more, whatever its extension says.
  expect(load("/roms/cart.gb", toneRom())).toBe("fixture");
  expect(reads).toEqual([16]);
  // The Game Boy logo sits past the first tier, so a file the first tier declines costs the second read.
  expect(load("/roms/cart.rpfix", bytesOf(gbLike(), 0x8000))).toBe("gb");
  expect(reads).toEqual([16, 0x134]);
  // And a file carrying nothing reads every tier, and no registered console takes it by its extension alone.
  expect(load("/roms/cart.gb", new Uint8Array(0x8000))).toBe("unknown");
  expect(reads).toEqual([16, 0x134]);
  // The registry's tiers are the descriptors' distinct prefix lengths, ascending.
  expect(sniffLengths()).toEqual([16, 0x134]);
});

test("each system node's settings, construct fields and params answer every probed value as recorded", () => {
  expect(KNOB_TYPES.filter((type) => !consoleFor(type))).toEqual([]);
  const wrong = differing(RECORDED_KNOBS, knobAnswers(), knobKey);
  if (wrong.length) console.log(`# fields differ:\n#   ${wrong.slice(0, 40).join("\n#   ")}`);
  expect(wrong).toEqual([]);
});

test("buildGraph wires the recorded streams in every export mode", () => {
  const wrong = differing(RECORDED_STREAMS, streamAnswers(), streamKey);
  if (wrong.length) console.log(`# streams differ:\n#   ${wrong.join("\n#   ")}`);
  expect(wrong).toEqual([]);
});

test("the fields cases.ts probes are the ones the descriptors hold, and a field another node owns is on none", () => {
  const wrong: string[] = [];
  for (const type of KNOB_TYPES) {
    const descriptor = consoleFor(type);
    if (!descriptor) {
      wrong.push(`${type}: no descriptor`);
      continue;
    }
    const fields = [
      ...Object.keys(descriptor.settingFields ?? {}),
      ...Object.keys(descriptor.constructFields ?? {}),
      ...(descriptor.configParams ?? []),
    ];
    // Every field the record probed as this type's own is one the descriptor carries, and nothing else is: a table
    // entry the case list missed would be a knob no test measures.
    const own = OWN_FIELDS[type].filter((field) => field !== "linkGroupId");
    if (JSON.stringify([...fields].sort()) !== JSON.stringify([...own].sort())) {
      wrong.push(`${type}: ${fields.join(",")} (own ${own.join(",")})`);
    }
    for (const field of FOREIGN_FIELDS[type]) if (fields.includes(field)) wrong.push(`${type} carries ${field}`);
  }
  expect(wrong).toEqual([]);
});

test("the registry holds the consoles the product's packages contribute, each node type once", () => {
  const types = KNOB_TYPES.map((type) => consoleFor(type));
  expect(types.every((d) => d !== undefined)).toBe(true);
  const nodeTypes = types.map((d) => d!.nodeType);
  expect(new Set(nodeTypes).size).toBe(nodeTypes.length);
  // One descriptor per platform, and each platform's node type is the one the store places it with.
  const wrong: string[] = [];
  for (const platform of registeredPlatforms()) {
    const descriptor = consoleFor(systemNodeTypeFor(platform.id));
    if (!descriptor) wrong.push(`${platform.id}: no descriptor for its node`);
    else if (defaultCoreFor(platform.id) !== descriptor.core) {
      wrong.push(`${platform.id}: core ${String(defaultCoreFor(platform.id))}`);
    }
    if (platformEntry(platform.id)?.id !== platform.id) wrong.push(`${platform.id}: not in the platform list`);
  }
  expect(wrong).toEqual([]);
  // Every core a descriptor names is one the registry knows: the core-config role is named after its core, so a core
  // with no descriptor could not be configured by any role either.
  const cores = registeredCores();
  expect(cores).toEqual(["sameboy", "consolefix"]);
  expect(types.filter((d) => !cores.includes(d!.core)).map((d) => d!.core)).toEqual([]);
});

test("each split's tap mode is the export mode its config patch names", () => {
  // The mode a render builds a node in (the split's configPatch label) and the mode the engine arms for a lone system
  // (its tapMode) must be the same ordinal, or a split renders one layout and arms another.
  const wrong: string[] = [];
  for (const descriptor of consoleDescriptors()) {
    for (const [name, split] of Object.entries(descriptor.splits ?? {})) {
      // A split that changes no config and arms no tap (the Game Boy's four channels) has no mode to agree on.
      if (split.tapMode === undefined && split.configPatch === undefined) continue;
      const modes = descriptor.exportModes;
      const label = modes === undefined ? undefined : split.configPatch?.[modes.field];
      const want = modes !== undefined && typeof label === "string" ? modes.values.indexOf(label) : -1;
      if (want < 0) {
        wrong.push(`${descriptor.id} ${name}: its patch names no export mode (tapMode ${String(split.tapMode)})`);
      } else if (split.tapMode !== want) {
        wrong.push(`${descriptor.id} ${name}: tapMode ${String(split.tapMode)}, the mode is ${want}`);
      }
    }
  }
  if (wrong.length) console.log(`# tap modes differ:\n#   ${wrong.join("\n#   ")}`);
  expect(wrong).toEqual([]);
});

test("a detector that answers a platform its own descriptor does not list is refused, naming the console", () => {
  // The registry's list is the product's, so a console that misdeclares itself cannot be registered in a test: the
  // classification's guard is exercised with the descriptor the registry would be handed.
  const misdeclared: ConsoleDescriptor = {
    id: "fixture.bad",
    core: "consolefix",
    nodeType: "rp.fixture.bad",
    platforms: [{ id: "gb", label: "Game Boy", extensions: [".gb"] }],
    detect: { prefixBytes: 4, rank: 9, run: () => "n64" },
  };
  expect(detectorAnswer(misdeclared, "gb")).toBe("gb");
  expect(() => detectorAnswer(misdeclared, "n64")).toThrow('the console fixture.bad detects "n64"');
  expect(() => detectorAnswer(misdeclared, "n64")).toThrow("which its platforms do not list (gb)");
});

test("every real cart's platform is declared by a registered console, or is nes", () => {
  // A cart whose platform no console registers is dormant, which hides a typo in a real cart's platform: the cart is
  // simply never offered. The one platform a real cart may name with no console of this tree declaring it is `nes`,
  // the N8's, which a pack's console provides; any other dormant cart is a typo. A pack's own carts are checked when
  // the pack's consoles arrive.
  const declared = registeredPlatforms().map((platform) => platform.id);
  const carts = realCartsRegistry.items();
  expect(carts.length).toBeGreaterThan(0);
  const typos = carts.filter((cart) => cart.platform !== "nes" && !declared.includes(cart.platform));
  expect(typos.map((cart) => `${cart.cartNode} (${cart.platform})`)).toEqual([]);
});

test("projectConfig refuses an unknown platform and core, naming the registered set", () => {
  const known = registeredPlatforms().map((p) => p.id);
  // The order is the descriptors': the product's, then each committed package's (this file commits the fixture
  // console).
  expect(known).toEqual(["gb", "fixture"]);
  expect(registeredCores()).toEqual(["sameboy", "consolefix"]);
  const platform = platformSchema.safeParse("n64");
  expect(platform.success).toBe(false);
  expect(platform.error?.issues[0]?.message).toBe(`unknown platform "n64" (known: ${known.join(", ")})`);
  const core = coreSchema.safeParse("gambatte");
  expect(core.success).toBe(false);
  expect(core.error?.issues[0]?.message).toBe(`unknown core "gambatte" (known: sameboy, consolefix)`);
  // parseConfig keeps an entry that fails only on a platform or core no package registers as a placeholder
  // (docs/downloadable-packs-m3-design.md section 1), so a file with one such entry loads the others and saves it back.
  const loaded = parseConfig(
    JSON.stringify({
      schemaVersion: "4",
      systems: [
        { platform: "n64", core: "consolefix" },
        { platform: "gb", core: "sameboy" },
      ],
    }),
  );
  expect(loaded.systems.map((s) => s.platform)).toEqual(["gb"]);
  expect(loaded.placeholders?.map((p) => p.needs)).toEqual([[{ what: "platform", key: "n64", status: "missing" }]]);
});

// ---- the byte builders the two-read test needs, kept minimal: the case list's fixtures are elsewhere ----------------

function bytesOf(at: { at: number; bytes: number[] }, len: number): Uint8Array {
  const b = new Uint8Array(len);
  b.set(at.bytes, at.at);
  return b;
}
function gbLike(): { at: number; bytes: number[] } {
  // The Game Boy logo's first bytes: enough for the 0x134 tier to answer, which is all this test is about.
  return {
    at: 0x104,
    bytes: [
      0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83, 0x00, 0x0c, 0x00, 0x0d,
      0x00, 0x08, 0x11, 0x1f, 0x88, 0x89, 0x00, 0x0e, 0xdc, 0xcc, 0x6e, 0xe6, 0xdd, 0xdd, 0xd9, 0x99,
      0xbb, 0xbb, 0x67, 0x63, 0x6e, 0x0e, 0xec, 0xcc, 0xdd, 0xdc, 0x99, 0x9f, 0xbb, 0xb9, 0x33, 0x3e,
    ],
  };
}
