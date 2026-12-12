// End-to-end for the `retroplug-cli risa-rom` verbs, each run as the real tool in a child of this test (a throw in the
// tool is a non-zero exit with its message on stderr), against a staged synthetic full-size image (./fixtures.js: a
// theme table, four CHR font banks and one base kit, with an idle loop). Every file-level assertion is the old case's;
// the two cases that booted the result construct it and render a block (the synthetic PRG runs nothing: the real boot
// of a patched release is rom-tool-release.test.ts). Moved from packages/retroplug/test-native/risa-rom-cli.test.ts
// (part 6d-1).
import { test, expect, bootSession, encodeWav } from "retroplug-cli";
import { app, cli, stage } from "./rig.js";
import { risaRomFull, withBootLoop } from "./fixtures.js";

const s = bootSession();
const { RisaRom, bankToModel, decodeThemeFromRom } = await app();

const dir = s.backend.configDir();
const at = (name: string): string => `${dir}/${name}`;
const jenc = (o: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(o));

/** The tool, which must exit 0; a failure names its stderr. */
async function tool(args: string[]): Promise<void> {
  const r = await cli(["risa-rom", ...args]);
  expect(r.status, `risa-rom ${args.join(" ")}: ${r.err}`).toBe(0);
}

/** The base image, staged as `name`. */
const copyRom = (name: string): string => stage(s, name, withBootLoop(risaRomFull()));

function writeSine(name: string, freq: number, frames = 6000): string {
  const pcm = new Float32Array(frames);
  for (let i = 0; i < frames; i++) pcm[i] = Math.sin((i / 44100) * 2 * Math.PI * freq) * Math.exp(-i / 3000);
  return stage(s, name, encodeWav(pcm, 44100, 1));
}

const read = (path: string): Uint8Array => {
  const bytes = s.backend.readFile(path);
  if (!bytes) throw new Error(`no ${path}`);
  return bytes;
};

/** Boot the file at `path` and render one block of it, which must give a frame; the system is removed. */
function bootsAndRenders(path: string): void {
  const id = s.project.systems.addSystem(path);
  if (id == null) throw new Error(`${path} did not boot`);
  try {
    s.audio.renderAudio(300);
    expect(s.backend.getFrame(id) != null).toBeTruthy();
  } finally {
    s.project.systems.removeSystem(id);
  }
}

test("risa-rom build-kit writes a bootable .rkit that import-kit places into a ROM", async () => {
  writeSine("rk-src.wav", 220);
  stage(s, "rk-spec.json", jenc({ name: "MYDR", build: [{ file: at("rk-src.wav"), name: "BD" }] }));

  await tool(["build-kit", at("rk-spec.json"), at("rk.rkit")]);
  const kit = read(at("rk.rkit"));
  expect(kit.length).toBe(0x2000); // a raw 8 KB bank, not a ROM
  expect(bankToModel(kit).name).toBe("MYDR");

  const rom = copyRom("rk.nes");
  await tool(["import-kit", rom, at("rk.rkit"), "0", "--out", rom]);
  const patched = RisaRom.fromBytes(read(rom));
  expect(patched.isKitPopulated(0)).toBe(true);
  expect(patched.kits().some((k: { slot: number; name: string }) => k.slot === 0 && k.name === "MYDR")).toBe(true);

  bootsAndRenders(rom);
});

test("risa-rom export-theme → import-theme round-trips a .rit", async () => {
  const base = copyRom("th-src.nes");
  const rom0 = RisaRom.fromBytes(read(base));
  const want = decodeThemeFromRom(rom0.getTheme(0)!.recordBytes, rom0.getTheme(0)!.nameBytes);

  await tool(["export-theme", base, "0", at("th.rit")]);
  const nes = copyRom("th.nes");
  await tool(["import-theme", nes, at("th.rit"), "5", "--out", nes]);

  const rom = RisaRom.fromBytes(read(nes));
  const got = decodeThemeFromRom(rom.getTheme(5)!.recordBytes, rom.getTheme(5)!.nameBytes);
  expect(got).toEqual(want); // theme 0 → .rit → theme 5, decoded identically
  expect([...read(base)]).toEqual([...rom0.bytes()]); // source ROM untouched
});

test("risa-rom export-font → import-font round-trips a .chr", async () => {
  const base = copyRom("ft-src.nes");
  const rom0 = RisaRom.fromBytes(read(base));
  const want = rom0.getChrFontSlot(0)!;

  await tool(["export-font", base, "0", at("ft.chr")]);
  expect(read(at("ft.chr")).length).toBe(0x2000);
  const nes = copyRom("ft.nes");
  await tool(["import-font", nes, at("ft.chr"), "1", "--out", nes]);

  expect([...RisaRom.fromBytes(read(nes)).getChrFontSlot(1)!]).toEqual([...want]);
});

test("risa-rom import-sample splices a sample into a kit, remove-sample empties a slot", async () => {
  // Start from a 1-sample kit in slot 0.
  writeSine("is-a.wav", 200);
  writeSine("is-b.wav", 500);
  stage(s, "is-spec.json", jenc({ name: "KT", build: [{ file: at("is-a.wav"), name: "AAA" }] }));
  await tool(["build-kit", at("is-spec.json"), at("is.rkit")]);
  const nes = copyRom("is.nes");
  await tool(["import-kit", nes, at("is.rkit"), "0", "--out", nes]);

  // import-sample lands in the first empty slot (1).
  await tool(["import-sample", nes, "0", at("is-b.wav"), "--name", "BBB", "--out", nes]);
  let model = bankToModel(RisaRom.fromBytes(read(nes)).getKitBank(0)!);
  expect(model.slots[0]?.name).toBe("AAA");
  expect(model.slots[1]?.name).toBe("BBB");

  // remove-sample empties slot 0; slot 1 stays put (index preserved).
  await tool(["remove-sample", nes, "0", "0", "--out", nes]);
  model = bankToModel(RisaRom.fromBytes(read(nes)).getKitBank(0)!);
  expect(model.slots[0]).toBe(null);
  expect(model.slots[1]?.name).toBe("BBB");
});

test("risa-rom patch realizes a mixed manifest (build kit + import theme + import font) and boots", async () => {
  const src = copyRom("pt-src.nes");
  writeSine("pt.wav", 300);
  // Seed a .rit + .chr by exporting from the base ROM.
  await tool(["export-theme", src, "0", at("pt.rit")]);
  await tool(["export-font", src, "0", at("pt.chr")]);
  const manifest = {
    kits: [{ slot: 1, name: "PT", build: [{ file: at("pt.wav"), name: "KIK" }] }],
    themes: [{ slot: 3, file: at("pt.rit") }],
    fonts: [{ slot: 2, file: at("pt.chr") }],
  };
  stage(s, "pt-manifest.json", jenc(manifest));

  const out = at("pt-out.nes");
  await tool(["patch", src, at("pt-manifest.json"), out]);
  const rom = RisaRom.fromBytes(read(out));
  expect(rom.kits().some((k: { slot: number; name: string }) => k.slot === 1 && k.name === "PT")).toBeTruthy();

  bootsAndRenders(out);
});
