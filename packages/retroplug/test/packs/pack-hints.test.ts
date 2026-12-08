// ui/app/packHints.ts: the cart packs of a held index that match a ROM, hashed only when one does.
import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import type { IndexEntry, IndexVersion, PackIndex } from "../../src/packs/index/indexFormat";
import { memoryReader } from "../../src/packs/resolve/matchRom";
import type { RomRule } from "../../src/packs/resolve/romRules";
import type { ResolveContext } from "../../src/packs/resolve/resolve";
import {
  computeHints,
  hintFor,
  hintPaths,
  hintsRevision,
  resetPackHintsForTest,
  syncHints,
  type HashCache,
  type HintDeps,
} from "../../ui/app/packHints";

const cartRule: RomRule = { extensions: [".rpfix"], find: { text: "CARTFIX", within: [8, 16] } };
const consoleRule: RomRule = { platform: "fixture", extensions: [".rpfix"], bytes: [{ at: 0, hex: "525046581a" }] };

function v(version: string, f: { provides?: string[]; platforms?: string[]; romRules?: RomRule[] }): IndexVersion {
  return {
    version,
    apiLevel: API_LEVEL,
    archives: { "linux-x64": { url: `https://example.test/${version}.rppack`, sha256: "0".repeat(64), size: 1 } },
    provides: { platforms: f.provides ?? [] },
    requires: { platforms: f.platforms ?? [], packs: [] },
    romRules: f.romRules ?? [],
  };
}
const pack = (id: string, name: string, ...versions: IndexVersion[]): IndexEntry => ({
  id, name, description: "d", license: "MIT", source: "https://example.test/src", versions,
});
const index: PackIndex = {
  schema: 1,
  sequence: 1,
  packs: [
    pack("cart", "Cart Pack", v("1.0.0", { platforms: ["fixture"], romRules: [cartRule] })),
    pack("console", "Console Pack", v("1.0.0", { provides: ["fixture"], romRules: [consoleRule] })),
  ],
};
const ctx: ResolveContext = { platform: "linux-x64", loadedPlatforms: new Set(), installed: [], refused: [] };

function rom(tail: string): Uint8Array {
  const b = new Uint8Array(32);
  for (let i = 0; i < 5; i++) b[i] = "RPFX\x1a".charCodeAt(i);
  for (let i = 0; i < tail.length; i++) b[8 + i] = tail.charCodeAt(i);
  return b;
}

function fakeDeps(files: Record<string, Uint8Array>, held: PackIndex | null = index) {
  const digests: string[] = [];
  const deps: HintDeps = {
    index: () => held ?? undefined,
    context: () => ctx,
    reader: (path) => ({ ...memoryReader(files[path]), close: async () => {} }),
    sizeOf: async (path) => files[path].length,
    digest: async (path) => {
      digests.push(path);
      return "AB".repeat(32); // upper case: the hint holds it lowercase
    },
  };
  return { deps, digests };
}

test("a ROM a held cart rule matches gets its members, name and lowercase hash", async () => {
  const { deps } = fakeDeps({ "a.rpfix": rom("CARTFIX ") });
  const got = await computeHints(["a.rpfix"], deps, new Map());
  const hint = got.get("a.rpfix")!;
  expect(hint.sha).toBe("ab".repeat(32));
  expect(hint.suggestions.map((s) => [s.id, s.name, s.version, s.members.map((m) => m.id)])).toEqual([
    ["cart", "Cart Pack", "1.0.0", ["console", "cart"]],
  ]);
});

test("a ROM with no cart match (a console match alone, none at all) is never hashed", async () => {
  const { deps, digests } = fakeDeps({ "tone.rpfix": rom("TONE    "), "x.rpfix": new Uint8Array(32) });
  const got = await computeHints(["tone.rpfix", "x.rpfix"], deps, new Map());
  expect(got.size).toBe(0);
  expect(digests).toEqual([]);
});

test("no held index gives no hints; an unreadable file is skipped, the rest still answered", async () => {
  const none = fakeDeps({ "a.rpfix": rom("CARTFIX ") }, null).deps;
  expect((await computeHints(["a.rpfix"], none, new Map())).size).toBe(0);
  const { deps } = fakeDeps({ "a.rpfix": rom("CARTFIX ") });
  const broken: HintDeps = {
    ...deps,
    reader: (path) =>
      path === "gone.rpfix"
        ? { read: async () => { throw new Error("no file"); }, close: async () => {} }
        : deps.reader(path),
  };
  const got = await computeHints(["gone.rpfix", "a.rpfix"], broken, new Map());
  expect([...got.keys()]).toEqual(["a.rpfix"]);
});

test("the hash is cached by path and size", async () => {
  const files: Record<string, Uint8Array> = { "a.rpfix": rom("CARTFIX ") };
  const { deps, digests } = fakeDeps(files);
  const cache: HashCache = new Map();
  await computeHints(["a.rpfix", "a.rpfix"], deps, cache);
  await computeHints(["a.rpfix"], deps, cache);
  expect(digests.length).toBe(1);
  files["a.rpfix"] = Uint8Array.from([...rom("CARTFIX "), 0]);
  await computeHints(["a.rpfix"], deps, cache);
  expect(digests.length).toBe(2);
});

test("hintPaths skips embedded ROMs, placeholders and systems with no ROM path", () => {
  expect(
    hintPaths([
      { romPath: "/a.gb", embedded: false },
      { romPath: "", embedded: false },
      { romPath: "/b.gb", embedded: true },
      { romPath: "/c.gb", embedded: false, placeholder: { needs: [] } },
    ]),
  ).toEqual(["/a.gb"]);
});

test("the store coalesces asks, publishes a changed answer once and holds it for hintFor", async () => {
  const { deps, digests } = fakeDeps({ "a.rpfix": rom("CARTFIX ") });
  resetPackHintsForTest(deps);
  try {
    const before = hintsRevision();
    syncHints(["a.rpfix"]);
    syncHints(["a.rpfix"]);
    syncHints(["a.rpfix"]);
    for (let i = 0; i < 200 && hintFor("a.rpfix") === undefined; i++) await Promise.resolve();
    expect(hintFor("a.rpfix")?.suggestions[0].id).toBe("cart");
    expect(hintsRevision()).toBe(before + 1);
    expect(digests.length).toBe(1);
    syncHints(["a.rpfix"]); // the same answer moves nothing
    for (let i = 0; i < 200; i++) await Promise.resolve();
    expect(hintsRevision()).toBe(before + 1);
  } finally {
    resetPackHintsForTest();
  }
});

test("every reader opened is closed, matched or not", async () => {
  const files = { "a.rpfix": rom("CARTFIX "), "tone.rpfix": rom("TONE    ") };
  const { deps } = fakeDeps(files);
  let open = 0;
  const counting: HintDeps = {
    ...deps,
    reader: (path) => {
      open++;
      const r = deps.reader(path);
      return { read: r.read, close: async () => void open-- };
    },
  };
  await computeHints(["a.rpfix", "tone.rpfix"], counting, new Map());
  expect(open).toBe(0);
});

test("the store publishes when a suggestion's members change under the same pack id and version", async () => {
  const files = { "a.rpfix": rom("CARTFIX ") };
  let held = index;
  const { deps } = fakeDeps(files);
  resetPackHintsForTest({ ...deps, index: () => held });
  try {
    syncHints(["a.rpfix"]);
    for (let i = 0; i < 200 && hintFor("a.rpfix") === undefined; i++) await Promise.resolve();
    const before = hintsRevision();
    expect(hintFor("a.rpfix")!.suggestions[0].members.map((m) => m.id)).toEqual(["console", "cart"]);
    // The console provider gains a newer version: the cart keeps its id and version, its set's members move.
    held = {
      ...index,
      packs: [
        index.packs[0],
        pack("console", "Console Pack", v("1.0.0", { provides: ["fixture"] }), v("2.0.0", { provides: ["fixture"] })),
      ],
    };
    syncHints(["a.rpfix"]);
    for (let i = 0; i < 200 && hintsRevision() === before; i++) await Promise.resolve();
    expect(hintsRevision()).toBe(before + 1);
    expect(hintFor("a.rpfix")!.suggestions[0].members.map((m) => m.version)).toEqual(["2.0.0", "1.0.0"]);
  } finally {
    resetPackHintsForTest();
  }
});

test("an answer for paths that are no longer wanted is not published; the hints follow the latest", async () => {
  const files = { "a.rpfix": rom("CARTFIX "), "b.rpfix": rom("CARTFIX2") };
  const { deps } = fakeDeps(files);
  resetPackHintsForTest(deps);
  try {
    const before = hintsRevision();
    syncHints(["a.rpfix"]);
    syncHints(["b.rpfix"]); // asked while the first compute is running
    for (let i = 0; i < 300 && hintFor("b.rpfix") === undefined; i++) await Promise.resolve();
    for (let i = 0; i < 100; i++) await Promise.resolve();
    expect(hintFor("a.rpfix")).toBe(undefined);
    expect(hintFor("b.rpfix")?.suggestions[0].id).toBe("cart");
    expect(hintsRevision()).toBe(before + 1);
  } finally {
    resetPackHintsForTest();
  }
});
