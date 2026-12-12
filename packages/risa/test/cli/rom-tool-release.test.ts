// The `risa-rom` verbs whose result is booted, on the released 2.2.1 PAL ROM: each verb is the real tool spawned as a
// child of this test (a throw in the tool is a non-zero exit with its message on stderr), and the patched ROM is
// constructed and rendered for one block, which must give a frame. The same verbs' file-level cases, on a synthetic
// image, are rom-tool.test.ts's. Skips, counted, when the resources tree (`-- --resources <dir>`) holds no released
// ROM.
// Moved from packages/retroplug/test-native/risa-rom-cli.test.ts (part 6d-1), where the ROM was the snapshot's build.
import { test, expect, bootSession, encodeWav } from "retroplug-cli";
import { app, cli, releasedRom, stage } from "./rig.js";

const s = bootSession();
const { RisaRom, bankToModel } = await app();

const dir = s.backend.configDir();
const at = (name: string): string => `${dir}/${name}`;
const jenc = (o: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(o));

/** The tool, which must exit 0; a failure names its stderr. */
async function tool(args: string[]): Promise<void> {
  const r = await cli(["risa-rom", ...args]);
  expect(r.status, `risa-rom ${args.join(" ")}: ${r.err}`).toBe(0);
}

/** The released ROM, staged as `name`. */
const copyRom = (name: string): string => stage(s, name, releasedRom(s, "2.2.1"));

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
  console.log(`[risa-rom] build-kit -> .rkit (8KB) -> import-kit slot 0 (MYDR/BD); ROM boots`);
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
  console.log(`[risa-rom] patch: built kit 1 + theme 3 + font 2; patched ROM boots`);
});
