// SystemsStore duplicate / remove / reload + save-load state/sram + the sav→ROM pairing helper.
// Duplicate clones live state with a fresh suffix; remove splices + refocuses; reload + loadState/
// loadSram swap in place preserving identity with a new id; saveState/saveSram dump the registry read
// to disk; resolveSiblingRom pairs a picked .sav.
import { test, expect } from "@retroplug/testing";
import { MockBackend, stateBytesFor, sramBytesFor } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { buildAppRegistry } from "../../src/appHost";
import "../_trackfix";
import { gbRom, gbRomBattery, toneRom, lsdjRom, garbage } from "./fixtures";
import { resolveSavPath } from "../../src/savPaths";
import { flushDirtySram, swapBackupPath } from "../../src/sramAutoSave";

function newStore() {
  const be = new MockBackend("/cfg");
  const store = new SystemsStore(be);
  return { be, store };
}

// A store with the real role registry, so constructed systems carry their `sameboy` role (and its
// linkGroupId), needed for the link-group tests below (the bare store above builds roleless systems).
function newStoreWithRoles() {
  const be = new MockBackend("/cfg");
  const store = new SystemsStore(be, () => {}, buildAppRegistry());
  return { be, store };
}

test("duplicate: appends a clone with a fresh suffix + concrete auto-save path", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  const a = store.addSystem("/roms/a.gb"); // suffix 0, focused
  const dup = store.duplicateSystem(a as number);
  expect(dup).toBeTruthy();
  const v = store.view();
  expect(v.length).toBe(2);
  expect(v[1].platform).toBe("gb");
  expect(v[1].romPath).toBe("/roms/a.gb"); // clone carries the source ROM
  expect(v[1].savSuffix).toBe(2); // 0 owned -> 2
  expect(store.focused()).toBe(a); // duplicate doesn't steal focus
  // Duplicate is TS orchestration: readState(src) -> a state seed for the clone, whose ROM is read from its source
  // again. The clone owns its own auto-save target, resolved from its suffix.
  const call = be.lastBoot()!;
  expect(call.romPath).toBe("/roms/a.gb");
  const clone = store.view()[1];
  expect(resolveSavPath(clone.romPath, clone.savSuffix, clone.savPath)).toBe("/roms/a-2.sav");
  expect(call.state!.bytes).toEqual(stateBytesFor(a as number));
});

test("addSystem adopts an existing <rom>.srm battery when there is no <rom>.sav", () => {
  const { be, store } = newStore();
  be.seed("/roms/tune.gb", gbRom());
  be.seed("/roms/tune.srm", "battery"); // only a .srm sibling on disk, no .sav
  store.addSystem("/roms/tune.gb");
  expect(be.lastBoot()!.savPath).toBe("/roms/tune.srm"); // the battery seed, read from there
  expect(store.view()[0].savPath).toBe("/roms/tune.srm"); // recorded as an override (persisted in the project)
});

test("addSystem prefers <rom>.sav over <rom>.srm, and derives .sav when neither exists", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  be.seed("/roms/a.sav", "battery");
  be.seed("/roms/a.srm", "battery"); // both present → the .sav wins
  store.addSystem("/roms/a.gb");
  expect(be.lastBoot()!.savPath).toBe("/roms/a.sav");
  expect(store.view()[0].savPath).toBe(""); // derived, no override

  be.seed("/roms/b.gb", gbRom()); // neither .sav nor .srm
  store.addSystem("/roms/b.gb");
  expect(be.lastBoot()!.sram).toBe(undefined); // no file is no seed: a fresh cartridge
  expect(store.view()[1].savPath).toBe(""); // and the auto-save target is the derived sibling
});

test("duplicate: an absent id is a no-op", () => {
  const { store } = newStore();
  expect(store.duplicateSystem(999)).toBe(null);
  expect(store.view().length).toBe(0);
});

test("remove: splices out + refocuses the front when the focused system went away", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  be.seed("/roms/b.gb", gbRom());
  const a = store.addSystem("/roms/a.gb"); // focused
  const b = store.addSystem("/roms/b.gb");
  expect(store.removeSystem(a as number)).toBeTruthy();
  expect(store.view().map((s) => s.id)).toEqual([b]);
  expect(store.focused()).toBe(b); // focus fell to the new front
});

test("remove: an absent id is false; removing the last clears focus", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  const a = store.addSystem("/roms/a.gb");
  expect(store.removeSystem(4242)).toBeFalsy();
  expect(store.removeSystem(a as number)).toBeTruthy();
  expect(store.view().length).toBe(0);
  expect(store.focused()).toBe(0);
});

test("reload: swaps in place preserving identity, with a new id + focus", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  const a = store.addSystem("/roms/a.gb");
  const newId = store.reloadSystem(a as number);
  expect(newId).toBeTruthy();
  expect(newId === a).toBeFalsy();
  const v = store.view();
  expect(v.length).toBe(1); // swapped, not appended
  expect(v[0].id).toBe(newId);
  expect(v[0].romPath).toBe("/roms/a.gb"); // identity preserved
  expect(v[0].savSuffix).toBe(0);
  expect(store.focused()).toBe(newId); // focus followed the swap
  expect(store.reloadSystem(9999)).toBe(null); // absent -> no-op
});

test("swapRom: changes the ROM in place carrying the live battery, reclassifying the new ROM", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  be.seed("/roms/b.rpfix", toneRom()); // a different platform, to prove the new ROM is classified afresh
  const a = store.addSystem("/roms/a.gb") as number;
  const newId = store.swapRom(a, "/roms/b.rpfix");
  expect(newId).toBeTruthy();
  expect(newId === a).toBeFalsy();
  const v = store.view();
  expect(v.length).toBe(1); // swapped, not appended
  expect(v[0].id).toBe(newId);
  expect(v[0].romPath).toBe("/roms/b.rpfix"); // the new ROM
  expect(v[0].platform).toBe("fixture"); // reclassified: platform/core follow the new cart
  expect(v[0].savSuffix).toBe(0);
  expect(store.focused()).toBe(newId); // focus followed the swap
  const call = be.lastBoot()!;
  expect(store.view().map((s) => s.id)).toEqual([call.id]); // built in the replaced system's slot
  expect(call.romPath).toBe("/roms/b.rpfix");
  expect(new Uint8Array(call.sram!.bytes)).toEqual(sramBytesFor(a)); // the OLD system's live battery carried forward
  expect(call.state).toBe(undefined); // cold boot with the carried SRAM, no savestate
  expect(store.swapRom(9999, "/roms/b.rpfix")).toBe(null); // absent id -> no-op
  expect(store.swapRom(newId as number, "/roms/none.gb")).toBe(null); // unclassifiable ROM -> no-op, untouched
  expect(store.view()[0].romPath).toBe("/roms/b.rpfix"); // the failed swap left the instance in place
});

test("swapRom: the new ROM's own save is backed up before the carried battery can be written over it", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRomBattery());
  be.seed("/roms/b.gb", gbRomBattery());
  const own = new Uint8Array(sramBytesFor(1).length).fill(0x5a);
  be.seed("/roms/b.sav", own);
  const a = store.addSystem("/roms/a.gb") as number;
  expect(store.swapRom(a, "/roms/b.gb")).toBeTruthy();
  expect(be.readFile("/roms/b.sav")).toEqual(own); // the swap itself writes no save
  flushDirtySram(be, store.systems());
  expect(be.readFile("/roms/b.sav")![0] === 0x5a).toBeFalsy(); // the next save wrote the carried battery over it
  expect(be.readFile(swapBackupPath("/roms/b.sav"))).toEqual(own);
});

test("swapRom: no backup where no save would be lost", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRomBattery());
  be.seed("/roms/none.gb", gbRomBattery());
  be.seed("/roms/nobattery.gb", gbRom());
  be.seed("/roms/nobattery.sav", new Uint8Array([1, 2, 3]));
  let id = store.addSystem("/roms/a.gb") as number;
  id = store.swapRom(id, "/roms/none.gb") as number; // no save beside it
  expect(be.readFile(swapBackupPath("/roms/none.sav"))).toBe(null);
  id = store.swapRom(id, "/roms/none.gb") as number; // the same ROM: its save was just flushed from this battery
  expect(be.readFile(swapBackupPath("/roms/none.sav"))).toBe(null);
  expect(store.swapRom(id, "/roms/nobattery.gb")).toBeTruthy(); // never writes a save
  expect(be.readFile(swapBackupPath("/roms/nobattery.sav"))).toBe(null);
});

test("swapRom: a backup that cannot be written does not stop the swap", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRomBattery());
  be.seed("/roms/b.gb", gbRomBattery());
  be.seed("/roms/b.sav", new Uint8Array([1, 2, 3]));
  const a = store.addSystem("/roms/a.gb") as number;
  const write = be.writeFile.bind(be);
  be.writeFile = (path, bytes) => {
    if (path === swapBackupPath("/roms/b.sav")) throw new Error("read-only");
    return write(path, bytes);
  };
  expect(store.swapRom(a, "/roms/b.gb")).toBeTruthy();
});

test("swapRom: swapping a background (non-focused) instance leaves focus put", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  be.seed("/roms/b.gb", gbRom());
  be.seed("/roms/c.rpfix", toneRom());
  const a = store.addSystem("/roms/a.gb") as number;
  const b = store.addSystem("/roms/b.gb") as number;
  expect(store.setFocus(b)).toBeTruthy();
  const newA = store.swapRom(a, "/roms/c.rpfix");
  expect(newA).toBeTruthy();
  expect(store.focused()).toBe(b); // focus stayed on the untouched instance (the guard's false branch)
  const v = store.view();
  expect(v.find((s) => s.id === b)!.romPath).toBe("/roms/b.gb"); // b untouched
  expect(v.find((s) => s.id === newA)!.romPath).toBe("/roms/c.rpfix"); // a was the one swapped
});

test("swapRom: an LSDj→LSDj swap carries the song forward — the seed-hook stands down for the live SRAM", () => {
  const { be, store } = newStoreWithRoles(); // registry attaches the lsdj-sync role + its onConstruct seed hook
  be.seed("/roms/v1.gb", lsdjRom());
  be.seed("/roms/v2.gb", lsdjRom("LSDJV2")); // a fresh LSDj cart, no on-disk .sav
  const a = store.addSystem("/roms/v1.gb") as number;
  // The fresh v1 add seeds its own empty sav (the hook's sramBytes); the swap must not add a second, empty one.
  expect(be.lastBoot()!.sramBytes != null).toBeTruthy();
  const newId = store.swapRom(a, "/roms/v2.gb");
  expect(newId).toBeTruthy();
  const call = be.lastBoot()!;
  expect(call.romPath).toBe("/roms/v2.gb");
  // The carried live battery must survive: lsdjSeedSav sees the live SRAM and stands down, so it does NOT overwrite it
  // with an empty seed. This is the whole point of the feature.
  expect(new Uint8Array(call.sram!.bytes)).toEqual(sramBytesFor(a));
  // The seed the boot was handed is the carried battery itself (the store passes it as the cold-boot SRAM), not a fresh
  // empty image the hook made: that is what "the hook stood down" looks like from the boot.
  expect(call.sramBytes).toEqual(sramBytesFor(a));
  expect(store.view()[0].roles.some((r) => r.kind === "lsdj-sync")).toBeTruthy(); // new cart re-sniffed as LSDj
});

test("saveState: dumps the system's published savestate to the picked path", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  const a = store.addSystem("/roms/a.gb") as number;
  expect(store.saveState(a, "/out/a.ss0")).toBeTruthy();
  expect(be.readFile("/out/a.ss0")).toEqual(stateBytesFor(a)); // the registry read reached disk
  expect(store.saveState(9999, "/out/x.ss0")).toBeFalsy(); // absent -> false, nothing written
});

test("saveSram: dumps the system's battery SRAM to the picked path", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  const a = store.addSystem("/roms/a.gb") as number;
  expect(store.saveSram(a, "/out/a.sav")).toBeTruthy();
  expect(be.readFile("/out/a.sav")).toEqual(sramBytesFor(a));
});

test("loadState: reconstructs the system in place, booted from the file's bytes", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  be.seed("/states/x.ss0", stateBytesFor(999)); // arbitrary savestate bytes
  const a = store.addSystem("/roms/a.gb") as number;
  const newId = store.loadState(a, "/states/x.ss0");
  expect(newId).toBeTruthy();
  expect(newId === a).toBeFalsy();
  const v = store.view();
  expect(v.length).toBe(1); // swapped, not appended
  expect(v[0].id).toBe(newId);
  expect(store.focused()).toBe(newId); // focus followed the swap
  const call = be.lastBoot()!;
  expect(store.view().map((s) => s.id)).toEqual([call.id]); // built in the replaced system's slot
  expect(new Uint8Array(call.state!.bytes)).toEqual(stateBytesFor(999)); // the file's bytes seeded the core
  expect(store.loadState(9999, "/states/x.ss0")).toBe(null); // absent id -> no-op
  expect(store.loadState(newId as number, "/nope.ss0")).toBe(null); // unreadable file -> no-op
});

test("loadSram: cold-boots the ROM in place with the file's SRAM and repoints the auto-save target to it", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  be.seed("/saves/x.sav", sramBytesFor(999));
  const a = store.addSystem("/roms/a.gb") as number;
  const newId = store.loadSram(a, "/saves/x.sav");
  expect(newId).toBeTruthy();
  expect(newId === a).toBeFalsy();
  const call = be.lastBoot()!;
  expect(store.view().map((s) => s.id)).toEqual([call.id]); // built in the replaced system's slot
  expect(call.sram!.bytes).toEqual(sramBytesFor(999));
  expect(store.view()[0].savPath).toBe("/saves/x.sav"); // the auto-save target repointed (persisted in the project)
});

test("loadSram: loading the ROM's own natural sibling keeps the suffix target (override collapses to \"\")", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  be.seed("/roms/a.sav", sramBytesFor(777)); // the ROM's natural sibling
  const a = store.addSystem("/roms/a.gb") as number;
  const newId = store.loadSram(a, "/roms/a.sav");
  expect(newId).toBeTruthy();
  expect(store.view()[0].savPath).toBe(""); // no redundant override: the suffix mechanism owns <rom>.sav
});

test("reset: reboots in place carrying the live battery, with a new id + focus", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  const a = store.addSystem("/roms/a.gb") as number;
  const newId = store.reset(a);
  expect(newId).toBeTruthy();
  expect(newId === a).toBeFalsy();
  const v = store.view();
  expect(v.length).toBe(1); // swapped, not appended
  expect(v[0].id).toBe(newId);
  expect(v[0].romPath).toBe("/roms/a.gb"); // identity preserved
  expect(store.focused()).toBe(newId); // focus followed the swap
  const call = be.lastBoot()!;
  expect(store.view().map((s) => s.id)).toEqual([call.id]); // built in the replaced system's slot
  expect(new Uint8Array(call.sram!.bytes)).toEqual(sramBytesFor(a)); // the live battery carried forward
  expect(call.state).toBe(undefined); // cold boot, no savestate
  expect(store.reset(9999)).toBe(null); // absent -> no-op
});

test("newSram: cold-boots in place with a blank (all-zero) battery", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  const a = store.addSystem("/roms/a.gb") as number;
  const newId = store.newSram(a);
  expect(newId).toBeTruthy();
  expect(newId === a).toBeFalsy();
  expect(store.view().length).toBe(1); // swapped, not appended
  expect(store.focused()).toBe(newId); // focus followed the swap
  const call = be.lastBoot()!;
  expect(store.view().map((s) => s.id)).toEqual([call.id]); // built in the replaced system's slot
  const seed = new Uint8Array(call.sram!.bytes);
  expect(seed.length).toBe(0x20000); // native truncates/zero-pads this to the cart's real battery size
  expect(seed.every((b) => b === 0)).toBeTruthy(); // blank battery
  expect(call.state).toBe(undefined); // cold boot, no savestate
  expect(store.newSram(9999)).toBe(null); // absent -> no-op
});

test("newSramAs: cold-boots blank, repoints the auto-save target to the picked file, and materialises it", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  const a = store.addSystem("/roms/a.gb") as number;
  expect(store.setGain(a, -6)).toBeTruthy(); // a per-system setting that must survive (the ROM is unchanged)
  const newId = store.newSramAs(a, "/saves/fresh.sav");
  expect(newId).toBeTruthy();
  expect(newId === a).toBeFalsy();
  const v = store.view();
  expect(v.length).toBe(1); // in place, not appended
  expect(v[0].id).toBe(newId);
  expect(v[0].savPath).toBe("/saves/fresh.sav"); // auto-save target repointed to the picked file
  expect(v[0].settings.gainDb).toBe(-6); // settings preserved across the rebuild
  expect(store.focused()).toBe(newId);
  const call = be.lastBoot()!;
  expect(store.view().map((s) => s.id)).toEqual([call.id]); // built in the replaced system's slot
  const seed = new Uint8Array(call.sram!.bytes);
  expect(seed.length).toBe(0x20000);
  expect(seed.every((b) => b === 0)).toBeTruthy(); // blank battery
  expect(be.fileExists("/saves/fresh.sav")).toBeTruthy(); // the fresh save was created at the pick
  expect(be.fileExists("/roms/a.sav")).toBeFalsy(); // the ROM's own <rom>.sav was left untouched
  expect(store.newSramAs(9999, "/saves/x.sav")).toBe(null); // absent -> no-op
});

test("newSramAs: the embedded synth (no on-disk save) is a no-op", () => {
  const { store } = newStore();
  const mgb = store.loadEmbedded("mgb") as number;
  expect(store.newSramAs(mgb, "/saves/x.sav")).toBe(null);
  expect(store.view()[0].id).toBe(mgb); // untouched
});

test("newSramAs: materialises to the instance's OWN auto-save target, never a sibling instance's .sav", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRom());
  be.seed("/roms/a.sav", "instance A's real save"); // A's on-disk save, which must survive
  const a = store.addSystem("/roms/a.gb") as number; // suffix 0 → auto-saves /roms/a.sav
  const b = store.duplicateSystem(a) as number; // suffix 2 → auto-saves /roms/a-2.sav
  expect(store.view().find((s) => s.id === b)!.savSuffix).toBe(2);
  // On the duplicate, "New SRAM…" picking the plain sibling /roms/a.sav (the naive default) MUST NOT clobber
  // A's save: resolveSavOverride collapses it to "", but the auto-save target is /roms/a-2.sav, so the fresh
  // battery must land there, keyed off the same resolve as native, not the raw pick.
  const newB = store.newSramAs(b, "/roms/a.sav");
  expect(newB).toBeTruthy();
  expect(be.fileExists("/roms/a-2.sav")).toBeTruthy(); // B's OWN target got the fresh save
  expect(be.readFile("/roms/a.sav")).toEqual(new TextEncoder().encode("instance A's real save")); // A untouched
});

test("resolveSiblingRom: picks the sibling ROM, skipping a present non-ROM of the same stem", () => {
  const { be, store } = newStore();
  be.seed("/roms/game.gb", garbage()); // present but classifies unknown -> skipped
  be.seed("/roms/game.rpfix", toneRom()); // present + valid -> the pick
  expect(store.resolveSiblingRom("/roms/game.sav")).toBe("/roms/game.rpfix");
  expect(store.resolveSiblingRom("/roms/none.sav")).toBe(null);
});

const linkGroupOf = (store: SystemsStore, id: number): number =>
  (store.view().find((s) => s.id === id)!.roles.find((r) => r.kind === "sameboy")!.config as { linkGroupId: number }).linkGroupId;

test("inheritLinkGroup: child joins the parent's group; a lone parent (0) is promoted to 1", () => {
  const { be, store } = newStoreWithRoles();
  be.seed("/roms/a.gb", gbRom());
  const parent = store.addSystem("/roms/a.gb") as number; // group 0
  const child = store.addSystem("/roms/a.gb") as number; // group 0

  store.inheritLinkGroup(child, parent); // parent ungrouped → both promoted to 1
  expect(linkGroupOf(store, parent)).toBe(1);
  expect(linkGroupOf(store, child)).toBe(1);

  // Parent already in a group → the child matches it and the parent is left untouched.
  const child2 = store.addSystem("/roms/a.gb") as number;
  store.setRoleConfig(parent, "sameboy", { linkGroupId: 3 });
  store.inheritLinkGroup(child2, parent);
  expect(linkGroupOf(store, parent)).toBe(3);
  expect(linkGroupOf(store, child2)).toBe(3);
});

test("inheritLinkGroup: a non-SameBoy parent is a no-op (link groups are a GB concept)", () => {
  const { be, store } = newStoreWithRoles();
  be.seed("/roms/a.rpfix", toneRom()); // consolefix core: no sameboy role
  be.seed("/roms/b.gb", gbRom());
  const parent = store.addSystem("/roms/a.rpfix") as number;
  const child = store.addSystem("/roms/b.gb") as number;
  store.inheritLinkGroup(child, parent);
  expect(linkGroupOf(store, child)).toBe(0); // nothing promoted or assigned
});

// Regression: a replaceSystem / swapRom / loadRom that hard-coded sav suffix 0 while addSystem and duplicateSystem
// disambiguate against the live list would drop a duplicate pointed back at the same ROM onto suffix 0 alongside the
// original, and both entries would resolve to the SAME <rom>.sav, which the auto-save pump then ping-pongs two
// different batteries into, round-robin, forever.
test("replaceSystem does not collide a duplicate's sav with the instance it was cloned from", () => {
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRomBattery());
  be.seed("/roms/b.gb", gbRomBattery());
  const a = store.addSystem("/roms/a.gb")!;
  const dup = store.duplicateSystem(a)!;
  expect(store.systems().map((v) => v.savSuffix)).toEqual([0, 2]);

  // Send the duplicate somewhere else and then back to the original ROM.
  const moved = store.replaceSystem(dup, "/roms/b.gb")!;
  const back = store.replaceSystem(moved, "/roms/a.gb")!;

  const savs = store.systems().map((v) => resolveSavPath(v.romPath, v.savSuffix, v.savPath));
  expect(savs[0]).toBe("/roms/a.sav");
  expect(savs[1] !== savs[0]).toBeTruthy(); // NOT both /roms/a.sav
  expect(back !== a).toBeTruthy();
});

test("a same-ROM replace keeps the suffix the instance already owns (no orphaned <rom>-N.sav)", () => {
  // The other half: excluding the replaced id from the ownership scan is not enough, because
  // nextFreeSavSuffix also skips a suffix whose file exists - and that file is this instance's OWN save.
  // Migrating it to -3 would strand the battery it has been writing all session.
  const { be, store } = newStore();
  be.seed("/roms/a.gb", gbRomBattery());
  const a = store.addSystem("/roms/a.gb")!;
  const dup = store.duplicateSystem(a)!;
  be.seed("/roms/a-2.sav", new Uint8Array([7, 7, 7])); // the duplicate has been auto-saving here

  store.replaceSystem(dup, "/roms/a.gb"); // same ROM
  const v = store.systems();
  expect(v[1].savSuffix).toBe(2); // kept its own slot, not pushed to 3
  expect(resolveSavPath(v[1].romPath, v[1].savSuffix, v[1].savPath)).toBe("/roms/a-2.sav");
});
