// The rows `pack list` prints and Settings > Packs draws (docs/downloadable-packs-m4a-design.md section 3): one per
// pack id, loaded ones first in load order, then installed ones this process did not load, then refused development
// folders.
import { test, expect } from "@retroplug/testing";
import { forgetNativeRefusals, nativeRefusalList, nativeRefusals, packStatusChanged } from "../../src/packs/refusals";
import { listingOf, packListing } from "../../src/packs/packListing";

const loaded = (id: string, origin: "installed" | "development", extra: Record<string, unknown> = {}) => ({
  id, name: id.toUpperCase(), version: "1.0.0", dir: `/p/${id}/1.0.0`, origin, overridesInstalled: false, ...extra,
});

test("a loaded pack is loaded, with its pending version or its removal", () => {
  const rows = listingOf(
    { installed: [{ id: "a", active: "1.0.0", pending: "1.1.0" }, { id: "b", active: "1.0.0", remove: true }],
      loaded: [loaded("a", "installed"), loaded("b", "installed")] },
    new Map(), {}, {},
  );
  expect(rows).toEqual([
    { id: "a", name: "A", version: "1.0.0", origin: "installed", status: "loaded", dir: "/p/a/1.0.0",
      pending: "1.1.0" },
    { id: "b", name: "B", version: "1.0.0", origin: "installed", status: "loaded", dir: "/p/b/1.0.0",
      remove: true },
  ]);
});

test("a pack TS or an Engine refused is refused with that reason; a development override says so", () => {
  const rows = listingOf(
    { installed: [{ id: "a", active: "1.0.0" }],
      loaded: [loaded("a", "development", { overridesInstalled: true }), loaded("c", "development")] },
    new Map(), { a: "its app half threw" }, { c: "its kinds half did not run" },
  );
  expect(rows).toEqual([
    { id: "a", name: "A", version: "1.0.0", origin: "development", status: "refused", reason: "its app half threw",
      dir: "/p/a/1.0.0", overridesInstalled: true, installed: "1.0.0" },
    { id: "c", name: "C", version: "1.0.0", origin: "development", status: "refused",
      reason: "its kinds half did not run", dir: "/p/c/1.0.0" },
  ]);
});

test("an installed pack this process did not load is refused natively or not loaded", () => {
  const rows = listingOf(
    { installed: [{ id: "old", active: "0.9.0" }, { id: "later", active: "2.0.0" }], loaded: [] },
    new Map([["old", { id: "old", reason: "pack old is built for API level 2", version: "0.9.0", needsUpdate: true }]]),
    {}, {},
  );
  expect(rows).toEqual([
    { id: "old", version: "0.9.0", origin: "installed", status: "refused", reason: "pack old is built for API level 2",
      needsUpdate: true },
    { id: "later", version: "2.0.0", origin: "installed", status: "not loaded" },
  ]);
});

test("a refused development folder is a row; a refusal that names no pack, or a loaded id's, is not", () => {
  const rows = listingOf(
    { installed: [], loaded: [loaded("a", "development")] },
    new Map([
      ["dev", { id: "dev", reason: "pack dev has no library", version: "1.0.0" }],
      ["state.json", { id: "state.json", reason: "state.json: newer" }],
      ["a", { id: "a", reason: "a second folder of a is refused" }],
    ]),
    {}, {},
  );
  expect(rows.map((r) => [r.id, r.status])).toEqual([["a", "loaded"], ["dev", "refused"]]);
  expect(rows[1]).toEqual({ id: "dev", version: "1.0.0", origin: "development", status: "refused",
    reason: "pack dev has no library" });
});

test("a host with no state hook lists nothing; an unreadable state.json is reported beside the rows", () => {
  expect(packListing()).toEqual({ rows: [] });
  const g = globalThis as Record<string, unknown>;
  g.__rp_packState = () => JSON.stringify({ installed: [], loaded: [], refused: "state.json: version 9 is newer" });
  expect(packListing()).toEqual({ rows: [], state: "state.json: version 9 is newer" });
  delete g.__rp_packState;
});

test("a refused folder named for its last path segment is a development row", () => {
  const rows = listingOf({ installed: [], loaded: [] },
    new Map([["MyPack", { id: "MyPack", reason: "MyPack: pack.json does not read" }]]), {}, {});
  expect(rows).toEqual([{ id: "MyPack", origin: "development", status: "refused",
    reason: "MyPack: pack.json does not read" }]);
});

test("a pack id that is an Object.prototype member is not read as a refusal", () => {
  const rows = listingOf({ installed: [], loaded: [loaded("constructor", "installed")] }, new Map(), {}, {});
  expect(rows.map((r) => [r.id, r.status])).toEqual([["constructor", "loaded"]]);
});

test("the listing carries a native refusal of an installed pack", () => {
  const g = globalThis as Record<string, unknown>;
  g.__rp_packState = () => JSON.stringify({ installed: [{ id: "pl-a", active: "1.0.0" }], loaded: [] });
  g.__rp_packRefusals = () => JSON.stringify([{ id: "pl-a", reason: "pack pl-a has no library", version: "1.0.0" }]);
  forgetNativeRefusals();
  expect(packListing()).toEqual({ rows: [{ id: "pl-a", version: "1.0.0", origin: "installed", status: "refused",
    reason: "pack pl-a has no library" }] });
  delete g.__rp_packState;
  delete g.__rp_packRefusals;
  forgetNativeRefusals();
});

test("a loaded row carries its folder, its licence and source, and an installed version behind it", () => {
  const rows = listingOf(
    { installed: [{ id: "a", active: "2.0.0" }],
      loaded: [loaded("a", "development", { license: "MIT", source: "https://example.org/a" }),
        loaded("b", "installed", { license: "", source: "" })] },
    new Map(), {}, {},
  );
  expect(rows).toEqual([
    { id: "a", name: "A", version: "1.0.0", origin: "development", status: "loaded", dir: "/p/a/1.0.0",
      license: "MIT", source: "https://example.org/a", installed: "2.0.0" },
    { id: "b", name: "B", version: "1.0.0", origin: "installed", status: "loaded", dir: "/p/b/1.0.0" },
  ]);
});

test("a refused development folder's row carries its folder, and the listing every refused folder", () => {
  const g = globalThis as Record<string, unknown>;
  g.__rp_packState = () => JSON.stringify({ installed: [], loaded: [] });
  g.__rp_packRefusals = () => JSON.stringify([
    { id: "dev", reason: "pack dev has no library", dir: "/work/dev/1.0.0", version: "1.0.0" },
    { id: "dev", reason: "a second folder of dev is refused", dir: "/work/dev2/1.0.0", version: "1.0.0" },
    { id: "state.json", reason: "state.json: newer" },
  ]);
  forgetNativeRefusals();
  const listing = packListing();
  expect(listing.rows).toEqual([{ id: "dev", version: "1.0.0", origin: "development", status: "refused",
    reason: "a second folder of dev is refused", dir: "/work/dev2/1.0.0" }]);
  expect(listing.folders).toEqual([
    { dir: "/work/dev/1.0.0", id: "dev", reason: "pack dev has no library" },
    { dir: "/work/dev2/1.0.0", id: "dev", reason: "a second folder of dev is refused" },
  ]);
  delete g.__rp_packState;
  delete g.__rp_packRefusals;
  forgetNativeRefusals();
});

test("a refusal list that is not a list reads as none, and the listing does not throw", () => {
  const g = globalThis as Record<string, unknown>;
  g.__rp_packState = () => JSON.stringify({ installed: [], loaded: [] });
  g.__rp_packRefusals = () => "{}";
  forgetNativeRefusals();
  expect(nativeRefusals().size).toBe(0);
  expect(nativeRefusalList()).toEqual([]);
  expect(packListing()).toEqual({ rows: [] });
  delete g.__rp_packState;
  delete g.__rp_packRefusals;
  forgetNativeRefusals();
});

test("a status change reads the refused folders again", () => {
  const g = globalThis as Record<string, unknown>;
  g.__rp_packState = () => JSON.stringify({ installed: [], loaded: [] });
  g.__rp_packRefusals = () => JSON.stringify([{ id: "d", reason: "first", dir: "/w/d/1.0.0" }]);
  forgetNativeRefusals();
  expect(packListing().folders).toEqual([{ dir: "/w/d/1.0.0", id: "d", reason: "first" }]);
  g.__rp_packRefusals = () => JSON.stringify([{ id: "d", reason: "second", dir: "/w/d/1.0.0" }]);
  packStatusChanged();
  expect(packListing().folders).toEqual([{ dir: "/w/d/1.0.0", id: "d", reason: "second" }]);
  delete g.__rp_packState;
  delete g.__rp_packRefusals;
  forgetNativeRefusals();
});
