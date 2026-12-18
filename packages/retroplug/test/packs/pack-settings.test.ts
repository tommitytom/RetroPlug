// Settings > Packs as plain data (docs/downloadable-packs-m4b-design.md section 2): a row per pack with its status,
// details and actions, a row per saved development folder matched to what loaded or was refused from it, and the
// notice each answer raises.
import { test, expect } from "@retroplug/testing";
import { developmentNotice, folderKey, installNotice, packSettingsPage } from "../../src/packs/packSettings";
import type { PackListing } from "../../src/packs/packListing";

test("folderKey: separators, trailing slashes, . and .. are spelled one way", () => {
  expect(folderKey("/a/b/")).toBe("/a/b");
  expect(folderKey("/a//b/./c/../d")).toBe("/a/b/d");
  expect(folderKey("C:\\work\\pack\\1.0.0\\")).toBe("C:/work/pack/1.0.0");
  expect(folderKey("/")).toBe("/");
  expect(folderKey("/a/..")).toBe("/");
  expect(folderKey("/../a")).toBe("/a");
  expect(folderKey("C:\\..\\a")).toBe("C:/a");
  expect(folderKey("a/b/../../c")).toBe("c");
  expect(folderKey("\\\\srv\\share\\p")).toBe("//srv/share/p");
  expect(folderKey("//srv/share/p/")).toBe("//srv/share/p");
  expect(folderKey("//srv/share/p") === folderKey("/srv/share/p")).toBe(false);
});

const listing: PackListing = {
  rows: [
    { id: "consolefix", name: "Console Fixture", version: "0.1.0", origin: "installed", status: "loaded",
      dir: "/d/consolefix/0.1.0", license: "GPL-3.0-only", source: "https://example.org/consolefix" },
    { id: "blip", name: "BlipToaster", version: "0.1.0", origin: "installed", status: "loaded", pending: "0.2.0" },
    { id: "gone", version: "1.0.0", origin: "installed", status: "loaded", remove: true },
    { id: "dev", name: "Dev", version: "1.0.0", origin: "development", status: "loaded", dir: "/work/dev/1.0.0",
      installed: "0.9.0" },
    { id: "old", version: "0.9.0", origin: "installed", status: "refused", reason: "pack old is built for API level 2",
      needsUpdate: true },
    { id: "later", version: "2.0.0", origin: "installed", status: "not loaded" },
  ],
  folders: [{ dir: "/work/broken/1.0.0", id: "broken", reason: "pack broken has no library" }],
};

test("a pack row's label, status, warning, details and actions", () => {
  const page = packSettingsPage(listing, ["/work/dev/1.0.0"]);
  expect(page.packs.map((p) => [p.label, p.warn, p.canRemove, p.canKeep])).toEqual([
    ["Console Fixture 0.1.0 - loaded", false, true, false],
    ["BlipToaster 0.1.0 - update at next launch", true, true, false],
    ["gone 1.0.0 - removed at next launch", true, false, true],
    ["Dev 1.0.0 - loaded", false, true, false],
    ["old 0.9.0 - refused", true, true, false],
    ["later 2.0.0 - not loaded", true, true, false],
  ]);
  expect(page.packs[0].details).toEqual([
    "Status: loaded", "Version: 0.1.0", "Licence: GPL-3.0-only", "Source: https://example.org/consolefix",
    "From: installed",
  ]);
  expect(page.packs[1].details.includes("Next launch: 0.2.0")).toBe(true);
  expect(page.packs[2].details.includes("Next launch: removed")).toBe(true);
  expect(page.packs[3].details).toEqual([
    "Status: loaded", "Version: 1.0.0", "From: development folder /work/dev/1.0.0",
    "Installed: 0.9.0, behind this development folder",
  ]);
  expect(page.packs[4].details.includes("Reason: pack old is built for API level 2")).toBe(true);
});

test("a saved folder is matched to its loaded pack or its refusal by folder, else it is not loaded", () => {
  const page = packSettingsPage(listing, ["/work/dev/1.0.0/", "/work/broken/1.0.0", "/work/new/1.0.0"]);
  expect(page.development.map((d) => [d.label, d.id, d.status, d.warn])).toEqual([
    ["/work/dev/1.0.0/ - loaded", "dev", "loaded", false],
    ["/work/broken/1.0.0 - refused", "broken", "refused", true],
    ["/work/new/1.0.0 - not loaded", undefined, "not loaded", true],
  ]);
  expect(page.development[1].details).toEqual([
    "Folder: /work/broken/1.0.0", "Pack: broken", "Status: refused", "Reason: pack broken has no library",
  ]);
  expect(page.development[2].details).toEqual([
    "Folder: /work/new/1.0.0", "Pack: (unknown)", "Status: not loaded",
    "Reason: added since this launch, or not matched to a loaded folder",
  ]);
});

test("a long folder is shortened in its label and whole in its details", () => {
  const long = "/a/very/long/path/to/a/development/pack/folder/1.0.0";
  const page = packSettingsPage({ rows: [] }, [long]);
  expect(page.development[0].label.length).toBe(36 + " - not loaded".length);
  expect(page.development[0].details[0]).toBe(`Folder: ${long}`);
});

test("an unreadable state.json is the page's warning", () => {
  expect(packSettingsPage({ rows: [], state: "state.json: version 9 is newer" }, []).warning)
    .toBe("state.json: version 9 is newer");
});

test("the notices an install and a folder load raise", () => {
  expect(installNotice({ refused: "x.rppack has no pack.json at its root" }))
    .toEqual({ title: "Install Failed", body: "x.rppack has no pack.json at its root" });
  expect(installNotice({ id: "a", version: "1.0.0", dir: "/d", takesEffect: "now", load: { loaded: "a" } }))
    .toEqual({ title: "Pack Installed", body: "a 1.0.0 is installed and loaded." });
  expect(installNotice({ id: "a", version: "1.0.0", dir: "/d", takesEffect: "now", load: { refused: "it threw" } }))
    .toEqual({ title: "Pack Installed", body: "a 1.0.0 is installed, and did not load: it threw" });
  expect(installNotice({ id: "a", version: "1.0.1", dir: "/d", takesEffect: "restart", loadedVersion: "1.0.0" }))
    .toEqual({ title: "Pack Installed", body: "a 1.0.1 takes effect at the next launch (1.0.0 is loaded)." });
  expect(installNotice({ id: "a", version: "1.0.1", dir: "/d", takesEffect: "restart" }))
    .toEqual({ title: "Pack Installed", body: "a 1.0.1 takes effect at the next launch." });
  expect(developmentNotice("/w/a/1.0.0", { loaded: "a" }))
    .toEqual({ title: "Pack Loaded", body: "a is loaded from /w/a/1.0.0." });
  expect(developmentNotice("/w/a/1.0.0", { refused: "no pack.json" }))
    .toEqual({ title: "Pack Not Loaded", body: "/w/a/1.0.0 stays on the list, and did not load: no pack.json" });
});

test("a development row's installed copy waiting on the next launch does not change its own status", () => {
  const dev = { id: "dev", name: "Dev", version: "1.0.0", origin: "development", status: "loaded", dir: "/w/dev/1.0.0",
    installed: "0.9.0" } as const;
  const page = packSettingsPage({ rows: [{ ...dev, remove: true }, { ...dev, pending: "0.9.1" }] }, ["/w/dev/1.0.0"]);
  expect(page.packs.map((p) => [p.label, p.warn, p.canRemove, p.canKeep])).toEqual([
    ["Dev 1.0.0 - loaded", false, false, true],
    ["Dev 1.0.0 - loaded", false, true, false],
  ]);
  expect(page.packs[0].details).toEqual([
    "Status: loaded", "Version: 1.0.0", "From: development folder /w/dev/1.0.0",
    "Installed: 0.9.0, behind this development folder (removed at next launch)",
  ]);
  expect(page.packs[1].details).toEqual([
    "Status: loaded", "Version: 1.0.0", "From: development folder /w/dev/1.0.0",
    "Installed: 0.9.0, behind this development folder (0.9.1 at next launch)",
  ]);
});

test("a development pack whose folder is not on the saved list says so", () => {
  const page = packSettingsPage(listing, ["/work/other/1.0.0"]);
  const note =
    "Not on the Development Packs list: the next launch loads it only from --pack or RETROPLUG_PACK_PATH";
  const dev = page.packs.filter((r) => r.details.some((d) => d.startsWith("From: development folder")));
  expect(dev.length > 0).toBe(true);
  expect(dev.every((r) => r.details.includes(note))).toBe(true);
  const saved = packSettingsPage(listing, ["/work/dev/1.0.0/"]);
  const row = saved.packs.find((r) => r.details.includes("From: development folder /work/dev/1.0.0"));
  expect(row !== undefined && !row.details.includes(note)).toBe(true);
  const installed = page.packs.filter((r) => r.details.includes("From: installed"));
  expect(installed.some((r) => r.details.includes(note))).toBe(false);
});
