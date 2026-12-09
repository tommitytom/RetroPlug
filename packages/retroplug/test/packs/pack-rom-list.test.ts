// The ROMs the loaded packs carry (src/packs/roms/packRomList.ts) over a mock backend seeded with pack folders.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import type { PackRow } from "../../src/packs/packListing";
import { packRomGroups } from "../../src/packs/roms/packRomList";

const rom = (file: string, name: string, over: Record<string, unknown> = {}) => ({
  file, name, license: "MIT", licenseFile: "roms/LICENSE", ...over,
});
const row = (id: string, over: Partial<PackRow> = {}): PackRow => ({
  id, name: `Pack ${id}`, version: "1.0.0", origin: "installed", status: "loaded", dir: `/packs/${id}/1.0.0`, ...over,
});

function folder(be: MockBackend, id: string, roms: unknown, present: string[]): void {
  const dir = `/packs/${id}/1.0.0`;
  be.seed(`${dir}/pack.json`, JSON.stringify({ id, roms }));
  for (const f of present) be.seed(`${dir}/${f}`, "x");
}

test("a loaded pack's good entries, in order, with their paths", () => {
  const be = new MockBackend();
  const roms = [rom("roms/one.nes", "One"), rom("roms/two.nes", "Two")];
  folder(be, "a", roms, ["roms/one.nes", "roms/two.nes", "roms/LICENSE"]);
  const g = packRomGroups([row("a")], be);
  expect(g.length).toBe(1);
  expect(g[0].name).toBe("Pack a");
  expect(g[0].version).toBe("1.0.0");
  expect(g[0].roms.map((r) => [r.name, r.path])).toEqual([
    ["One", "/packs/a/1.0.0/roms/one.nes"],
    ["Two", "/packs/a/1.0.0/roms/two.nes"],
  ]);
});

test("a bad entry, a missing file and a missing licence file are dropped", () => {
  const be = new MockBackend();
  folder(
    be,
    "a",
    [
      rom("roms/ok.nes", "Ok"),
      rom("../x.nes", "Bad"),
      rom("roms/gone.nes", "Gone"),
      rom("roms/nolic.nes", "NoLic", { licenseFile: "NOPE" }),
    ],
    ["roms/ok.nes", "roms/gone-not", "roms/nolic.nes", "roms/LICENSE"],
  );
  expect(packRomGroups([row("a")], be)[0].roms.map((r) => r.name)).toEqual(["Ok"]);
});

test("a refused or not-loaded row is ignored, an unreadable pack.json skips the pack, no ROMs is no group", () => {
  const be = new MockBackend();
  folder(be, "a", [rom("roms/a.nes", "A")], ["roms/a.nes", "roms/LICENSE"]);
  folder(be, "b", [rom("roms/a.nes", "A")], ["roms/a.nes", "roms/LICENSE"]);
  be.seed("/packs/c/1.0.0/pack.json", "{not json");
  folder(be, "d", [], []);
  folder(be, "e", undefined, []);
  const rows = [
    row("a", { status: "refused" }),
    row("b", { status: "not loaded" }),
    row("c"),
    row("d"),
    row("e"),
    row("f", { dir: undefined }),
  ];
  expect(packRomGroups(rows, be)).toEqual([]);
});

test("the name falls back to the id", () => {
  const be = new MockBackend();
  folder(be, "a", [rom("roms/a.nes", "A")], ["roms/a.nes", "roms/LICENSE"]);
  expect(packRomGroups([row("a", { name: undefined })], be)[0].name).toBe("a");
});
