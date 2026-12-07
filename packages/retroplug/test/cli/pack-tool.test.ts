// `retroplug-cli pack` (docs/downloadable-packs-m4a-design.md section 4): its arguments, its install lines and its
// listing table. The commands' runs against a real data root are tools/run-cli-ts-tests.sh's section 10.
import { test, expect } from "@retroplug/testing";
import { fillPlaceholders, formatListing, installLines, parsePackArgs } from "../../cli/sessions/pack";

test("the verbs and their arguments", () => {
  expect(parsePackArgs(["install", "a.rppack"])).toEqual({ verb: "install", file: "a.rppack" });
  expect(parsePackArgs(["list"])).toEqual({ verb: "list", json: false });
  expect(parsePackArgs(["list", "--json"])).toEqual({ verb: "list", json: true });
  expect(parsePackArgs(["remove", "mesen"])).toEqual({ verb: "remove", id: "mesen" });
  expect(() => parsePackArgs([])).toThrow(
    "pack: expected install <file.rppack>, list [--json], remove <id> or new <id> [dir]",
  );
  expect(() => parsePackArgs(["install"])).toThrow("pack install: expected one .rppack file");
  expect(() => parsePackArgs(["remove"])).toThrow("pack remove: expected one pack id");
  expect(() => parsePackArgs(["list", "--yaml"])).toThrow("pack list: unknown option --yaml");
  expect(() => parsePackArgs(["frob"])).toThrow("pack: unknown verb frob");
});

test("pack new: the id, the folder and the placeholders", () => {
  expect(parsePackArgs(["new", "my-pack"])).toEqual({ verb: "new", id: "my-pack", dir: "./my-pack" });
  expect(parsePackArgs(["new", "ab", "out/here"])).toEqual({ verb: "new", id: "ab", dir: "out/here" });
  expect(() => parsePackArgs(["new"])).toThrow("pack new: expected <id> [dir]");
  expect(() => parsePackArgs(["new", "a", "b", "c"])).toThrow("pack new: expected <id> [dir]");
  for (const bad of ["a", "My-pack", "1abc", "-ab", "a_b", "a b", "a".repeat(32), ""]) {
    expect(() => parsePackArgs(["new", bad]), bad).toThrow("pack new: the id");
  }
  expect(parsePackArgs(["new", "a".repeat(31)]).verb).toBe("new");
  expect(fillPlaceholders("rp___ID_C___package __ID__ __ID_C__", "my-pack")).toBe("rp_my_pack_package my-pack my_pack");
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
      { id: "mesen", name: "Mesen", version: "0.1.0", origin: "installed", status: "loaded", pending: "0.2.0" },
      { id: "dev", version: "1.0.0", origin: "development", status: "refused", reason: "pack dev has no library" },
      { id: "gone", version: "2.0.0", origin: "installed", status: "loaded", remove: true },
      { id: "over", version: "1.0.0", origin: "development", status: "loaded", installed: "2.0.0" },
      { id: "both", version: "1.0.0", origin: "development", status: "loaded", overridesInstalled: true,
        installed: "2.0.0" },
    ],
    state: "state.json: newer",
  })).toBe([
    "id     version  origin       status",
    "mesen  0.1.0    installed    loaded   0.2.0 at the next launch",
    "dev    1.0.0    development  refused  pack dev has no library",
    "gone   2.0.0    installed    loaded   removed at the next launch",
    "over   1.0.0    development  loaded   installed 2.0.0 waits behind it",
    "both   1.0.0    development  loaded   overrides the installed one",
    "warning: state.json: newer",
  ].join("\n"));
});
