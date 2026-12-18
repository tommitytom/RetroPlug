// `retroplug-cli pack` (docs/downloadable-packs-m4a-design.md section 4): its arguments, its install lines and its
// listing table. The commands' runs against a real data root are tools/run-cli-ts-tests.sh's section 10.
import { test, expect } from "@retroplug/testing";
import {
  enclosingRepo,
  fillPlaceholders,
  formatListing,
  formatSearch,
  installLines,
  installTarget,
  newPackTarget,
  parsePackArgs,
  romLines,
} from "../../cli/sessions/pack";

test("the verbs and their arguments", () => {
  expect(parsePackArgs(["install", "a.rppack"])).toEqual({ verb: "install", arg: "a.rppack" });
  expect(parsePackArgs(["list"])).toEqual({ verb: "list", json: false });
  expect(parsePackArgs(["list", "--json"])).toEqual({ verb: "list", json: true });
  expect(parsePackArgs(["remove", "consolefix"])).toEqual({ verb: "remove", id: "consolefix" });
  expect(() => parsePackArgs([])).toThrow(
    "pack: expected install <file.rppack|id[@version]>, for-rom <file>, search [text], update [id], list [--json], " +
      "roms [id], remove <id> or new <id> [dir]",
  );
  expect(parsePackArgs(["roms"])).toEqual({ verb: "roms" });
  expect(parsePackArgs(["roms", "a"])).toEqual({ verb: "roms", id: "a" });
  expect(() => parsePackArgs(["roms", "a", "b"])).toThrow("pack roms: expected at most one pack id");
  expect(parsePackArgs(["for-rom", "a.nes"])).toEqual({ verb: "for-rom", file: "a.nes" });
  expect(() => parsePackArgs(["for-rom"])).toThrow("pack for-rom: expected one ROM file");
  expect(() => parsePackArgs(["for-rom", "a", "b"])).toThrow("pack for-rom: expected one ROM file");
  expect(parsePackArgs(["install", "x", "--yes"])).toEqual({ verb: "install", arg: "x", yes: true });
  expect(parsePackArgs(["install", "--yes", "x"])).toEqual({ verb: "install", arg: "x", yes: true });
  expect(parsePackArgs(["install", "-y", "x"])).toEqual({ verb: "install", arg: "x", yes: true });
  expect(() => parsePackArgs(["install", "x", "--no"])).toThrow("pack install: unknown option --no");
  const installUsage = "pack install: expected a .rppack file or a pack id (<id> or <id>@<version>)";
  expect(parsePackArgs(["install", "tsfix"])).toEqual({ verb: "install", arg: "tsfix" });
  expect(() => parsePackArgs(["install"])).toThrow(installUsage);
  expect(() => parsePackArgs(["install", "a", "b"])).toThrow(installUsage);
  expect(parsePackArgs(["search"])).toEqual({ verb: "search", text: "" });
  expect(parsePackArgs(["search", "nes", "gb"])).toEqual({ verb: "search", text: "nes gb" });
  expect(parsePackArgs(["update"])).toEqual({ verb: "update" });
  expect(parsePackArgs(["update", "tsfix"])).toEqual({ verb: "update", id: "tsfix" });
  expect(() => parsePackArgs(["update", "a", "b"])).toThrow("pack update: expected at most one pack id");
  expect(() => parsePackArgs(["remove"])).toThrow("pack remove: expected one pack id");
  expect(() => parsePackArgs(["list", "--yaml"])).toThrow("pack list: unknown option --yaml");
  expect(() => parsePackArgs(["frob"])).toThrow("pack: unknown verb frob");
});

test("pack new: the id, the folder and the placeholders", () => {
  expect(parsePackArgs(["new", "my-pack"])).toEqual({ verb: "new", id: "my-pack" });
  expect(parsePackArgs(["new", "ab", "out/here"])).toEqual({ verb: "new", id: "ab", dir: "out/here" });
  expect(() => parsePackArgs(["new"])).toThrow("pack new: expected <id> [dir]");
  expect(() => parsePackArgs(["new", "a", "b", "c"])).toThrow("pack new: expected <id> [dir]");
  for (const bad of ["a", "My-pack", "1abc", "-ab", "a_b", "a b", "a".repeat(32), ""]) {
    expect(() => parsePackArgs(["new", bad]), bad).toThrow("pack new: the id");
  }
  expect(parsePackArgs(["new", "a".repeat(31)]).verb).toBe("new");
  expect(fillPlaceholders("rp___ID_C___package __ID__ __ID_C__", "my-pack")).toBe("rp_my_pack_package my-pack my_pack");
});

/** A fake filesystem for the layout: `has` is the set of paths that exist. */
const fakeFs = (...has: string[]) => async (path: string): Promise<boolean> => has.includes(path);

test("enclosingRepo: the nearest .git at or above, a file counting, the home never a root", async () => {
  expect(await enclosingRepo("/w/repo", "/home/u", fakeFs("/w/repo/.git"))).toBe("/w/repo");
  expect(await enclosingRepo("/w/repo/a/b", "/home/u", fakeFs("/w/repo/.git", "/w/.git"))).toBe("/w/repo");
  expect(await enclosingRepo("/w/wt/sub", "/home/u", fakeFs("/w/wt/.git"))).toBe("/w/wt"); // a worktree's .git file
  expect(await enclosingRepo("/w/plain/a", "/home/u", fakeFs())).toBe(undefined);
  expect(await enclosingRepo("/home/u/proj", "/home/u", fakeFs("/home/u/.git"))).toBe(undefined);
  expect(await enclosingRepo("/home/u", "/home/u/", fakeFs("/home/u/.git"))).toBe(undefined);
  expect(await enclosingRepo("/", "/home/u", fakeFs("/.git"))).toBe("/");
  expect(await enclosingRepo("C:\\w\\r\\x", "C:\\Users\\u", fakeFs("C:/w/r/.git"))).toBe("C:/w/r");
});

test("newPackTarget: where pack new writes, and in which layout", async () => {
  const repo = fakeFs("/w/repo/.git");
  const target = (dir: string | undefined, cwd: string, home: string, fs = repo) =>
    newPackTarget("my-pack", dir, cwd, home, fs);
  expect(await target(undefined, "/w/repo/sub", "/home/u")).toEqual({
    dir: "/w/repo/retroplug",
    inRepo: true,
    repoRoot: false,
  });
  expect(await target(undefined, "/w/other", "/home/u")).toEqual({
    dir: "/w/other/my-pack",
    inRepo: false,
    repoRoot: false,
  });
  expect(await target(undefined, "/home/u/proj", "/home/u", fakeFs("/home/u/.git"))).toEqual({
    dir: "/home/u/proj/my-pack",
    inRepo: false,
    repoRoot: false,
  });
  expect(await target("../x/out", "/w/repo/sub", "/home/u")).toEqual({
    dir: "/w/repo/x/out",
    inRepo: true,
    repoRoot: false,
  });
  expect(await target(".", "/w/repo", "/home/u")).toEqual({ dir: "/w/repo", inRepo: false, repoRoot: true });
  expect(await target("/elsewhere/out", "/w/repo", "/home/u")).toEqual({
    dir: "/elsewhere/out",
    inRepo: false,
    repoRoot: false,
  });
});

test("an install's lines: loaded now, or waiting for the next launch", () => {
  expect(installLines({ id: "a", version: "1.0.0", dir: "/p", takesEffect: "now", load: { loaded: "a" } }))
    .toEqual(["a 1.0.0 installed", "loaded"]);
  expect(installLines({ id: "a", version: "1.0.1", dir: "/p", takesEffect: "restart", loadedVersion: "1.0.0" }))
    .toEqual(["a 1.0.1 installed", "takes effect at the next launch (1.0.0 is loaded)"]);
  expect(installLines({ id: "a", version: "1.0.1", dir: "/p", takesEffect: "restart" }))
    .toEqual(["a 1.0.1 installed", "takes effect at the next launch"]);
});

test("the listing table", () => {
  expect(formatListing({ rows: [] })).toBe("no packs");
  expect(formatListing({
    rows: [
      { id: "consolefix", name: "Console Fixture", version: "0.1.0", origin: "installed", status: "loaded",
        pending: "0.2.0" },
      { id: "dev", version: "1.0.0", origin: "development", status: "refused", reason: "pack dev has no library" },
      { id: "gone", version: "2.0.0", origin: "installed", status: "loaded", remove: true },
      { id: "over", version: "1.0.0", origin: "development", status: "loaded", installed: "2.0.0" },
      { id: "both", version: "1.0.0", origin: "development", status: "loaded", overridesInstalled: true,
        installed: "2.0.0" },
    ],
    state: "state.json: newer",
  })).toBe([
    "id          version  origin       status",
    "consolefix  0.1.0    installed    loaded   0.2.0 at the next launch",
    "dev         1.0.0    development  refused  pack dev has no library",
    "gone        2.0.0    installed    loaded   removed at the next launch",
    "over        1.0.0    development  loaded   installed 2.0.0 waits behind it",
    "both        1.0.0    development  loaded   overrides the installed one",
    "warning: state.json: newer",
  ].join("\n"));
});

test("install: a file, or an id with an optional version", () => {
  const usage = "pack install: expected a .rppack file or a pack id (<id> or <id>@<version>)";
  for (const f of ["./x.rppack", "x.rppack", "dir/x", "dir\\x"]) {
    expect(installTarget(f, false), f).toEqual({ file: f });
  }
  expect(installTarget("tsfix", true)).toEqual({ file: "tsfix" });
  expect(installTarget("tsfix", false)).toEqual({ id: "tsfix" });
  expect(installTarget("tsfix@1.0.1", false)).toEqual({ id: "tsfix", version: "1.0.1" });
  expect(installTarget("Bad!", false)).toEqual({ usage });
  expect(installTarget("tsfix@1.2", false)).toEqual({ usage });
});

test("the search table", () => {
  expect(formatSearch([])).toBe("no packs match");
  expect(formatSearch([
    { id: "tsfix", version: "1.0.0", license: "MIT", source: "https://github.com/a/b", note: "TS fixture" },
    { id: "longer-id", license: "GPL-3.0", source: "https://github.com/c/d", note: "needs a newer RetroPlug" },
  ])).toBe([
    "tsfix      1.0.0  MIT      https://github.com/a/b  TS fixture",
    "longer-id  -      GPL-3.0  https://github.com/c/d  needs a newer RetroPlug",
  ].join("\n"));
  expect(formatSearch([{ id: "a", version: "1.0.0", license: "MIT", source: "s", note: "x\u001b[31m\u0007y" }]))
    .toBe("a  1.0.0  MIT  s  x [31m y");
});

test("a listed update ends the note", () => {
  expect(formatListing({
    rows: [{ id: "tsfix", version: "1.0.0", origin: "installed", status: "loaded", pending: "1.0.1", update: "1.0.2" }],
  })).toBe([
    "id     version  origin     status",
    "tsfix  1.0.0    installed  loaded  1.0.1 at the next launch; update available: 1.0.2",
  ].join("\n"));
});

test("pack roms lines: none, one group, two groups, a named pack with none, padding, not loaded", () => {
  const g = (id: string, roms: [string, string][]) => ({
    id, name: `Pack ${id}`, version: "1.0.0", dir: `/p/${id}`,
    roms: roms.map(([name, license]) => ({
      file: "roms/x", name, license, licenseFile: "roms/LICENSE", path: `/p/${id}/roms/${name}`,
    })),
  });
  expect(romLines([])).toEqual(["no loaded pack carries a ROM"]);
  const a = g("a", [["Cart", "MIT"], ["Cart (battery)", "GPL-3.0"]]);
  expect(romLines([a])).toEqual([
    "a 1.0.0 (Pack a)",
    "  Cart            MIT      /p/a/roms/Cart",
    "  Cart (battery)  GPL-3.0  /p/a/roms/Cart (battery)",
  ]);
  const b = g("b", [["B", "MIT"]]);
  expect(romLines([a, b]).slice(3)).toEqual(["", "b 1.0.0 (Pack b)", "  B  MIT  /p/b/roms/B"]);
  expect(romLines([a, b], "b")).toEqual(["b 1.0.0 (Pack b)", "  B  MIT  /p/b/roms/B"]);
  expect(romLines([a], "other")).toEqual(["other carries no ROM"]);
  expect(() => romLines([a], "nope", false)).toThrow("pack roms: nope is not loaded");
});
