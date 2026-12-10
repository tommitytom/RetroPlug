// The cart's half of what RetroPlug's `rolesForRom`, `store-role-union` and `registry` tests hold on test-local roles:
// which roles a BlipToaster ROM boots with, and which build its `bliptoaster` role derives from the image. The ROMs
// are the run's (`--roms`); the synthetic images are staged in the file's config folder, since a real ROM cannot
// stand in where the mapper is the subject (its SIG tag outranks its mapper). Mesen logs "Game has crashed" for a
// synthetic image: expected, nothing here runs one.
import { test, expect, bootSession } from "retroplug-cli";
import { romBytes, stage } from "./rig.js";
import { blipToasterRom, loadableNesRom } from "./fixtures.js";

const s = bootSession();

type RoleView = { kind: string; config: unknown };

/** The roles system `id` carries, as `view()` reports them. */
function rolesOf(id: number): RoleView[] {
  return s.project.systems.view().find((v) => v.id === id)?.roles ?? [];
}

/** The `chip` the system's `bliptoaster` role carries, or undefined when it has none. */
function chipOf(id: number): string | undefined {
  return (rolesOf(id).find((r) => r.kind === "bliptoaster")?.config as { chip?: string } | undefined)?.chip;
}

/** The fixture ROM with its iNES mapper number rewritten (FME-7, 69, is the pair a label has to separate). */
function withMapper(rom: Uint8Array, mapper: number): Uint8Array {
  const b = rom.slice();
  b[6] = (b[6] & 0x0f) | ((mapper & 0x0f) << 4);
  b[7] = (b[7] & 0x0f) | (mapper & 0xf0);
  return b;
}

/** Write the NUL-terminated on-screen chip label where the cart's RODATA carries it. */
function withLabel(rom: Uint8Array, label: string, at = 0x2f00): Uint8Array {
  const b = rom.slice();
  for (let i = 0; i < label.length; i++) b[at + i] = label.charCodeAt(i);
  b[at + label.length] = 0;
  return b;
}

/** A BlipToaster ROM fixture with its iNES mapper rewritten (85 = VRC7, 24 = VRC6, 0 = base). */
function blipToasterWithMapper(mapper: number): Uint8Array {
  const rom = blipToasterRom();
  rom[6] = (rom[6] & 0x0f) | ((mapper & 0x0f) << 4);
  rom[7] = (rom[7] & 0x0f) | (mapper & 0xf0);
  return rom;
}

/** `rom` staged as `name`, loaded as a plain ROM, its `bliptoaster` chip read, and the system removed again. */
function loadedChip(name: string, rom: Uint8Array): { chip: string | undefined; kinds: string[] } {
  const id = s.project.systems.addSystem(stage(s, name, rom));
  if (id == null) throw new Error(`${name} did not load`);
  try {
    return { chip: chipOf(id), kinds: rolesOf(id).map((r) => r.kind) };
  } finally {
    s.project.systems.removeSystem(id);
  }
}

/** `rom` staged as `name`, adopted with `roles` (what a saved project holds), its chip read, and the system removed. */
function adoptedChip(name: string, rom: Uint8Array, roles: { kind: string; config: Record<string, unknown> }[]) {
  const id = s.project.systems.adopt({ core: "mesen", romPath: stage(s, name, rom), roles });
  if (id == null) throw new Error(`${name} was not adopted`);
  try {
    return { id, view: rolesOf(id), chip: chipOf(id) };
  } finally {
    s.project.systems.removeSystem(id);
  }
}

const bare = (): { kind: string; config: Record<string, unknown> }[] => [
  { kind: "mesen", config: {} },
  { kind: "bliptoaster", config: {} },
];

test("the BlipToaster cart boots on the NES with BlipToaster's roles, after Mesen's and the N8's", () => {
  const loaded = s.project.systems.loadRom(stage(s, "bliptoaster.nes", romBytes(s, "bliptoaster.nes")));
  if (loaded === null || !("system" in loaded)) {
    throw new Error(`bliptoaster.nes did not load: ${JSON.stringify(loaded)}`);
  }
  try {
    const view = s.project.systems.view().find((v) => v.id === loaded.system);
    if (!view) throw new Error(`no system ${loaded.system} in the view`);
    s.audio.renderAudio(200);
    const kinds = view.roles.map((r) => r.kind);
    expect(view.platform).toBe("nes");
    expect(view.core).toBe("mesen");
    expect(kinds.includes("bliptoaster")).toBe(true);
    expect(kinds.includes("bliptoaster-assets")).toBe(true);
    expect(kinds).toEqual(["mesen", "nes-n8-midi", "bliptoaster", "bliptoaster-assets"]);
  } finally {
    s.project.systems.removeSystem(loaded.system);
  }
});

test("a ROM's bliptoaster role carries the build its SIG tag, its label or its mapper names", () => {
  // The provider only marks the cart (it writes no chip, so there is one writer); which build it is belongs to the
  // role's deriveConfig, which the load asks with as deep a read as it needs (the label case reads past the header).
  expect(loadedChip("s5b-label.nes", withLabel(withMapper(blipToasterRom(), 69), "S5B")).chip).toBe("s5b");
  expect(loadedChip("vrc7.nes", withMapper(blipToasterRom(), 85)).chip).toBe("vrc7");
  expect(loadedChip("vrc6.nes", withMapper(blipToasterRom(), 24)).chip).toBe("vrc6");
  expect(loadedChip("base.nes", blipToasterRom()).chip).toBe("2a03");
  // a non-BlipToaster NES ROM gets no such role at all
  expect(loadedChip("plain.nes", loadableNesRom()).kinds.includes("bliptoaster")).toBe(false);

  // The six real builds, each by its own tag.
  for (const [name, chip] of [
    ["bliptoaster.nes", "2a03"],
    ["bliptoaster-vrc6.nes", "vrc6"],
    ["bliptoaster-vrc7.nes", "vrc7"],
    ["bliptoaster-s5b.nes", "s5b"],
    ["bliptoaster-n163.nes", "n163"],
    ["bliptoaster-mmc5.nes", "mmc5"],
  ] as const) {
    expect(loadedChip(name, romBytes(s, name)).chip, name).toBe(chip);
  }

  // The real S5B ROM with its SIG chip tag (marker + 14, 4 bytes) erased still gives s5b, through its label.
  const noTag = romBytes(s, "bliptoaster-s5b.nes").slice();
  for (let i = 0; i < 4; i++) noTag[0x10 + 14 + i] = 0xff;
  expect(loadedChip("s5b-notag.nes", noTag).chip).toBe("s5b");
});

// --- derived facts vs stored configuration -------------------------------------------------------
//
// The union rule (a stored role is never touched) protects configuration. It must not protect a field that is a fact
// about the ROM file, because then a project can outlive the truth. That is the case for `bliptoaster.chip`, which
// says which expansion build the ROM is and decides the entire DAW parameter map: a project written before the field
// existed stores no chip, and reading it as the 2A03 default silently hides every VRC7 / VRC6 / N163 / MMC5 lane.

test("a project saved before `chip` existed re-derives it from the ROM", () => {
  // Exactly what a pre-field project holds: the role, with an empty config.
  const got = adoptedChip("bt.nes", blipToasterWithMapper(85), bare());
  expect(got.chip).toBe("vrc7");
});

test("a stale `chip` is corrected when the ROM at that path is a different build", () => {
  const got = adoptedChip("bt.nes", blipToasterWithMapper(24), [
    { kind: "mesen", config: {} },
    { kind: "bliptoaster", config: { chip: "vrc7" } }, // the ROM was swapped since this was written
  ]);
  expect(got.chip).toBe("vrc6");
});

// The two mapper-69 builds are the case the mapper alone cannot serve. Both routes to the answer have to survive the
// tiered read: a current ROM declares its build in the SIG block (inside the short prefix), an older one only in the
// on-screen label (which costs the deep read).
test("both mapper-69 builds resolve through the store, tagged or not", () => {
  const withSigChip = (mapper: number, tag: string): Uint8Array => {
    const rom = blipToasterWithMapper(mapper);
    for (let i = 0; i < 4; i++) rom[0x10 + 14 + i] = i < tag.length ? tag.charCodeAt(i) : 0;
    return rom;
  };
  const labelled = (mapper: number, label: string): Uint8Array => {
    const rom = blipToasterWithMapper(mapper);
    for (let i = 0; i < label.length; i++) rom[0x2f00 + i] = label.charCodeAt(i);
    rom[0x2f00 + label.length] = 0;
    return rom;
  };
  const adopt = (name: string, rom: Uint8Array): string | undefined => adoptedChip(name, rom, bare()).chip;

  expect(adopt("sig-s5b.nes", withSigChip(69, "S5B"))).toBe("s5b");
  expect(adopt("sig-2a03.nes", withSigChip(69, "2A03"))).toBe("2a03");
  expect(adopt("label-s5b.nes", labelled(69, "S5B"))).toBe("s5b"); // pre-tag ROM, found by the deep read
  expect(adopt("label-2a03.nes", labelled(69, "2A03"))).toBe("2a03");
  expect(adopt("neither.nes", blipToasterWithMapper(69))).toBe("2a03"); // neither: the subset that can't be wrong
});

test("re-deriving the chip leaves the rest of that role's config alone", () => {
  const got = adoptedChip("bt.nes", blipToasterWithMapper(85), [
    { kind: "mesen", config: {} },
    { kind: "bliptoaster", config: { chip: "2a03", keepMe: 7 } },
    { kind: "bliptoaster-assets", config: { overrides: [{ type: "kit", slot: 3 }] } },
  ]);
  expect((got.view.find((r) => r.kind === "bliptoaster")!.config as { keepMe?: number }).keepMe).toBe(7);
  expect(got.chip).toBe("vrc7");
  // ...and a sibling role's stored config is untouched: this is not a general re-derive
  const assets = got.view.find((r) => r.kind === "bliptoaster-assets")!.config as { overrides: unknown[] };
  expect(assets.overrides.length).toBe(1);
});
