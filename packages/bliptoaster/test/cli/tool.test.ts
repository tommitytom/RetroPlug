// End-to-end for the `retroplug-cli bliptoaster-rom` verbs, each run as the real tool in a child of this test (a throw
// in the tool is exit 1 with its message on stderr), against the run's own ROM (`--roms`: the FME-7 banking build, 16
// kit banks, 16 baked themes, 4 CHR fonts). The kit-compiling verbs compile through BlipToaster's own kit format, so
// a run that put risa's pack on the pack path would prove the wrong format: those cases open with a guard against it.
// The index and help half holds the recorded row and text a user reads.
import { test, expect, bootSession, DirectGraph, encodeWav } from "retroplug-cli";
import { app, cli, cliHalf, envWithPackPath, packFile, packPathFolders, romBytes, romDir, stage, tool } from "./rig.js";

const s = bootSession();
const graph = new DirectGraph(s.backend, s.project.graph);
const { BlipToasterRom, bankToModel, isBankPopulated, decodeThemeFromRom } = await app();

const ROM_NAME = "bliptoaster.nes";
const ROM_PATH = `${romDir()}/${ROM_NAME}`;
const dir = s.backend.configDir();
const at = (name: string): string => `${dir}/${name}`;

const jenc = (o: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(o));

/** The tool, which must exit 0; a failure names its stderr. */
async function ok(args: string[]): Promise<string> {
  const r = await tool(args);
  expect(r.status, `bliptoaster-rom ${args.join(" ")}: ${r.err}`).toBe(0);
  return r.out;
}

/** The tool, which must exit 1 with `words` on stderr (the old throw and its message). */
async function fails(args: string[], words: string): Promise<void> {
  const r = await tool(args);
  expect(r.status, `bliptoaster-rom ${args.join(" ")} (stdout: ${r.out})`).toBe(1);
  expect(r.err.includes(words), `stderr names "${words}", got: ${r.err}`).toBe(true);
}

/** A kit compiled through the pack's own format: no risa pack folder (its last two segments `risa/<version>`) may be on
 *  the pack path, or the run proves risa's format and not BlipToaster's. */
function ownFormatOnly(): void {
  const risa = packPathFolders().filter((p) => {
    const parts = p.split(/[\\/]/).filter((x) => x !== "");
    return parts.length >= 2 && parts[parts.length - 2] === "risa";
  });
  expect(risa, "a risa pack folder is on RETROPLUG_PACK_PATH").toEqual([]);
}

function writeSine(name: string, freq: number, frames = 6000): string {
  const pcm = new Float32Array(frames);
  for (let i = 0; i < frames; i++) pcm[i] = Math.sin((i / 44100) * 2 * Math.PI * freq) * Math.exp(-i / 3000);
  return stage(s, name, encodeWav(pcm, 44100, 1));
}

/** A copy of the run's ROM staged as `name`, to patch in place. */
const copyRom = (name: string): string => stage(s, name, romBytes(s, ROM_NAME));

const read = (path: string): Uint8Array => {
  const bytes = s.backend.readFile(path);
  if (!bytes) throw new Error(`no ${path}`);
  return bytes;
};

/** The run's folder listing, to prove a refused verb wrote no file anywhere. */
const listing = (): string => s.backend.listDir(dir).slice().sort().join("\n");

test("bliptoaster-rom build-kit compiles a WAV into a populated 8 KB .rkit (no ROM needed)", async () => {
  ownFormatOnly();
  writeSine("tool-src.wav", 220);
  stage(s, "tool-spec.json", jenc({ name: "MYDR", build: [{ file: "tool-src.wav", name: "BD" }] }));

  await ok(["build-kit", at("tool-spec.json"), at("tool.rkit")]);
  const kit = read(at("tool.rkit"));
  expect(kit.length).toBe(0x2000); // a raw 8 KB bank, not a ROM
  expect(isBankPopulated(kit)).toBe(true);
  const model = bankToModel(kit);
  expect(model.name).toBe("MYDR");
  expect(model.slots[0]?.name).toBe("BD");
});

test("bliptoaster-rom import-kit replaces one bank and leaves the other 15 byte-identical; the ROM boots", async () => {
  ownFormatOnly();
  writeSine("tool-ik.wav", 300);
  stage(s, "tool-ik-spec.json", jenc({ name: "HATS", build: [{ file: "tool-ik.wav", name: "HH" }] }));
  await ok(["build-kit", at("tool-ik-spec.json"), at("tool-ik.rkit")]);

  // Every one of the 16 banks ships POPULATED (the cart bakes all 16 of its .rkit assets), so an import is a replace,
  // not a fill. It used to assume slot 3 was reserved and empty: true of an earlier build.
  const SLOT = 3;
  const base = BlipToasterRom.fromBytes(romBytes(s, ROM_NAME));
  expect(base.kitBankCapacity()).toBe(16);
  expect(base.kitCount()).toBe(16);
  const before = base.kits().find((k: { slot: number }) => k.slot === SLOT)!.name;
  expect(before === "HATS").toBe(false); // the baked kit must not already be the one we import

  const nes = copyRom("tool-ik.nes");
  await ok(["import-kit", nes, at("tool-ik.rkit"), String(SLOT), "--out", nes]);

  const rom = BlipToasterRom.fromBytes(read(nes));
  expect(rom.isKitPopulated(SLOT)).toBe(true);
  expect(rom.kits().find((k: { slot: number }) => k.slot === SLOT)!.name).toBe("HATS");
  // The splice is bank-local: every other bank still matches the source byte for byte.
  for (let i = 0; i < 16; i++) {
    if (i === SLOT) continue;
    expect([...rom.getKitBank(i)!]).toEqual([...base.getKitBank(i)!]);
  }
  expect([...read(ROM_PATH)]).toEqual([...base.bytes()]); // source untouched

  expect(graph.add({
    romPath: nes, platform: "nes", core: "mesen", embeddedRom: "", savPath: null, statePath: null,
  }, 40)).toBeTruthy();
  s.audio.renderAudio(300);
  expect(s.backend.getFrame(40) != null).toBeTruthy();
  expect(graph.remove(40)).toBeTruthy();
});

test("bliptoaster-rom import-sample splices into a kit, remove-sample empties a slot (index preserved)", async () => {
  ownFormatOnly();
  writeSine("tool-a.wav", 200);
  const b = writeSine("tool-b.wav", 500);
  stage(s, "tool-is-spec.json", jenc({ name: "KT", build: [{ file: "tool-a.wav", name: "AAA" }] }));
  await ok(["build-kit", at("tool-is-spec.json"), at("tool-is.rkit")]);
  const nes = copyRom("tool-is.nes");
  await ok(["import-kit", nes, at("tool-is.rkit"), "2", "--out", nes]);

  // import-sample lands in the first empty slot (1).
  await ok(["import-sample", nes, "2", b, "--name", "BBB", "--out", nes]);
  let model = bankToModel(BlipToasterRom.fromBytes(read(nes)).getKitBank(2)!);
  expect(model.slots[0]?.name).toBe("AAA");
  expect(model.slots[1]?.name).toBe("BBB");

  // remove-sample empties slot 0; slot 1 stays put (index preserved).
  await ok(["remove-sample", nes, "2", "0", "--out", nes]);
  model = bankToModel(BlipToasterRom.fromBytes(read(nes)).getKitBank(2)!);
  expect(model.slots[0]).toBe(null);
  expect(model.slots[1]?.name).toBe("BBB");
});

// The real-artifact guard for the asset TABLES. The synthetic fixtures can only prove the reader matches what they
// themselves bake, and for a while both baked the wrong theme layout, so the count read as 1 with the suite green.
// Asserting the shipped ROM's own names is what catches a drift between the two repos: the table's stride, its
// length, or a build that reshuffles it.
test("the real ROM's baked tables read in full: 16 named themes, 4 fonts, 16 kit banks", async () => {
  const rom = BlipToasterRom.fromBytes(romBytes(s, ROM_NAME));

  expect(rom.themeCount).toBe(16);
  expect(rom.themes().map((t: { theme: { name: string } }) => t.theme.name.trim())).toEqual([
    "DFLT", "DARK", "NEON", "LITE", "CRT", "ICE", "FIRE", "GB",
    "AQUA", "MONO", "PLSM", "MTRX", "FOG", "SUN", "MOON", "AMBR",
  ]);
  expect(rom.chrFontSlotCount).toBe(4);
  expect(rom.kitBankCapacity()).toBe(16);
  // Every entry decodes to in-range palette roles: the stride lands on records, not on adjacent RODATA.
  for (const { theme } of rom.themes()) {
    for (const role of ["bg", "normal", "shaded", "alternate", "status", "cursor", "selection"] as const) {
      expect(parseInt(theme[role].slice(2), 16) <= 0x3f).toBe(true);
    }
  }
  // And `info` reports the same thing, since that is the surface a user reads.
  const out = await ok(["info", ROM_PATH]);
  expect(out.includes("themes: 16"), `info prints the themes line, got: ${out}`).toBe(true);
  expect(out.includes("kits: 16 populated / 16 banks"), `info prints the kits line, got: ${out}`).toBe(true);
});

test("bliptoaster-rom export-theme → import-theme round-trips a .rit; export-font → import-font a .chr", async () => {
  const rom0 = BlipToasterRom.fromBytes(romBytes(s, ROM_NAME));
  // A HIGH theme index on purpose: slot 0 is the one entry risa's split layout happened to read correctly, so a
  // slot-0-only round-trip passes against the broken reader too.
  const SLOT = 11;
  const wantTheme = decodeThemeFromRom(rom0.getTheme(SLOT)!.recordBytes, rom0.getTheme(SLOT)!.nameBytes);
  expect(wantTheme.name.trim()).toBe("MTRX");
  const wantFont = rom0.getChrFontSlot(3)!; // likewise the LAST font bank, not bank 0

  await ok(["export-theme", ROM_PATH, String(SLOT), at("tool.rit")]);
  await ok(["export-font", ROM_PATH, "3", at("tool.chr")]);
  expect(read(at("tool.chr")).length).toBe(0x2000);

  const nes = copyRom("tool-tf.nes");
  await ok(["import-theme", nes, at("tool.rit"), String(SLOT), "--out", nes]);
  await ok(["import-font", nes, at("tool.chr"), "3", "--out", nes]);

  const rom = BlipToasterRom.fromBytes(read(nes));
  expect(decodeThemeFromRom(rom.getTheme(SLOT)!.recordBytes, rom.getTheme(SLOT)!.nameBytes)).toEqual(wantTheme);
  expect([...rom.getChrFontSlot(3)!]).toEqual([...wantFont]);
  // Re-importing the same bytes is a no-op, so the whole file must still match the source byte for byte: which also
  // proves the splice addressed entry 11 and not something adjacent.
  expect([...read(nes)]).toEqual([...rom0.bytes()]);
  expect([...read(ROM_PATH)]).toEqual([...rom0.bytes()]); // source ROM untouched
});

const SETTINGS_NAME =
  "bliptoaster-rom settings prints the real ROM's block, patches named fields, and rejects a bad value";
test(SETTINGS_NAME, async () => {
  const base = BlipToasterRom.fromBytes(romBytes(s, ROM_NAME));
  expect(base.hasSettings).toBe(true);
  // A shipped ROM is at its power-on defaults: that is what "baked settings" means out of the build. Two of them are
  // not zero: `ppu` (the screen draws unless someone bakes the dark boot) and, since 2026-09-14, `font`: the cart bakes
  // font01-risa as its typeface and applies it in main() over the CHR bank crt0.s maps at reset. So "the ROM boots on
  // bank 0" and "the ROM's baked default font is 0" are no longer the same statement, and only the second one is this
  // block's business.
  expect(base.settings()).toEqual({ baseChannel: 0, ppu: true, velCurve: false, theme: 0, font: 1 });

  // No flags: read-only. It must not write the ROM it is inspecting.
  const nes = copyRom("tool-set.nes");
  const listed = listing();
  const printed = await ok(["settings", nes]);
  expect(printed.length).toBeGreaterThan(0);
  expect([...read(nes)]).toEqual([...base.bytes()]);
  expect(listing()).toBe(listed);

  await ok(["settings", nes, "--theme", "11", "--font", "2", "--base-channel", "4", "--ppu", "off", "--curve", "log"]);
  const after = BlipToasterRom.fromBytes(read(nes));
  expect(after.settings()).toEqual({ baseChannel: 3, ppu: false, velCurve: true, theme: 11, font: 2 });
  // Only the block moved: the assets are byte-identical, so this cannot have disturbed a kit or the theme table.
  expect(after.themes().map((t: { theme: { name: string } }) => t.theme.name))
    .toEqual(base.themes().map((t: { theme: { name: string } }) => t.theme.name));
  for (let i = 0; i < 16; i++) expect([...after.getKitBank(i)!]).toEqual([...base.getKitBank(i)!]);

  // A value out of range fails rather than clamping: a CLI typo must not quietly bake something else.
  const patched = listing();
  await fails(["settings", nes, "--theme", "16"], "--theme must be 0-15");
  await fails(["settings", nes, "--curve", "sharp"], "--curve must be linear|log");
  // The two spellings of the screen byte disagree by design, so asking for both is refused rather than resolved.
  await fails(["settings", nes, "--ppu", "on", "--mode1", "on"], "--ppu and --mode1 set the same byte");
  expect([...read(nes)]).toEqual([...after.bytes()]); // and wrote nothing
  expect(listing()).toBe(patched);

  // --mode1 still works, writing the INVERSE: `--mode1 off` is the dark-boot flag's old "off", which is the screen
  // drawing, so it must land the same byte `--ppu on` does.
  await ok(["settings", nes, "--mode1", "off"]);
  expect(BlipToasterRom.fromBytes(read(nes)).settings()!.ppu).toBe(true);
});

test("a settings-patched ROM boots, and the core comes up in the theme the block names", async () => {
  const nes = copyRom("tool-setboot.nes");
  await ok(["settings", nes, "--theme", "11"]); // MTRX: bg $0F, text $2A

  expect(graph.add({
    romPath: nes, platform: "nes", core: "mesen", embeddedRom: "", savPath: null, statePath: null,
  }, 44)).toBeTruthy();
  s.audio.renderAudio(1000); // ~1 s: past the ROM's boot, so the palette has been written
  // The proof that the byte reached the hardware, not just the file: $3F00/$3F01 hold theme 11's two roles.
  const pal = s.backend.getPpuState(44).paletteRam;
  expect(pal[0]).toBe(0x0f);
  expect(pal[1]).toBe(0x2a);
  expect(graph.remove(44)).toBeTruthy(); // renderAudio drives EVERY live system
});

// The run's ROM is a real artifact, so it is the honest base for the capability probe once its two newest bytes are put
// back to what a build predating them leaves.
test("a ROM predating the screen fields is reported as not reading them, and refuses a write", async () => {
  // The specimen is the REAL ROM with the theme and font bytes put back to the reserved 0xFF an older build leaves
  // there: derived rather than found, because the staged ROM is kept current and so is never itself old. Only those two
  // bytes move, so everything else about it is a genuine cart.
  const bytes = romBytes(s, ROM_NAME).slice();
  let found = -1;
  for (let i = 0x10; i + 16 <= bytes.length && found < 0; i++) {
    if (bytes[i] === 0xa5 && bytes[i + 1] === 0x5a && bytes[i + 2] === 0x53 && bytes[i + 3] === 0x45
      && bytes[i + 4] === 0x54 && bytes[i + 5] === 0x54) found = i;
  }
  expect(found, "settings block found in the staged ROM").toBeGreaterThan(0);
  bytes.fill(0xff, found + 11, found + 13); // +11 theme, +12 font: as a build predating both fields leaves them

  const rom = BlipToasterRom.fromBytes(bytes);
  expect(rom.hasSettings).toBe(true); // the block is there: the fields it shipped with DO work on this cart
  expect(rom.settingSupported("baseChannel")).toBe(true);
  expect(rom.settingSupported("theme")).toBe(false);
  expect(rom.settingSupported("font")).toBe(false);

  // Writing one of them would "succeed" and change nothing about how the cart boots, which is the failure the bug
  // report described. Refuse instead, and leave the file alone.
  const nes = stage(s, "tool-old.nes", rom.bytes());
  const before = read(nes).slice();
  const listed = listing();
  await fails(["settings", nes, "--font", "2"], "predates the baked font setting");
  await fails(["settings", nes, "--theme", "11"], "predates the baked theme setting");
  expect([...read(nes)]).toEqual([...before]);
  expect(listing()).toBe(listed);
  // A field the block shipped with still writes on the same cart: an old ROM is not cut off from the rest.
  await ok(["settings", nes, "--base-channel", "4"]);
  expect(BlipToasterRom.fromBytes(read(nes)).settings()!.baseChannel).toBe(3);
});

// The font's other half. The theme leg above reads palette RAM, but nothing exposes which CHR bank is MAPPED (no
// readMemory region follows the window, and FME-7's $8000/$A000 writes are not in Mesen's event log), so the ROM's own
// g_fontIdx was as far as the consumer's suite could go, and that only says the ROM took the setting. The rendered
// FRAME is the missing evidence: two ROMs identical but for the font byte must not draw the same pixels.
// Tear the core down once its frame is read: renderAudio drives EVERY system still live in this process, so a system
// left behind is emulated again by each later case. The pixels are copied out first, so the frame outlives the core.
function frameOf(rom: string, id: number): Uint8Array {
  expect(graph.add({
    romPath: rom, platform: "nes", core: "mesen", embeddedRom: "", savPath: null, statePath: null,
  }, id)).toBeTruthy();
  s.audio.renderAudio(2000); // ~2 s: past boot and the first drawn page
  const frame = s.backend.getFrame(id);
  expect(frame != null && frame.published).toBeTruthy();
  const pixels = new Uint8Array(frame!.pixels);
  expect(graph.remove(id)).toBeTruthy();
  return pixels;
}

test("the baked font byte reaches the screen: two ROMs differing only in it render different pixels", async () => {
  const a = copyRom("tool-font0.nes");
  const b = copyRom("tool-font2.nes");
  await ok(["settings", a, "--font", "0"]);
  await ok(["settings", b, "--font", "2"]);
  // The two images differ in exactly one byte, so any pixel difference below is the font and nothing else.
  const ra = read(a);
  const rb = read(b);
  let romDiff = 0;
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) romDiff++;
  expect(romDiff).toBe(1);

  const pa = frameOf(a, 60);
  const pb = frameOf(b, 61);
  expect(pa.length).toBe(pb.length);
  let pixDiff = 0;
  for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) pixDiff++;
  expect(pixDiff).toBeGreaterThan(0);
});

test("bliptoaster-rom patch realizes a mixed manifest (build kit + import theme + font) and boots", async () => {
  ownFormatOnly();
  writeSine("tool-pt.wav", 300);
  await ok(["export-theme", ROM_PATH, "0", at("tool-pt.rit")]);
  await ok(["export-font", ROM_PATH, "0", at("tool-pt.chr")]);
  const manifest = {
    kits: [{ slot: 4, name: "PT", build: [{ file: "tool-pt.wav", name: "KIK" }] }],
    themes: [{ slot: 0, file: "tool-pt.rit" }],
    fonts: [{ slot: 0, file: "tool-pt.chr" }],
  };
  stage(s, "tool-pt-manifest.json", jenc(manifest));

  const src = copyRom("tool-pt-src.nes");
  await ok(["patch", src, at("tool-pt-manifest.json"), at("tool-pt-out.nes")]);
  const rom = BlipToasterRom.fromBytes(read(at("tool-pt-out.nes")));
  expect(rom.kits().some((k: { slot: number; name: string }) => k.slot === 4 && k.name === "PT")).toBeTruthy();

  expect(graph.add({
    romPath: at("tool-pt-out.nes"), platform: "nes", core: "mesen", embeddedRom: "", savPath: null, statePath: null,
  }, 41)).toBeTruthy();
  s.audio.renderAudio(300);
  expect(s.backend.getFrame(41) != null).toBeTruthy();
  expect(graph.remove(41)).toBeTruthy();
});

// What the index and the help show once the pack loads: the recorded row and text, both in the binary's own words.
const recorded = packFile(s, "test/cli/recorded-help.json");

test("bliptoaster-rom is a command once the pack loads, and --help lists its recorded row", async () => {
  const r = await cli(["--help"]);
  expect(r.status, `--help: ${r.err}`).toBe(0);
  expect(r.out.split("\n").includes(recorded.indexRow), `--help lists the recorded row, got: ${r.out}`).toBe(true);
  // ...and the tool's own help is the text a user reads.
  const help = await tool(["--help"]);
  expect(help.status, `bliptoaster-rom --help: ${help.err}`).toBe(0);
  expect(help.out.includes(recorded.help.split("\n")[0])).toBe(true);
});

test("bliptoaster-rom is absent from --help when its pack folder is not on the path", async () => {
  const others = packPathFolders().filter((p) => !p.split(/[\\/]/).some((part) => part === "bliptoaster"));
  const r = await cli(["--help"], envWithPackPath(others));
  expect(r.status, `--help: ${r.err}`).toBe(0);
  expect(r.out.includes("bliptoaster-rom"), `--help lists the tool without its pack, got: ${r.out}`).toBe(false);
});

test("the tool's summary and help are the recorded ones", async () => {
  const { blipToasterRomTool } = await cliHalf();
  expect(blipToasterRomTool.name).toBe("bliptoaster-rom");
  expect(blipToasterRomTool.summary).toBe(recorded.summary);
  expect(blipToasterRomTool.help).toBe(recorded.help);
});
