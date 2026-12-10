// The bliptoaster-assets role: non-destructive DMC-kit / CHR-font / theme / settings overrides stored in the project
// and folded into the base ROM at construct. Proven through the session's own store (setRoleConfig + reset, the path
// the menu takes) and the image the core then booted: the base .nes on disk is never written, and the booted PRG + CHR
// carry the fold. Byte-level correctness of the patcher is rom.test.ts. The images are staged synthetic ones (a
// distinct file per case), so Mesen logs "Game has crashed" for them: expected, nothing here depends on it running.
import { test, expect, bootSession } from "retroplug-cli";
import { app, bootedImage, stage } from "./rig.js";
import { blipToasterRom, blipToasterMultiKitRom } from "./fixtures.js";

const s = bootSession();
const { BlipToasterRom, decodeThemeFromRom } = await app();
const systems = s.project.systems;

const THEME_NEON = {
  name: "NEON",
  bg: "0x0D", normal: "0x30", shaded: "0x10", alternate: "0x20", status: "0x05", cursor: "0x15", selection: "0x25",
};

/** A distinct populated 8 KB DMC bank (0xA5 magic): what a real .rkit / Export produces. */
function populatedBank(fill: number): Uint8Array {
  const bank = new Uint8Array(0x2000).fill(fill);
  bank[0x1f40] = 0xa5;
  return bank;
}

const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** `file` staged as `name`, loaded as a plain ROM, and handed to `body` with its path; the system is removed after. */
function withSystem(name: string, file: Uint8Array, body: (id: number, path: string) => void): void {
  const path = stage(s, name, file);
  const id = systems.addSystem(path);
  if (id == null) throw new Error(`${name} did not load`);
  try {
    body(id, path);
  } finally {
    // The body replaces ids on every fold; whatever the system is now, it goes.
    for (const sys of systems.systems()) if (sys.romPath === path) systems.removeSystem(sys.id);
  }
}

/** Pin `config` on system `id`'s asset role and reset it: reset boots what construct hands the core, the fold included.
 *  The new id is the one to read and to edit further. */
function fold(id: number, config: Record<string, unknown>): number {
  if (!systems.setRoleConfig(id, "bliptoaster-assets", config)) throw new Error("setRoleConfig refused");
  const next = systems.reset(id);
  if (next == null) throw new Error("reset failed");
  return next;
}

/** The role config the store holds for system `id`, as `view()` reports it. */
function assetsConfig(id: number): { overrides?: Record<string, unknown>[]; settings?: Record<string, unknown> } {
  const role = systems.view().find((v) => v.id === id)?.roles.find((r) => r.kind === "bliptoaster-assets");
  return (role?.config ?? {}) as { overrides?: Record<string, unknown>[]; settings?: Record<string, unknown> };
}

const rom = (image: Uint8Array) => BlipToasterRom.fromBytes(image);
const nameOfTheme = (r: any, slot: number): string => {
  const t = r.getTheme(slot)!;
  return decodeThemeFromRom(t.recordBytes, t.nameBytes).name;
};

test("a BlipToaster system attaches an empty bliptoaster-assets role and constructs with no romBytes", () => {
  const file = blipToasterRom();
  withSystem("assets-empty.nes", file, (id) => {
    const view = systems.view().find((v) => v.id === id)!;
    expect(view.roles.map((r) => r.kind).includes("bliptoaster-assets")).toBeTruthy();
    // No overrides: the core booted the file itself, so the image it runs equals the file.
    expect([...bootedImage(s, id, file)]).toEqual([...file]);
  });
});

// The baked rig settings (the same role config, a sibling key to `overrides`). The cart has no settings memory, so the
// screen/rig defaults are bytes in the ROM's code bank. RetroPlug pins only the fields the user changed and folds them
// in at construct, exactly like an asset override.

test("a settings patch is folded into the effective ROM, and leaves every field it does not name alone", () => {
  const base = blipToasterRom();
  withSystem("assets-settings.nes", base, (id, path) => {
    // The fixture's block is the one a fresh build ships: format 1, every field at its power-on default.
    expect(rom(base).settings()).toEqual({ baseChannel: 0, ppu: true, velCurve: false, theme: 0, font: 0 });

    const id2 = fold(id, { settings: { theme: 11, font: 2 } });
    // Only the two named fields moved: the rest are still the ROM's own bytes, not defaults written back over them.
    expect(rom(bootedImage(s, id2, base)).settings()).toEqual({
      baseChannel: 0, ppu: true, velCurve: false, theme: 11, font: 2,
    });
    expect([...s.backend.readFile(path)!]).toEqual([...base]); // on-disk .nes untouched
  });
});

test("settings and asset overrides ride the same config and are both applied", () => {
  const base = blipToasterRom();
  withSystem("assets-both.nes", base, (id) => {
    expect(nameOfTheme(rom(base), 0)).toBe("DFLT"); // the base theme is not the override
    const id2 = fold(id, {
      overrides: [{ type: "theme", slot: 0, name: "NEON", theme: THEME_NEON }],
      settings: { baseChannel: 3, ppu: false, velCurve: true },
    });

    const patched = rom(bootedImage(s, id2, base));
    expect(patched.settings()).toEqual({ baseChannel: 3, ppu: false, velCurve: true, theme: 0, font: 0 });
    expect(nameOfTheme(patched, 0)).toBe("NEON");
  });
});

const SETTINGS_ALONE =
  "a settings field written on its own still triggers the patch (an empty override list is not 'nothing to do')";
test(SETTINGS_ALONE, () => {
  const base = blipToasterRom();
  withSystem("assets-settings-only.nes", base, (id) => {
    const id2 = fold(id, { settings: { ppu: false } });
    const image = bootedImage(s, id2, base);
    expect(same(image, base)).toBe(false); // the image is no longer the base: the patch ran
    expect(rom(image).settings()!.ppu).toBe(false);
  });
});

test("clearing the settings patch reverts the next construct to the base ROM (no romBytes)", () => {
  const base = blipToasterRom();
  withSystem("assets-settings-clear.nes", base, (id) => {
    const id2 = fold(id, { settings: { theme: 7 } });
    expect(rom(bootedImage(s, id2, base)).settings()!.theme).toBe(7);

    const id3 = fold(id2, { settings: {} });
    expect([...bootedImage(s, id3, base)]).toEqual([...base]); // nothing pinned: the base image boots
  });
});

test("a ROM with no readable settings block takes the asset overrides and ignores the settings patch", () => {
  const base = blipToasterRom();
  base.fill(0, 0x100 + 6 + 16 * 11, 0x100 + 6 + 16 * 11 + 6); // wipe the SETT magic, leave the theme table
  withSystem("assets-no-settings.nes", base, (id) => {
    const id2 = fold(id, {
      overrides: [{ type: "theme", slot: 0, name: "NEON", theme: THEME_NEON }],
      settings: { theme: 11 },
    });

    const patched = rom(bootedImage(s, id2, base));
    expect(patched.hasSettings).toBe(false);
    expect(patched.settings()).toBe(null);
    expect(nameOfTheme(patched, 0)).toBe("NEON");
  });
});

test("a settings block stamped a format this build does not read is left entirely alone", () => {
  const base = blipToasterRom();
  const at = 0x100 + 6 + 16 * 11; // the block, immediately after the theme table
  base[at + 6] = 2; // a format from some later tool
  const before = base.slice();
  withSystem("assets-format2.nes", base, (id) => {
    const id2 = fold(id, { settings: { theme: 11, ppu: false } });

    // Half-writing a layout we do not know would be worse than doing nothing, so construct hands over an untouched
    // image rather than a partly-patched one.
    expect([...bootedImage(s, id2, before)]).toEqual([...before]);
  });
});

test("a theme override is stored INLINE (no path) and applied to the effective ROM", () => {
  const base = blipToasterRom();
  withSystem("assets-theme.nes", base, (id, path) => {
    const override = { type: "theme", slot: 0, name: "NEON", theme: THEME_NEON };
    const id2 = fold(id, { overrides: [override] });

    const stored = assetsConfig(id2).overrides!;
    expect(stored.length).toBe(1);
    expect(stored[0].path).toBe(undefined); // inline: no file link
    expect(stored[0].theme != null).toBeTruthy();

    const patched = rom(bootedImage(s, id2, base));
    const t = patched.getTheme(0)!;
    const back = decodeThemeFromRom(t.recordBytes, t.nameBytes);
    expect(back.name).toBe("NEON");
    expect(back.selection).toBe("0x25");
    expect([...s.backend.readFile(path)!]).toEqual([...base]); // on-disk .nes untouched
  });
});

test("a kit override LINKS a .rkit bank by path and splices it into the effective ROM", () => {
  const base = blipToasterRom();
  withSystem("assets-kit.nes", base, (id, path) => {
    const bank = populatedBank(0x11);
    expect(same(rom(base).getKitBank(0)!, bank)).toBe(false); // the base kit is not the bank
    const rkit = stage(s, "assets-drums.rkit", bank);
    const id2 = fold(id, { overrides: [{ type: "kit", slot: 0, name: "DRUMS", path: rkit }] });

    expect(assetsConfig(id2).overrides![0].path).toBe(rkit); // linked, not inlined
    const patched = rom(bootedImage(s, id2, base));
    expect([...patched.getKitBank(0)!]).toEqual([...bank]); // bank spliced verbatim
    expect(patched.isKitPopulated(0)).toBe(true);
    expect([...s.backend.readFile(path)!]).toEqual([...base]); // on-disk .nes untouched
  });
});

test("a banking ROM takes a kit override into a high slot; the base kit is preserved", () => {
  const base = blipToasterMultiKitRom(); // mapper 69 (FME-7): 16 switchable kit banks
  withSystem("assets-kit-high.nes", base, (id, path) => {
    const bank = populatedBank(0x33);
    const rkit = stage(s, "assets-hats.rkit", bank);
    const id2 = fold(id, { overrides: [{ type: "kit", slot: 5, name: "HATS", path: rkit }] });

    const patched = rom(bootedImage(s, id2, base));
    expect([...patched.getKitBank(5)!]).toEqual([...bank]); // spliced into bank 5
    expect(patched.kits().map((k: { slot: number }) => k.slot)).toEqual([0, 5]); // base slot 0 kept, slot 5 added
    expect([...s.backend.readFile(path)!]).toEqual([...base]); // on-disk .nes untouched
  });
});

test("a font override LINKS a .chr file by path and applies it to the effective ROM", () => {
  const base = blipToasterRom();
  withSystem("assets-font.nes", base, (id, path) => {
    const bank = new Uint8Array(0x2000).fill(0x5a);
    const chr = stage(s, "assets-new.chr", bank);
    const id2 = fold(id, { overrides: [{ type: "font", slot: 0, name: "new", path: chr }] });

    expect([...rom(bootedImage(s, id2, base)).getChrFontSlot(0)!]).toEqual([...bank]);
    expect([...s.backend.readFile(path)!]).toEqual([...base]);
  });
});

// A bad override is skipped, which leaves the base bytes: so the case also pins a VALID theme override beside it. The
// image then differs from the base (the fold ran), and the bad override is the one thing it did not apply.
test("a wrong-size .chr font override is skipped (leaves the base font intact)", () => {
  const base = blipToasterRom();
  withSystem("assets-font-bad.nes", base, (id) => {
    const bad = stage(s, "assets-bad.chr", new Uint8Array(0x1000)); // half a bank: rejected by applyOne
    const id2 = fold(id, {
      overrides: [
        { type: "font", slot: 0, name: "bad", path: bad },
        { type: "theme", slot: 0, name: "NEON", theme: THEME_NEON },
      ],
    });

    const patched = rom(bootedImage(s, id2, base));
    expect(nameOfTheme(patched, 0)).toBe("NEON"); // the fold ran
    const slot0 = patched.getChrFontSlot(0)!;
    expect(slot0[0]).toBe((0 * 7 + 3) & 0xff); // base font pattern, not 0x00-filled by a bad override
    expect([...slot0]).toEqual([...rom(base).getChrFontSlot(0)!]);
  });
});

test("an erase kit override empties the base kit slot in the effective ROM", () => {
  const base = blipToasterRom();
  withSystem("assets-erase.nes", base, (id, path) => {
    expect(rom(base).isKitPopulated(0)).toBe(true); // the fixture has a base kit

    const id2 = fold(id, { overrides: [{ type: "kit", slot: 0, name: "", erase: true }] });

    expect(rom(bootedImage(s, id2, base)).isKitPopulated(0)).toBe(false); // cleared
    expect([...s.backend.readFile(path)!]).toEqual([...base]);
  });
});

test("a wrong-size .rkit kit override is skipped (leaves the base kit intact)", () => {
  const base = blipToasterRom();
  withSystem("assets-kit-bad.nes", base, (id) => {
    const bad = stage(s, "assets-bad.rkit", new Uint8Array(0x1000)); // half a bank: rejected by applyOne
    const id2 = fold(id, {
      overrides: [
        { type: "kit", slot: 0, name: "bad", path: bad },
        { type: "theme", slot: 0, name: "NEON", theme: THEME_NEON },
      ],
    });

    const patched = rom(bootedImage(s, id2, base));
    expect(nameOfTheme(patched, 0)).toBe("NEON"); // the fold ran
    expect(patched.isKitPopulated(0)).toBe(true); // base kit intact, not zeroed by a bad override
    expect([...patched.getKitBank(0)!]).toEqual([...rom(base).getKitBank(0)!]);
  });
});

test("Remove Override reverts the next construct to the base ROM (no romBytes)", () => {
  const base = blipToasterRom();
  withSystem("assets-remove.nes", base, (id) => {
    const rkit = stage(s, "assets-remove-drums.rkit", populatedBank(0x22));
    const id2 = fold(id, { overrides: [{ type: "kit", slot: 0, name: "DRUMS", path: rkit }] });
    expect(same(bootedImage(s, id2, base), base)).toBe(false); // the override changed the booted image

    const id3 = fold(id2, { overrides: [] });
    expect([...bootedImage(s, id3, base)]).toEqual([...base]);
  });
});

test("Duplicate boots the clone from the patched ROM, not the base one", () => {
  const base = blipToasterRom();
  withSystem("assets-duplicate.nes", base, (id) => {
    const src = fold(id, { settings: { theme: 11 } });
    const srcImage = bootedImage(s, src, base);
    expect(rom(srcImage).settings()!.theme).toBe(11);

    // The clone boots from the source's savestate, which was captured running the PATCHED ROM; booting it under the
    // base image would run that state against code and data it was never captured with.
    const dup = systems.duplicateSystem(src);
    if (dup == null) throw new Error("duplicateSystem answered null");
    expect(rom(bootedImage(s, dup, base)).settings()!.theme).toBe(11);
    expect([...bootedImage(s, dup, base)]).toEqual([...srcImage]);
  });
});
