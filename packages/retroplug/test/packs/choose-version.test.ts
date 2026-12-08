import { test, expect } from "@retroplug/testing";
import { API_LEVEL } from "../../src/generated/apiLevel";
import { chooseVersion, installedVersions, updatesFor } from "../../src/packs/index/chooseVersion";
import type {
  IndexArchive,
  IndexEntry,
  IndexVersion,
  PackIndex,
} from "../../src/packs/index/indexFormat";

const arc = (tag: string): IndexArchive => ({
  url: `https://example.test/${tag}.rppack`,
  sha256: "0".repeat(64),
  size: 10,
});

function ver(
  version: string,
  apiLevel: number,
  platforms: string[] = ["linux-x64"],
): IndexVersion {
  const archives: Record<string, IndexArchive> = {};
  for (const p of platforms) archives[p] = arc(`${version}-${p}`);
  const provides = { platforms: [] };
  const requires = { platforms: [], packs: [] };
  return { version, apiLevel, archives, provides, requires, romRules: [] };
}

function entry(versions: IndexVersion[], id = "tsfix"): IndexEntry {
  return {
    id,
    name: id,
    description: "d",
    license: "MIT",
    source: "https://example.test/src",
    versions,
  };
}

const ok = (
  r: ReturnType<typeof chooseVersion>,
): { version: string; archive: IndexArchive } => {
  if ("refused" in r) throw new Error(`refused: ${r.refused}`);
  return r;
};

test("the newest version at the host's level wins, by number not by text", () => {
  const e = entry([
    ver("1.0.0", API_LEVEL),
    ver("1.10.0", API_LEVEL),
    ver("1.2.0", API_LEVEL),
  ]);
  const r = ok(chooseVersion(e, undefined, "linux-x64"));
  expect(r.version).toBe("1.10.0");
  expect(r.archive).toEqual(arc("1.10.0-linux-x64"));
});

test("choosing does not reorder the index's versions", () => {
  const e = entry([
    ver("1.0.0", API_LEVEL),
    ver("1.10.0", API_LEVEL),
    ver("1.2.0", API_LEVEL),
  ]);
  chooseVersion(e, undefined, "linux-x64");
  expect(e.versions.map((v) => v.version)).toEqual([
    "1.0.0",
    "1.10.0",
    "1.2.0",
  ]);
});

test("a newest version for a newer API level is skipped for the newest that fits", () => {
  const e = entry([
    ver("1.0.0", API_LEVEL),
    ver("1.2.0", API_LEVEL),
    ver("1.10.0", API_LEVEL + 1),
  ]);
  expect(ok(chooseVersion(e, undefined, "linux-x64")).version).toBe("1.2.0");
});

test("no version at the level names the newest and its level", () => {
  const e = entry([
    ver("1.0.0", API_LEVEL + 1),
    ver("1.10.0", API_LEVEL + 1),
    ver("1.2.0", API_LEVEL + 1),
  ]);
  expect(chooseVersion(e, undefined, "linux-x64")).toEqual({
    refused: `tsfix has no version for API level ${API_LEVEL} (the newest, 1.10.0, needs level ${API_LEVEL + 1})`,
  });
});

test("versions at the level but none for the platform", () => {
  const e = entry([ver("1.0.0", API_LEVEL), ver("1.2.0", API_LEVEL)]);
  expect(chooseVersion(e, undefined, "windows-x64")).toEqual({
    refused: "tsfix has no archive for windows-x64",
  });
});

test("a wanted version is answered, or refused for what is wrong with it", () => {
  const e = entry([
    ver("1.0.0", API_LEVEL),
    ver("1.2.0", API_LEVEL),
    ver("1.10.0", API_LEVEL + 1),
  ]);
  expect(ok(chooseVersion(e, "1.2.0", "linux-x64")).version).toBe("1.2.0");
  expect(chooseVersion(e, "9.9.9", "linux-x64")).toEqual({
    refused: "tsfix has no version 9.9.9",
  });
  expect(chooseVersion(e, "1.10.0", "linux-x64")).toEqual({
    refused: `tsfix 1.10.0 needs API level ${API_LEVEL + 1}, and this RetroPlug is ${API_LEVEL}`,
  });
  expect(chooseVersion(e, "1.2.0", "windows-x64")).toEqual({
    refused: "tsfix 1.2.0 has no archive for windows-x64",
  });
});

test("an empty platform is refused", () => {
  const e = entry([ver("1.0.0", API_LEVEL)]);
  expect(chooseVersion(e, undefined, "")).toEqual({
    refused: "this platform has no pack archives",
  });
});

test("a platform named like an inherited property finds no archive", () => {
  const e = entry([ver("1.0.0", API_LEVEL)]);
  expect(chooseVersion(e, undefined, "constructor")).toEqual({
    refused: "tsfix has no archive for constructor",
  });
  expect(chooseVersion(e, "1.0.0", "toString")).toEqual({
    refused: "tsfix 1.0.0 has no archive for toString",
  });
});

test("updatesFor maps each installed id to a newer fitting version", () => {
  const index: PackIndex = {
    schema: 1,
    sequence: 1,
    packs: [
      entry([
        ver("1.0.0", API_LEVEL),
        ver("1.10.0", API_LEVEL),
        ver("2.0.0", API_LEVEL + 1),
      ]),
    ],
  };
  expect([
    ...updatesFor(index, [{ id: "tsfix", version: "1.0.0" }], "linux-x64"),
  ]).toEqual([["tsfix", "1.10.0"]]);
  expect(
    updatesFor(index, [{ id: "tsfix", version: "1.10.0" }], "linux-x64").size,
  ).toBe(0);
  expect(
    updatesFor(index, [{ id: "other", version: "1.0.0" }], "linux-x64").size,
  ).toBe(0);
});

test("the installed packs and the version each counts at", () => {
  expect(installedVersions([
    { id: "a", version: "1.0.0", origin: "installed", status: "loaded" },
    { id: "gone", version: "1.0.0", origin: "installed", status: "loaded", remove: true },
    { id: "dev", version: "9.0.0", origin: "development", status: "loaded", installed: "1.2.0" },
    { id: "devonly", version: "9.0.0", origin: "development", status: "loaded" },
    { id: "newer", version: "1.0.0", origin: "installed", status: "loaded", pending: "1.1.0" },
    { id: "older", version: "1.0.0", origin: "installed", status: "loaded", pending: "0.9.0" },
  ])).toEqual([
    { id: "a", version: "1.0.0" },
    { id: "dev", version: "1.2.0" },
    { id: "newer", version: "1.1.0" },
    { id: "older", version: "1.0.0" },
  ]);
});
