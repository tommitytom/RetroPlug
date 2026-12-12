// The risa-assets role: non-destructive theme/font/kit ROM overrides stored in the project and folded into the base ROM
// at construct. Proven through the session's own store (setRoleConfig + reset, the path the menu takes) and the image
// the core then booted: the base .nes on disk is never written, and the booted PRG + CHR carry the fold. Byte-level
// correctness of the patch is rom.test.ts. The images are staged synthetic ones (./fixtures.js, with an idle loop).
// Moved from packages/retroplug/test/systems/risa-assets.test.ts (part 6d-1), where a mock backend's last boot was
// read; here the booted image is read back from the core.
import { test, expect, bootSession } from "retroplug-cli";
import { app, bootedImage, stage } from "./rig.js";
import { risaRomFull, withBootLoop } from "./fixtures.js";

const s = bootSession();
const { RisaRom, decodeThemeFromRom, RISA_ASSETS_ROLE } = await app();
const systems = s.project.systems;

const THEME_NEON = {
  name: "NEON",
  bg: "0x0D", normal: "0x30", shaded: "0x10", alternate: "0x20", status: "0x05", cursor: "0x15", selection: "0x25",
};

/** The full-size synthetic image a case boots: the fixture and its idle loop. */
const baseImage = (): Uint8Array => withBootLoop(risaRomFull());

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
  if (!systems.setRoleConfig(id, "risa-assets", config)) throw new Error("setRoleConfig refused");
  const next = systems.reset(id);
  if (next == null) throw new Error("reset failed");
  return next;
}

/** What the role's construct hook hands the core for the ROM at `path` under `config`: the spec the core would be
 *  given, with the role asked as the store asks it (a host that reads files off the backend). */
function constructSpec(path: string, config: Record<string, unknown>): { romBytes?: Uint8Array } {
  const spec = { romPath: path };
  const host = { files: { readFile: (p: string) => s.backend.readFile(p) } };
  return RISA_ASSETS_ROLE.onConstruct!(spec as any, host as any, config) as { romBytes?: Uint8Array };
}

const rom = (image: Uint8Array) => RisaRom.fromBytes(image);
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

test("a risa system attaches an empty risa-assets role and constructs with no romBytes", () => {
  const file = baseImage();
  withSystem("assets-empty.nes", file, (id, path) => {
    // No overrides: construct hands the core no romBytes at all, not a copy equal to the base.
    expect(constructSpec(path, {}).romBytes).toBe(undefined);
    expect(constructSpec(path, { overrides: [] }).romBytes).toBe(undefined);
    const view = systems.view().find((v) => v.id === id)!;
    expect(view.roles.map((r) => r.kind).includes("risa-assets")).toBeTruthy();
    // No overrides: the core booted the file itself, so the image it runs equals the file.
    expect([...bootedImage(s, id, file)]).toEqual([...file]);
  });
});

test("a theme override is stored INLINE (no path) and applied to the effective ROM", () => {
  const base = baseImage();
  withSystem("assets-theme.nes", base, (id, path) => {
    const override = { type: "theme", slot: 2, name: "NEON", theme: THEME_NEON };
    const id2 = fold(id, { overrides: [override] });

    expect((override as Record<string, unknown>).path).toBe(undefined); // inline: no file link
    const patched = rom(bootedImage(s, id2, base));
    const back = decodeThemeFromRom(patched.getTheme(2)!.recordBytes, patched.getTheme(2)!.nameBytes);
    expect(back.name).toBe("NEON");
    expect(back.bg).toBe("0x0D");
    expect(back.selection).toBe("0x25");
    expect([...s.backend.readFile(path)!]).toEqual([...base]); // on-disk .nes untouched
  });
});

test("a font override LINKS a .chr file by path and applies it to the effective ROM", () => {
  const base = baseImage();
  withSystem("assets-font.nes", base, (id, path) => {
    const bank = new Uint8Array(0x2000).fill(0x5a);
    const chr = stage(s, "assets-new.chr", bank);
    const id2 = fold(id, { overrides: [{ type: "font", slot: 1, name: "new", path: chr }] });

    const patched = rom(bootedImage(s, id2, base));
    expect([...patched.getChrFontSlot(1)!]).toEqual([...bank]);
    expect([...s.backend.readFile(path)!]).toEqual([...base]);
  });
});

test("a wrong-size .chr font override is skipped (leaves the ROM unpatched)", () => {
  const base = baseImage();
  withSystem("assets-font-bad.nes", base, (id) => {
    const bad = stage(s, "assets-bad.chr", new Uint8Array(0x1000)); // half a bank: rejected by applyOne
    const id2 = fold(id, { overrides: [{ type: "font", slot: 0, name: "bad", path: bad }] });

    // The one override was skipped, so the booted image is the base: the font slot keeps the base pattern.
    const slot0 = rom(bootedImage(s, id2, base)).getChrFontSlot(0)!;
    expect(slot0[0]).toBe(0); // base slot-0 pattern byte (s*13+0 = 0), not 0x00-filled by a bad override
    expect([...slot0]).toEqual([...rom(base).getChrFontSlot(0)!]);
  });
});

test("a kit override LINKS a .rkit bank by path and splices it (bank + mirror) into the effective ROM", () => {
  const base = baseImage();
  withSystem("assets-kit.nes", base, (id, path) => {
    // A real populated 8 KB DMC bank: the fixture's own slot-0 "TEST" kit (what Export would produce).
    const bank = rom(base).getKitBank(0)!;
    const rkit = stage(s, "assets-drums.rkit", bank);
    const id2 = fold(id, { overrides: [{ type: "kit", slot: 5, name: "DRUMS", path: rkit }] });

    const patched = rom(bootedImage(s, id2, base));
    expect([...patched.getKitBank(5)!]).toEqual([...bank]); // bank spliced verbatim
    expect(patched.isKitPopulated(5)).toBe(true);
    // mirror consistent: a re-parse lists it
    expect(patched.kits().some((k: { slot: number }) => k.slot === 5)).toBe(true);
    expect([...s.backend.readFile(path)!]).toEqual([...base]); // on-disk .nes untouched
  });
});

test("an erase kit override empties the base kit slot in the effective ROM", () => {
  const base = baseImage();
  withSystem("assets-erase.nes", base, (id, path) => {
    expect(rom(base).isKitPopulated(0)).toBe(true); // the fixture has a base kit in slot 0

    const id2 = fold(id, { overrides: [{ type: "kit", slot: 0, name: "", erase: true }] });

    expect(rom(bootedImage(s, id2, base)).isKitPopulated(0)).toBe(false); // cleared, not linked
    expect([...s.backend.readFile(path)!]).toEqual([...base]);
  });
});

test("a wrong-size .rkit kit override is skipped (leaves the base kit intact)", () => {
  const base = baseImage();
  withSystem("assets-kit-bad.nes", base, (id) => {
    const bad = stage(s, "assets-bad.rkit", new Uint8Array(0x1000)); // half a bank: rejected by applyOne
    const id2 = fold(id, { overrides: [{ type: "kit", slot: 0, name: "bad", path: bad }] });

    // base kit intact, not zeroed by a bad override
    expect(rom(bootedImage(s, id2, base)).isKitPopulated(0)).toBe(true);
  });
});

test("Remove Override reverts the next construct to the base ROM (no romBytes)", () => {
  const base = baseImage();
  withSystem("assets-remove.nes", base, (id, path) => {
    const pinned = { overrides: [{ type: "theme", slot: 0, name: "NEON", theme: THEME_NEON }] };
    expect(constructSpec(path, pinned).romBytes != null).toBe(true); // the override hands the core patched bytes
    const id2 = fold(id, pinned);
    expect(same(bootedImage(s, id2, base), base)).toBe(false); // the override changed what boots

    expect(constructSpec(path, { overrides: [] }).romBytes).toBe(undefined); // removed: no romBytes again
    const id3 = fold(id2, { overrides: [] });
    expect([...bootedImage(s, id3, base)]).toEqual([...base]); // nothing pinned: the base image boots
  });
});
