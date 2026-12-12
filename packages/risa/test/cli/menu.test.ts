// The risa instance submenu (M2 UI): gated on the `risa` role the ROM provider attaches to a risa cart, listing the
// RSAV catalog's songs with Delete + reorder rows, its Themes / Fonts / Kits asset rows, and the working-song row with
// its Load guard. Driven on the SDK's menu model over a booted synthetic image (./fixtures.js, with an idle loop) and a
// synthetic battery staged beside it (./saves.js), each row run as the menu runs it, the battery read back off the
// core. Moved from packages/retroplug/test/menu/risa.test.ts (part 6d-1).
import { test, expect, bootSession, menuModel, type MenuNode } from "retroplug-cli";
import { app, bootedImage, stage } from "./rig.js";
import { plainNes, risaRomBoot, risaRomFull, withBootLoop } from "./fixtures.js";
import { FIVE, currentOne, legacyFive } from "./saves.js";

const s = bootSession();
const menu = await menuModel(s);
const systems = s.project.systems;
const {
  RisaRom, normalizeSaveContainer, listSongs, expandRecordToWorking, recordBytesAt, decodeRecord, CURRENT_LAYOUT,
  kSaveSize, BANK_DATA, WRAM_BANK_SIZE, SAVE_CURRENT_ENTRY_OFFSET, risaSongCatalog, loadSongToWorkingInSav,
} = await app();

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

const findItem = (items: readonly MenuNode[], id: string): MenuNode | undefined => items.find((i) => i.id === id);
const childrenOf = (items: readonly MenuNode[], id: string): readonly MenuNode[] =>
  items.find((i) => i.id === id)?.children ?? [];
/** An inline action-cycler row's verb list: the form every asset row takes (one row, its own actions). */
const actionsOf = (items: readonly MenuNode[], id: string): readonly { id: string }[] =>
  items.find((i) => i.id === id)?.actions ?? [];
const names = (battery: Uint8Array): string[] => listSongs(battery).map((x: { name: string }) => x.name);

// The five-song legacy catalog (ALPHA to ECHO), normalized to the 64 KB image readSram returns.
const CATALOG = (): Uint8Array => normalizeSaveContainer(legacyFive()).save;

// A current-v2 battery whose live working song is UNLINKED (curEntry 0xFF). The stand-in's working song also differs
// from its slot 0 record, i.e. it is committed NOWHERE, which is what the synthetic row is gated on. Optionally with
// the catalog wiped (a song that lives only in working memory).
function unsavedWorkingBattery(emptyCatalog = false): Uint8Array {
  const b = normalizeSaveContainer(currentOne()).save;
  b[BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET] = 0xff; // unlink the working song
  if (emptyCatalog) b.fill(0, CURRENT_LAYOUT.offset, kSaveSize); // no saved songs (banks 0-3 kept)
  return b;
}

/** The songs submenu of system `id`, its inst-risa subtree's `risa-songs`. */
const songsOf = (id: number): readonly MenuNode[] =>
  childrenOf(childrenOf(menu.instance(id).items, "inst-risa"), "risa-songs");
const workingRow = (id: number): readonly MenuNode[] => childrenOf(songsOf(id), "risa-song-working");
/** The inst-risa subtree of system `id`. */
const risaOf = (id: number): readonly MenuNode[] => childrenOf(menu.instance(id).items, "inst-risa");

/** `rom` staged as `<name>.nes` with `battery` (when given) staged beside it as `<name>.sav`, booted; handed to `body`
 *  with its id; every system is removed after. */
async function withRisa(
  name: string,
  battery: Uint8Array | null,
  body: (id: number) => Promise<void>,
  rom: Uint8Array = risaRomBoot(),
): Promise<void> {
  if (battery) stage(s, `${name}.sav`, battery);
  const id = systems.addSystem(stage(s, `${name}.nes`, rom));
  if (id == null) throw new Error(`${name} did not boot`);
  try {
    await body(id);
  } finally {
    for (const v of systems.view()) systems.removeSystem(v.id);
  }
}

/** The battery of system `id` as the core holds it. */
const sram = (id: number): Uint8Array => {
  const b = s.backend.readSram(id);
  if (!b) throw new Error(`system ${id} has no battery`);
  return new Uint8Array(b);
};

test("the risa submenu appears only for a risa ROM and lists the catalog's songs", async () => {
  // A plain NES ROM -> no `risa` role -> no risa submenu.
  const plainId = systems.addSystem(stage(s, "plain.nes", plainNes()));
  if (plainId == null) throw new Error("plain.nes did not boot");
  expect(findItem(menu.instance(plainId).items, "inst-risa")).toBe(undefined);
  systems.removeSystem(plainId);

  // A risa ROM -> the provider attaches `risa` -> the submenu shows, listing the 5 songs.
  await withRisa("songs", CATALOG(), async (id) => {
    expect(findItem(menu.instance(id).items, "inst-risa")?.kind).toBe("submenu");
    const songs = songsOf(id);
    // The Songs submenu leads with a top-level "Add..." (+ separator), like LSDj; the song rows follow.
    expect(findItem(songs, "risa-song-add")?.kind).toBe("action");
    expect(songs.filter((x) => x.kind === "submenu").map((x) => x.label))
      .toEqual(FIVE.map((n, i) => `[${i}] ${n}`));
  });
});

test("an unsupported risa version greys the submenu out as a disabled '(Unsupported Version)' row", async () => {
  // A risa cart whose embedded version has no bundled RAM layout (e.g. a future release we don't ship offsets for
  // yet). The `risa` role still attaches (header fingerprint), so the cart is DETECTED, but not driveable.
  await withRisa("future", null, async (id) => {
    const item = findItem(menu.instance(id).items, "inst-risa")!;
    expect(item.kind).toBe("action"); // a disabled leaf, NOT the Songs/Assets submenu
    expect(item.label).toBe("Risa (Unsupported Version)");
    expect(item.disabled).toBe(true);
  }, risaRomBoot("9.9.9"));
});

test("each risa song row now offers Load / Export / Replace / Delete (LSDj parity) plus reorder", async () => {
  await withRisa("rowverbs", CATALOG(), async (id) => {
    const row = childrenOf(songsOf(id), "risa-song-2");
    expect(findItem(row, "risa-song-2-load")?.kind).toBe("action"); // plain: this cart's working song is clean
    expect(findItem(row, "risa-song-2-export")?.kind).toBe("action"); // NEW: parity with LSDj
    // Replace overwrites a SAVED slot with no undo, so it confirms first, like Delete beside it.
    expect(findItem(row, "risa-song-2-replace")?.kind).toBe("prompt");
    expect(findItem(row, "risa-song-2-delete")?.kind).toBe("prompt");
    expect(findItem(row, "risa-song-2-up")?.kind).toBe("action"); // risa keeps reorder (catalog.reorder)
  });
});

test("each risa song row offers Delete + reorder, with Move disabled at the ends", async () => {
  await withRisa("rowends", CATALOG(), async (id) => {
    const songRows = songsOf(id);

    const first = childrenOf(songRows, "risa-song-0");
    expect(findItem(first, "risa-song-0-load")?.kind).toBe("action");
    expect(findItem(first, "risa-song-0-delete")?.kind).toBe("prompt");
    expect(findItem(first, "risa-song-0-up")?.disabled).toBe(true); // first song can't move up
    expect(findItem(first, "risa-song-0-down")?.disabled).toBeFalsy();

    const last = childrenOf(songRows, "risa-song-4");
    expect(findItem(last, "risa-song-4-down")?.disabled).toBe(true); // last song can't move down
    expect(findItem(last, "risa-song-4-up")?.disabled).toBeFalsy();
  });
});

test("Delete confirms then removes the song end-to-end (readSram -> op -> loadSram)", async () => {
  await withRisa("delete", CATALOG(), async (id) => {
    const del = findItem(childrenOf(songsOf(id), "risa-song-2"), "risa-song-2-delete")!; // CHARLIE
    expect(del.prompt!.confirm).toBeTruthy();
    const run = await menu.confirm(id, "risa-song-2-delete", ""); // confirm
    expect(run.error).toBe(null);

    // The op wrote the edited catalog back and cold-booted the core from it: the new system carries a 4-song catalog
    // (CHARLIE gone), and the one it replaced is gone.
    expect(run.system != null && run.system !== id).toBe(true);
    expect(systems.view().length).toBe(1);
    expect(names(sram(run.system!))).toEqual(["ALPHA", "BRAVO", "DELTA", "ECHO"]);
  });
});

test("Move Down reorders the catalog end-to-end", async () => {
  await withRisa("movedown", CATALOG(), async (id) => {
    const run = await menu.select(id, "risa-song-0-down"); // ALPHA down one
    expect(names(sram(run.system!))).toEqual(["BRAVO", "ALPHA", "CHARLIE", "DELTA", "ECHO"]);
  });
});

test("Load expands the selected song into working memory end-to-end (current-layout catalog)", async () => {
  const battery = normalizeSaveContainer(currentOne()).save; // current v2, one song
  await withRisa("loadcur", battery, async (id) => {
    // This stand-in's working song genuinely differs from its slot 0 record (a cart dumped mid-edit), so Load is the
    // guarded submenu rather than a bare action: go through "Discard & Load", which is the same byte-op the unguarded
    // row runs.
    const loadRow = findItem(childrenOf(songsOf(id), "risa-song-0"), "risa-song-0-load")!;
    expect(loadRow.kind).toBe("submenu");
    const run = await menu.select(id, "risa-song-0-load-discard");

    // The cold-booted core carries a battery whose working song (banks 0-3) is the expanded song, and whose catalog
    // (banks 4-7) is unchanged. The one byte that differs from a bare record expansion is the 'current entry' link at
    // 0x3E94, which Load stamps with the slot it came from (0), as the cart does.
    expect(run.system != null && run.system !== id).toBe(true);
    const out = sram(run.system!);
    const expected = expandRecordToWorking(recordBytesAt(battery, CURRENT_LAYOUT, 0)!);
    expect(out.slice(0, 0x8000).every((b, i) => (i === 0x3e94 ? b === 0 : b === expected[i]))).toBe(true);
    expect(sameBytes(out.slice(0x8000), battery.slice(0x8000))).toBe(true);
  });
});

test("Load is a safe no-op on a legacy-layout catalog (no cold-boot)", async () => {
  await withRisa("loadlegacy", CATALOG(), async (id) => {
    const before = sram(id);
    const run = await menu.select(id, "risa-song-0-load");
    // loadSongToWorkingInSav returned null -> the live-song mutation's no-op: the same system, the same battery.
    expect(run.system).toBe(id);
    expect(sameBytes(sram(id), before)).toBe(true);
  });
});

test("the risa submenu shows Themes (16) + Fonts (4) asset submenus for a full ROM", async () => {
  await withRisa("assetsmenu", null, async (id) => {
    const themes = childrenOf(risaOf(id), "risa-themes");
    const fonts = childrenOf(risaOf(id), "risa-fonts");
    expect(themes.length).toBe(16);
    expect(fonts.length).toBe(4);
    expect(themes[0].label).toBe("[0] TH0"); // decoded, space-trimmed theme name
    expect(fonts[3].label).toBe("[3] Font 3");

    // Each theme/font row offers Export + Replace (no Remove Override until one exists).
    expect(actionsOf(themes, "risa-theme-0").map((a) => a.id)).toEqual(["risa-theme-0-export", "risa-theme-0-replace"]);
  }, withBootLoop(risaRomFull()));
});

test("a theme override shows a * marker + a Remove Override row", async () => {
  await withRisa("themeov", null, async (id) => {
    systems.setRoleConfig(id, "risa-assets", {
      overrides: [{
        type: "theme", slot: 1, name: "NEON",
        theme: {
          name: "NEON", bg: "0x0D", normal: "0x30", shaded: "0x10", alternate: "0x20", status: "0x05", cursor: "0x15",
          selection: "0x25",
        },
      }],
    });
    const themes = childrenOf(risaOf(id), "risa-themes");
    expect(themes[1].label).toBe("[1] NEON ~"); // override name + the ~ marker (* is the LIVE slot)
    expect(actionsOf(themes, "risa-theme-1").some((a) => a.id === "risa-theme-1-remove")).toBe(true);
  }, withBootLoop(risaRomFull()));
});

test("the risa submenu shows a Kits submenu with Add... + the base kit rows", async () => {
  await withRisa("kitsmenu", null, async (id) => {
    const kits = childrenOf(risaOf(id), "risa-kits");
    expect(findItem(kits, "risa-kit-add")?.kind).toBe("action"); // leads with Add...
    const k0 = kits.find((k) => k.id === "risa-kit-0")!; // the fixture's base "TEST" kit
    expect(k0.label).toBe("[0] TEST");

    // A kit is one inline row carrying its own verbs: Export / Replace / Delete, no Remove Override until one exists.
    // (Left/Right pick which the row shows, Enter runs it: there is no submenu to descend into.)
    expect(k0.kind).toBe("actionCycler");
    expect(actionsOf(kits, "risa-kit-0").map((a) => a.id))
      .toEqual(["risa-kit-0-export", "risa-kit-0-replace", "risa-kit-0-delete"]);
  }, withBootLoop(risaRomFull()));
});

test("a linked kit override shows a * marker + Remove Override, listed alongside the base kit", async () => {
  const full = withBootLoop(risaRomFull());
  await withRisa("kitlinked", null, async (id) => {
    const drums = stage(s, "drums.rkit", RisaRom.fromBytes(full).getKitBank(0)!); // a real populated bank
    systems.setRoleConfig(id, "risa-assets", { overrides: [{ type: "kit", slot: 5, name: "DRUMS", path: drums }] });

    const kits = childrenOf(risaOf(id), "risa-kits");
    // override name + the ~ marker (* is the LIVE slot)
    expect(kits.find((k) => k.id === "risa-kit-5")!.label).toBe("[5] DRUMS ~");
    expect(kits.some((k) => k.id === "risa-kit-0")).toBe(true); // base kit still listed
    expect(actionsOf(kits, "risa-kit-5").some((a) => a.id === "risa-kit-5-remove")).toBe(true);
  }, full);
});

test("Delete on a base kit records an erase override and empties the effective slot end-to-end", async () => {
  const full = withBootLoop(risaRomFull());
  await withRisa("kitdelete", null, async (id) => {
    expect(childrenOf(risaOf(id), "risa-kits").some((k) => k.id === "risa-kit-0")).toBe(true);

    const run = await menu.select(id, "risa-kit-0-delete"); // Delete the base "TEST" kit

    // The erase override drops the slot from the effective list AND the rebuild handed the core a patched ROM whose
    // slot 0 is unpopulated.
    const now = run.system!;
    expect(childrenOf(risaOf(now), "risa-kits").some((k) => k.id === "risa-kit-0")).toBe(false);
    expect(RisaRom.fromBytes(bootedImage(s, now, full)).isKitPopulated(0)).toBe(false);
  }, full);
});

const UNLINKED = "an UNLINKED working song committed nowhere gets a [working] row offering 'Save as New Song' + Export";
test(UNLINKED, async () => {
  await withRisa("unlinked", unsavedWorkingBattery(), async (id) => {
    const working = songsOf(id).find((x) => x.id === "risa-song-working");
    expect(working?.kind).toBe("submenu");
    expect(working?.label).toBe("[working] MYSONG (unsaved)"); // the live working-song name, surfaced at the top
    const w = workingRow(id);
    // Unlinked: saving grows the catalog, and the label says so.
    expect(findItem(w, "risa-song-working-save")?.label).toBe("Save as New Song");
    expect(findItem(w, "risa-song-working-export")?.kind).toBe("action"); // write to a .risong
    // No Load/Delete/reorder: it's the live working song, not a catalog index.
    expect(findItem(w, "risa-song-working-load")).toBe(undefined);
    expect(findItem(w, "risa-song-working-delete")).toBe(undefined);
  });
});

const LINKED = "a LINKED working song with edits gets the row too, offering 'Save Changes' (it overwrites its slot)";
test(LINKED, async () => {
  // The plain stand-in: curEntry 0x00, so the working song names slot 0, but the cart was dumped mid-edit, so its
  // content no longer matches that slot. Gating the row on the link byte hid this state entirely, which is backwards:
  // it is the commonest way to have work worth saving.
  await withRisa("linked", normalizeSaveContainer(currentOne()).save, async (id) => {
    expect(songsOf(id).find((x) => x.id === "risa-song-working")?.label).toBe("[working] MYSONG (unsaved)");
    expect(findItem(workingRow(id), "risa-song-working-save")?.label).toBe("Save Changes");
  });
});

test("an unlinked working song whose NAME matches a slot offers to overwrite it, not just append", async () => {
  // The reported state: a battery whose link was lost (a Load written before Load stamped it) and whose song has since
  // been edited. "Save as New Song" is a correct offer but a poor only-offer: taking it grows a second song under the
  // same name, which is the duplicate the user set out to avoid.
  const detached = loadSongToWorkingInSav(normalizeSaveContainer(currentOne()).save, 0)!;
  detached[BANK_DATA * WRAM_BANK_SIZE + SAVE_CURRENT_ENTRY_OFFSET] = 0xff; // link lost
  detached[0x40] ^= 0xff; // and edited since
  await withRisa("detached", detached, async (id) => {
    const w = workingRow(id);
    const overwrite = findItem(w, "risa-song-working-save-0")!;
    expect(overwrite.label).toBe("Save Changes to [0] MYSONG"); // names the slot; nothing is guessed
    expect(findItem(w, "risa-song-working-save")?.label).toBe("Save as New Song"); // still offered, second

    // Taking it writes the working song over slot 0 and links there: one song, not two.
    const run = await menu.select(id, "risa-song-working-save-0");
    expect(run.system != null && run.system !== id).toBe(true);
    const out = sram(run.system!);
    expect(names(out)).toEqual(["MYSONG"]);
    expect(risaSongCatalog.workingSongDirty!(out)).toBe(false); // committed, so the row drops
  });
});

test("a working song a slot already holds shows NO row - the duplicate the old link-byte gate invited", async () => {
  // Exactly the state a Songs > Load leaves behind: working memory holds slot 0's song, byte for byte.
  const loaded = loadSongToWorkingInSav(normalizeSaveContainer(currentOne()).save, 0)!;
  await withRisa("held", loaded, async (id) => {
    const songs = songsOf(id);
    expect(songs.find((x) => x.id === "risa-song-working")).toBe(undefined); // no second song to save
    expect(songs.filter((x) => x.kind === "submenu").map((x) => x.label)).toEqual(["[0] MYSONG"]);
    // And with nothing to lose, Load is a plain action rather than the discard guard.
    expect(findItem(childrenOf(songs, "risa-song-0"), "risa-song-0-load")?.kind).toBe("action");
  });
});

test("Save to Catalog promotes the working song end-to-end (readSram -> op -> construct)", async () => {
  // An unsaved working song with an empty catalog: invisible until saved.
  await withRisa("promote", unsavedWorkingBattery(true), async (id) => {
    expect(listSongs(sram(id)).length).toBe(0); // nothing saved yet

    const run = await menu.select(id, "risa-song-working-save");

    expect(run.system != null && run.system !== id).toBe(true);
    expect(names(sram(run.system!))).toEqual(["MYSONG"]); // now a real slot
  });
});

test("Export... on the working row writes the working song as a .risong", async () => {
  await withRisa("exportworking", unsavedWorkingBattery(true), async (id) => {
    const out = `${s.backend.configDir()}/working.risong`;
    await menu.select(id, "risa-song-working-export", { browse: out }); // the save-dialog pick

    const written = s.backend.readFile(out);
    expect(written != null).toBe(true);
    expect(decodeRecord(written!).name).toBe("MYSONG"); // the live working song, encoded as a record
  });
});

test("risa's Load guard offers a plain save (its working song carries its own name)", async () => {
  // A current-v2 cart dumped mid-edit: its working song matches no catalog slot. (The default catalog is legacy-layout,
  // whose working-song banks the catalog overlaps: correctly never guarded.)
  await withRisa("guard", unsavedWorkingBattery(), async (id) => {
    const load = findItem(childrenOf(songsOf(id), "risa-song-0"), "risa-song-0-load")!;
    expect(load.kind).toBe("submenu");
    expect(findItem(load.children!, "risa-song-0-load-warn")?.disabled).toBe(true);
    // Unlike LSDj, no name prompt: risa stores the song's name inside the record itself.
    const save = findItem(load.children!, "risa-song-0-load-save")!;
    expect(save.kind).toBe("action");
    expect(save.label).toBe("Save Working Song & Load");
    expect(findItem(load.children!, "risa-song-0-load-discard")?.kind).toBe("action");
  });
});

test("risa Save & Load commits the working song then loads, in one cold boot", async () => {
  await withRisa("saveload", unsavedWorkingBattery(), async (id) => {
    const before = risaSongCatalog.list(sram(id)).length;

    const run = await menu.select(id, "risa-song-0-load-save");

    // One byte-op: the system was rebuilt once (ids are handed out in order, so one boot is the next id) and the
    // battery holds both effects.
    expect(run.system, `${id} -> ${run.system}`).toBe(id + 1);
    expect(systems.view().length).toBe(1);
    const out = sram(run.system!);
    expect(risaSongCatalog.list(out).length).toBe(before + 1); // the working song became a new slot
    expect(risaSongCatalog.workingSongDirty!(out)).toBe(false); // nothing left uncommitted
  });
});

/** The first node of `items` named `id`, searched through every submenu. */
function deepFind(items: readonly MenuNode[], id: string): MenuNode | undefined {
  for (const i of items) {
    if (i.id === id) return i;
    const hit = i.children && deepFind(i.children, id);
    if (hit) return hit;
  }
  return undefined;
}

test("the render filename row is named after the cart's working song", async () => {
  // risa's workingName feeds the shell's Render > Filename row: the file a render writes is named for the song in the
  // cart's working memory (the recorded whole-tree risa-songs row read "Filename: <that name>"). The name is read off
  // the same battery at run time, never spelled here.
  const battery = currentOne();
  const expected = risaSongCatalog.workingName(battery);
  expect(typeof expected === "string" && expected.length > 0, `workingName ${expected}`).toBe(true);
  await withRisa("filename", battery, async (id) => {
    const row = deepFind(menu.instance(id).items, "sys-render-filename");
    expect(row != null, "no sys-render-filename row").toBe(true);
    expect(row!.label).toBe(`Filename: ${expected}`);
  });
});
