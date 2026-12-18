// The shell's sources hold no cart or console LITERAL (docs/modular-graph-phase-f4a-design.md section 7.2): after F4a a
// console is known by its descriptor (src/consoles.ts reads the generated registries), a ROM is classified by its
// content through one, and a save path or a file-filter pattern takes its extensions from the same descriptor. A
// literal that spelled "gb" or ".nes" again would be a second copy of a console's knowledge in the shell - exactly what
// the package split removes - so the rule is a test rather than a review note.
//
// The scan walks TypeScript's syntax tree (the pinned `typescript-5` the boundary check loads), not a regular
// expression and not a bare token scan: a comment that says "gb" is trivia, a template's head and each of its spans are
// read, and a template's `${...}` or a regular expression cannot move the walk's place. It reads the three shapes the
// removed tables took: a table's property name (`{ gb: "sameboy" }`, an interface member, an enum member), a pattern
// that reads an extension (`/\.gbc?$/i`) and a string or template text that ends in one (`rom.gb`). The guarded ids,
// extensions, cores and node types are the registry's, not a list here: the console registry's list is read below, so a
// console a product adds later is guarded without an edit to this test. It catches an accident, not a determined
// author: a computed platform (["g", "b"].join("")) and a dotless pattern (/(gb|gbc)$/) are invisible to it, as the
// boundary check says of itself.
//
// The scanner is Node's, so the test spawns test/source-literals/run-scan.mjs, as the boundary test spawns its runner.
// It walks src/, cli/ and ui/ (each skipping its generated/ tree), so the shell's three trees are held to the same
// rule; the guard sets are the registries', and a fixture pins each directory's walk.
import { test, expect } from "@retroplug/testing";
import { consoleDescriptors } from "../../src/consoles";
import { PACKAGE_IDS } from "../../src/generated/packages";
import { embedsRegistry, kitFormatsRegistry, trackerIntegrationsRegistry } from "../../src/contributions/app";
import { declaredNodeTypes } from "../../src/graph/protocolNodes";

/** The carts that left this tree, with the ids their packs register (pack id, role kinds, tracker integration and kit
 *  format ids), frozen as they stood when they left: the shell still spells none of them, and the v3 to v4 migration's
 *  frozen keys below must name a guarded literal. BlipToaster's pack is a private dev pack in its own ROM repo since
 *  part 6b-2; smsggdj's pack is its own public repo's since part 6c-2, and risa's since part 6d-2. */
const DEPARTED_CARTS: Record<string, readonly string[]> = {
  bliptoaster: ["bliptoaster", "bliptoaster-assets"],
  smsggdj: ["smsggdj", "sms-sync"],
  risa: ["risa", "risa-assets", "risa-sync"],
};
const CART_KNOWLEDGE = Object.values(DEPARTED_CARTS).flat();

/** The consoles whose pack left this tree, with the ids their descriptors register (platform ids, ROM extensions and
 *  node types; the key is the core, its role kind and its package's id), frozen as they stood when they left: the
 *  shell still spells none of them. Mesen's NES, GBA, Master System and Game Gear are a pack of its own repo
 *  (RetroPlug-mesen) since docs/mesen-out-design.md. While a product still links one, the case below holds its
 *  registered ids to these. */
const DEPARTED_CONSOLES: Record<
  string,
  {
    readonly platforms: readonly string[];
    readonly extensions: readonly string[];
    readonly nodeTypes: readonly string[];
  }
> = {
  mesen: {
    platforms: ["gba", "gg", "nes", "sms"],
    extensions: [".gba", ".gg", ".nes", ".sms"],
    nodeTypes: ["rp.mesen.gba", "rp.mesen.nes", "rp.mesen.sms"],
  },
};
const DEPARTED = Object.values(DEPARTED_CONSOLES);

/** The console registry's platform ids, ROM extensions, cores and node types: the descriptors' own, so nothing here is a
 *  second copy. */
const PLATFORM_IDS = [
  ...new Set([
    ...consoleDescriptors().flatMap((console) => console.platforms.map((platform) => platform.id)),
    ...DEPARTED.flatMap((console) => console.platforms),
  ]),
].sort();
const ROM_EXTENSIONS = [
  ...new Set([
    ...consoleDescriptors().flatMap((console) => console.platforms.flatMap((platform) => platform.extensions)),
    ...DEPARTED.flatMap((console) => console.extensions),
  ]),
].sort();
const CORE_IDS = [
  ...new Set([...consoleDescriptors().map((console) => console.core), ...Object.keys(DEPARTED_CONSOLES)]),
].sort();
/** The one declared node type the shell spells, and why: the MIDI routing node's, which buildGraph builds itself for
 *  every document (core's manifest declares it). It is exempt from the family guard too, because the midi package's name
 *  claims the rp.midi. prefix the routing node already sits in; every other rp.midi.* type is still guarded. The
 *  family's split: core owns `rp.midi.route` alone, the midi package any other `rp.midi.*` type. */
const SHELL_NODE_TYPES = ["rp.midi.route"];
/** Every guarded node type: each console's system node, and every protocol node type a listed package's manifest
 *  declares (its script nodes), but for the shell's own. Both are the registries', so a package a product adds is
 *  guarded without an edit here. */
const NODE_TYPES = [
  ...new Set([
    ...consoleDescriptors().map((console) => console.nodeType),
    ...DEPARTED.flatMap((console) => console.nodeTypes),
    ...declaredNodeTypes(),
  ]),
]
  .filter((type) => !SHELL_NODE_TYPES.includes(type))
  .sort();
/** The shell's own node vocabulary: the nodes it builds itself (rp.core.split and -add, rp.host.midi-in/-out and
 *  audio-out) and the MIDI routing node it names as a constant, which is why those three packages' families are not
 *  guarded. A DSP chain the kit compiler assembles is the third. It is the one deliberate exception, and it is small
 *  enough to read. */
const SHELL_NODE_PACKAGES = ["core", "dsp", "host-io"];
/** The node types a package registers in its native node set, which no manifest lists: a family prefix per listed
 *  package, so a shell file spelling rp.launchpad.surface-in (the Launchpad's device node) is a hit even though no
 *  manifest declares that type. The departed carts' and consoles' prefixes are guarded through DEPARTED_CARTS and
 *  DEPARTED_CONSOLES. */
const NODE_PREFIXES = [
  ...new Set(
    PACKAGE_IDS.filter((id) => !SHELL_NODE_PACKAGES.includes(id))
      .concat(Object.keys(DEPARTED_CARTS), Object.keys(DEPARTED_CONSOLES))
      .map((id) => `rp.${id}.`),
  ),
].sort();
/** The packages' own ids: what a kit is compiled by, an embedded ROM is loaded by and an integration is looked up by.
 *  A cart's or a console's id is its package's knowledge, so the shell spells none of them either. */
const CART_IDS = [
  ...new Set([
    ...embedsRegistry.items().map((embed) => embed.id),
    ...trackerIntegrationsRegistry.items().map((integration) => integration.id),
    ...kitFormatsRegistry.items().map((format) => format.id),
    ...CART_KNOWLEDGE,
  ]),
].sort();

/** The shell's own trees, which rule 9 judges and the scan below walks. One constant, because both cases have to name
 *  all three: the fixture case scans it too, so a directory dropping out of the real case fails there as well. */
const SHELL_DIRS = "src,cli,ui";

/** The one deliberate copy of a package's knowledge in the shell, held to being used: the project migrations' frozen
 *  tables. The v2 to v3 step's enum tables are keyed by role kind, and five of those kinds are a console's or a cart's
 *  own (the guard reads a cart's role kinds too, from its pack.json); the v1 to v2 step's core table is keyed by the
 *  v1 writer's three platforms and names their cores. A step may not read the registry: it freezes what its writer
 *  meant, so a package's rename or a console another pack provides cannot move what an old file means (decision 13).
 *  Its keys are the old file's spellings, not a lookup, and they stay. */
const FROZEN_MIGRATION_KEYS = [
  { file: "packages/retroplug/src/projectConfig.ts", value: "gb" },
  { file: "packages/retroplug/src/projectConfig.ts", value: "nes" },
  { file: "packages/retroplug/src/projectConfig.ts", value: "gba" },
  { file: "packages/retroplug/src/projectConfig.ts", value: "sameboy" },
  { file: "packages/retroplug/src/projectConfig.ts", value: "mesen" },
  { file: "packages/retroplug/src/projectConfig.ts", value: "mgb" },
  { file: "packages/retroplug/src/projectConfig.ts", value: "bliptoaster" },
  { file: "packages/retroplug/src/projectConfig.ts", value: "bliptoaster-assets" },
];

interface ByteStream {
  getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> };
}
declare const tjs: {
  env: Record<string, string | undefined>;
  spawn(
    args: string[],
    opts: { stdout: "pipe"; stderr: "pipe" },
  ): {
    stdout: ByteStream | null;
    stderr: ByteStream | null;
    wait(): Promise<{ exit_status: number; term_signal: string | null }>;
  };
};

async function text(stream: ByteStream | null): Promise<string> {
  if (!stream) return "";
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  let total = 0;
  for (const c of chunks) total += c.length;
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return new TextDecoder().decode(all);
}

/** The scan's findings over a tree: `--root` names a fixture that spells literals, no argument the real tree. */
async function scan(root?: string, dirs = "src"): Promise<{ file: string; value: string }[]> {
  const args = [
    tjs.env.RP_NODE || "node",
    "test/source-literals/run-scan.mjs",
    "--platforms",
    PLATFORM_IDS.join(","),
    "--extensions",
    ROM_EXTENSIONS.join(","),
    "--cores",
    CORE_IDS.join(","),
    "--node-types",
    NODE_TYPES.join(","),
    "--node-prefixes",
    NODE_PREFIXES.join(","),
    "--node-exempt",
    SHELL_NODE_TYPES.join(","),
    "--carts",
    CART_IDS.join(","),
    "--dirs",
    dirs,
    ...(root ? ["--root", root] : []),
  ];
  const child = tjs.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [out, err, status] = await Promise.all([text(child.stdout), text(child.stderr), child.wait()]);
  if (status.term_signal || status.exit_status !== 0) throw new Error(`the literal scan failed: ${err || out}`);
  return (JSON.parse(out) as { literals: { file: string; value: string }[] }).literals;
}

test("the shell's sources, cli/ and ui/ spell no platform, ROM extension or cart id", async () => {
  console.log(
    `# the registry's ids: ${PLATFORM_IDS.join(", ")}; extensions: ${ROM_EXTENSIONS.join(", ")}; ` +
      `cores: ${CORE_IDS.join(", ")}; node types: ${NODE_TYPES.join(", ")}; prefixes: ${NODE_PREFIXES.join(", ")}; ` +
      `carts: ${CART_IDS.join(", ")}`,
  );
  const literals = await scan(undefined, SHELL_DIRS);
  console.log(`# platform/extension/core/node-type/cart literals: ${JSON.stringify(literals)}`);
  const remaining = literals.filter(
    (hit) => !FROZEN_MIGRATION_KEYS.some((key) => key.file === hit.file && key.value === hit.value),
  );
  expect(remaining).toEqual([]);
  // An exemption that names nothing is stale, and a stale one would hide the next real hit in that file.
  const stale = FROZEN_MIGRATION_KEYS.filter(
    (key) => !literals.some((hit) => hit.file === key.file && hit.value === key.value),
  );
  expect(stale).toEqual([]);
  // The node-type exception names a type the manifests really declare: one that stopped naming it is stale too.
  expect(declaredNodeTypes().includes("rp.midi.route")).toBe(true);
});

test("a departed console's frozen ids are its descriptors' own while a product still links it", () => {
  // The freeze is what keeps a departed console's ids guarded once no product links it. While one still does, the
  // registry's ids for that core are held to the frozen ones; with none linked there is nothing to compare.
  for (const [core, frozen] of Object.entries(DEPARTED_CONSOLES)) {
    const linked = consoleDescriptors().filter((console) => console.core === core);
    if (linked.length === 0) continue;
    const platforms = linked.flatMap((console) => console.platforms);
    expect([...new Set(platforms.map((platform) => platform.id))].sort()).toEqual([...frozen.platforms]);
    expect([...new Set(platforms.flatMap((platform) => platform.extensions))].sort()).toEqual([...frozen.extensions]);
    expect(linked.map((console) => console.nodeType).sort()).toEqual([...frozen.nodeTypes]);
  }
});

test("the walk reads a table's keys, a pattern and a template tail, not a comment or a property access", async () => {
  // The fixture spells platform ids, ROM extensions, a core id and a node type as string literals, as a table's keys and
  // as a pattern, in every place a program holds one. It says "gb" and "sms" in a comment, reads `CORE_BY_PLATFORM.gb`
  // (a property access, which is a read of a table the walk already judged by its declaration), keeps an unrelated key
  // and two patterns with no escaped dot, and names every platform in src/generated: none of those is the shell's to
  // change or a hit.
  const literals = await scan("test/source-literals/fixtures/literals");
  expect(literals).toEqual([
    { file: "packages/retroplug/src/render.ts", value: "gb" },
    { file: "packages/retroplug/src/render.ts", value: ".nes" },
    { file: "packages/retroplug/src/render.ts", value: "*.gba" },
    { file: "packages/retroplug/src/render.ts", value: "gb" },
    { file: "packages/retroplug/src/render.ts", value: ".gbc" },
    { file: "packages/retroplug/src/render.ts", value: ".sms" },
    { file: "packages/retroplug/src/tables.ts", value: "gb" },
    { file: "packages/retroplug/src/tables.ts", value: "sameboy" },
    { file: "packages/retroplug/src/tables.ts", value: "nes" },
    { file: "packages/retroplug/src/tables.ts", value: "mesen" },
    { file: "packages/retroplug/src/tables.ts", value: "gb" },
    { file: "packages/retroplug/src/tables.ts", value: "/\\.(gb|gbc)$/i" },
    { file: "packages/retroplug/src/tables.ts", value: "rp.sameboy.gb" },
    { file: "packages/retroplug/src/tables.ts", value: "sameboy" },
    { file: "packages/retroplug/src/tables.ts", value: "rom.gb" },
  ]);
});

test("the third directory is walked: the pre-move ui/ hit is found there", async () => {
  // Before the views moved, ui/screens/grid/useRisaRuntime.ts was the one ui/ file spelling a cart's id. It scans the
  // list the real case scans, so a directory leaving SHELL_DIRS fails this case too, and a return of that shape fails
  // the real tree's.
  const literals = await scan("test/source-literals/fixtures/literals-ui", SHELL_DIRS);
  expect(literals).toEqual([
    { file: "packages/retroplug/ui/screens/grid/useRisaRuntime.ts", value: "risa" },
    { file: "packages/retroplug/ui/screens/grid/useRisaRuntime.ts", value: "/roms/risa.nes" },
  ]);
});

test("a whitespace string ending in an extension is prose, and a path is not", async () => {
  // The CLI's help texts name their inputs in a sentence ("... a ROM (.nes/.gb), or a .sav"); a value a program
  // compares is a path with no whitespace in it. The fixture holds one of each, and the prose is not a hit.
  const literals = await scan("test/source-literals/fixtures/literals-cli", "cli");
  expect(literals).toEqual([{ file: "packages/retroplug/cli/args.ts", value: "roms/cart.nes" }]);
});
