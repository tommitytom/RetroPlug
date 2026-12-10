// BlipToaster's ROM-asset override path on a real Mesen core (kits, fonts, themes), end to end: the ROM the run is
// given is detected by the shipped detector, a patch folded in memory boots, the baked theme reaches the PPU palette,
// and the multi-kit bank switch and a .rkit override play. RetroPlug runs this on its committed
// resources/roms/bliptoaster.nes, the cart's repo on its own build (`--roms`): every build banks, and the base one is
// the FME-7 build (mapper 69) with kit banking alone and no expansion audio, which the multi-kit cases ask for.
import { test, expect, bootSession, DirectGraph, Timeline, renderTimeline } from "retroplug-cli";
import { app, bootedImage, romBytes, romDir, stage } from "./rig.js";

const s = bootSession();
const graph = new DirectGraph(s.backend, s.project.graph);
const { BlipToasterRom, blipToasterInfo, isBlipToasterRomHeader, BLIPTOASTER_MARKER } = await app();

const ROM_NAME = "bliptoaster.nes";
const ROM_PATH = `${romDir()}/${ROM_NAME}`;
const KIT_MAGIC_ADDR = 0xdf40; // $C000 + $1F40: the risa-kit present marker in the bank mapped at $C000
const CC_STATUS_CH5 = 0xb4; // Control Change, MIDI channel 5 (the DMC channel)
const CC_DMC_BANK = 14;
const CC_DMC_LOOP = 4;

/** What a BlipToaster ROM carries on disk, to hold it untouched after a case folded patches in memory. */
const onDisk = (): number[] => [...romBytes(s, ROM_NAME)];

// REGRESSION GUARD. The vendored ROM and the detection marker drifted apart once already: resources/roms was last
// refreshed while the marker was still "EVERMIDI", the marker later became "evermidi-n8", and nothing noticed that the
// committed ROM had stopped being recognised. Assert the shipped bytes against the shipped detector so re-vendoring a
// mismatched build fails here instead of silently dropping the asset menu.
test("the ROM the run is given is detected, and its role set is attached", () => {
  expect(s.backend.fileExists(ROM_PATH)).toBeTruthy(); // given, so never a skip

  const bytes = romBytes(s, ROM_NAME);
  const rom = BlipToasterRom.fromBytes(bytes);
  expect(rom.isBlipToaster).toBe(true);

  const header = bytes.subarray(0, 0x150);
  expect(isBlipToasterRomHeader(header)).toBe(true);
  const info = blipToasterInfo(header)!;
  expect(info != null).toBeTruthy();
  expect(BLIPTOASTER_MARKER).toBe("bliptoaster");

  // ...and the role set the load attaches: the marker role and the asset role, beside Mesen's.
  const id = s.project.systems.addSystem(stage(s, ROM_NAME, bytes));
  if (id == null) throw new Error("addSystem failed");
  try {
    const kinds = s.project.systems.view().find((v) => v.id === id)!.roles.map((r) => r.kind);
    expect(kinds.includes("bliptoaster")).toBe(true);
    expect(kinds.includes("bliptoaster-assets")).toBe(true);
  } finally {
    s.project.systems.removeSystem(id);
  }
});

test("a kit + font patched into the ROM in memory boots (the on-disk .nes is untouched)", () => {
  const base = romBytes(s, ROM_NAME);
  const rom = BlipToasterRom.fromBytes(base);
  expect(rom.isBlipToaster).toBeTruthy();
  expect(rom.isKitPopulated(0)).toBeTruthy(); // the baked kit

  // Nudge the kit bank + font slot 0 in memory (keeping the kit populated).
  const kit = rom.getKitBank(0)!.slice();
  kit[0] ^= 0xff; // flip a DPCM byte
  rom.setKit(0, kit);
  const font = rom.getChrFontSlot(0)!.slice();
  font[0] ^= 0xff; // flip a tile byte
  rom.setChrFontSlot(0, font);
  const effective = rom.bytes();

  expect(graph.add({
    romPath: ROM_PATH, platform: "nes", core: "mesen", embeddedRom: "",
    savPath: null, statePath: null, romBytes: effective,
  }, 12)).toBeTruthy();
  s.audio.renderAudio(600);
  expect(s.backend.getFrame(12) != null).toBeTruthy(); // patched image boots
  graph.remove(12);

  // The patch is really in the effective ROM, and the stock ROM on disk is byte-identical.
  expect(BlipToasterRom.fromBytes(effective).getKitBank(0)![0]).toBe(kit[0]);
  expect([...romBytes(s, ROM_NAME)]).toEqual([...base]);
});

test("the baked theme sets the background palette; a theme override changes it", () => {
  const base = romBytes(s, ROM_NAME);

  // The ROM applies theme 0 at boot. Read what this cart actually BAKES rather than pinning a sampled colour: the
  // theme table is ROM data and a rebuild moves it (theme 0's bg went $0D -> $0F on the re-stage that first ran this
  // test). The claim is that the PPU palette follows the baked record, which is what comparing the two asserts, and
  // it stays true of any build.
  const bakedTheme = BlipToasterRom.fromBytes(base).getTheme(0)!;
  expect(graph.add({
    romPath: ROM_PATH, platform: "nes", core: "mesen", embeddedRom: "",
    savPath: null, statePath: null, romBytes: base,
  }, 13)).toBeTruthy();
  s.audio.renderAudio(4000); // let the reset + sysInit palette write run
  const pal0 = s.backend.getPpuState(13).paletteRam;
  expect(pal0[0], "$3F00 universal background = baked theme 0 bg").toBe(bakedTheme.recordBytes[0]);
  expect(pal0[1], "$3F01 text = baked theme 0 text").toBe(bakedTheme.recordBytes[1]);
  graph.remove(13);

  // Override the theme's bg + text (in memory) -> the ROM reads the patched table and applies it.
  const rom = BlipToasterRom.fromBytes(base);
  const t = rom.getTheme(0)!;
  const rec = t.recordBytes.slice();
  rec[0] = 0x21; // bg
  rec[1] = 0x11; // text
  rom.setTheme(0, rec, t.nameBytes);

  expect(graph.add({
    romPath: ROM_PATH, platform: "nes", core: "mesen", embeddedRom: "",
    savPath: null, statePath: null, romBytes: rom.bytes(),
  }, 14)).toBeTruthy();
  s.audio.renderAudio(4000);
  const pal1 = s.backend.getPpuState(14).paletteRam;
  expect(pal1[0]).toBe(0x21); // the override's bg is what the ROM applied
  expect(pal1[1]).toBe(0x11); // ...and its text color
  graph.remove(14);
  expect(onDisk()).toEqual([...base]); // on-disk .nes untouched
});

// The multi-kit runtime path, end-to-end on a REAL Mesen NES core: MIDI CC 14 (CC_DMC_BANK) selects one of the
// FME-7 build's 16 switchable 8K kit banks by remapping the $C000 window and reloading the kit index. Uses the FME-7
// build (plain banking, NO expansion audio: the base APU alone).
test("FME-7 multi-kit: CC 14 switches the $C000 kit bank on a real core (the window follows)", () => {
  const rom = BlipToasterRom.fromBytes(romBytes(s, ROM_NAME));

  // The banking header drives the derived capacity to 16 (NROM would be 1).
  expect(rom.kitBankCapacity()).toBe(16);

  // Find a bank and a byte that genuinely DISTINGUISH it from bank 0, rather than assuming slot 1 is reserved $FF
  // fill and probing the kit magic. Slot 1 was fill when this test was written; this build bakes a kit into every
  // slot, so both assumptions are now false, and the pinned $FF asserted nothing about the switch, only about which
  // slots happened to be empty. Deriving the probe keeps the claim ("the $C000 window follows CC 14") true of any
  // build, and it still fails if the window does not move.
  const bank0 = rom.getKitBank(0)!;
  let other = -1;
  let probe = -1;
  for (let n = 1; n < rom.kitBankCapacity() && probe < 0; n++) {
    const b = rom.getKitBank(n);
    if (!b) continue;
    for (let i = 0; i < b.length && probe < 0; i++) if (b[i] !== bank0[i]) { other = n; probe = i; }
  }
  expect(probe, "some kit bank differs from bank 0 somewhere in the $C000 window").toBeGreaterThanOrEqual(0);
  const probeAddr = 0xc000 + probe;
  const atBank = (n: number): number => rom.getKitBank(n)![probe];

  const id = s.project.systems.addSystem(stage(s, "multikit-switch.nes", romBytes(s, ROM_NAME)));
  if (id == null) throw new Error("addSystem failed");

  let atBoot = -1, atOther = -1, backAt0 = -1;
  const tl = new Timeline()
    .at(300, (ss) => (atBoot = ss.backend.readCpu(id, probeAddr) ?? -1)) // boot bank = slot 0
    .midi(360, [CC_STATUS_CH5, CC_DMC_BANK, other])
    .at(440, (ss) => (atOther = ss.backend.readCpu(id, probeAddr) ?? -1))
    .midi(500, [CC_STATUS_CH5, CC_DMC_BANK, 0]) // back to kit bank 0
    .at(580, (ss) => (backAt0 = ss.backend.readCpu(id, probeAddr) ?? -1));
  renderTimeline(s, tl, { durationMs: 800, warmupMs: 1100 });
  s.project.systems.removeSystem(id);

  expect(atBoot, "boot maps bank 0").toBe(atBank(0));
  expect(atOther, `CC 14 mapped bank ${other}`).toBe(atBank(other));
  expect(backAt0, "switching back re-maps bank 0").toBe(atBank(0));
});

// The RetroPlug override path all the way to sound: fold a .rkit into (reserved) kit slot 1 via the bliptoaster-assets
// role -> the effective romBytes -> a real core boots it -> CC 14 selects bank 1 -> the override-populated bank is now
// mapped ($DF40 = 0xA5) and a ch5 note plays it.
test("FME-7 multi-kit: a .rkit override into slot 1 becomes selectable + plays", () => {
  const id = s.project.systems.addSystem(stage(s, "multikit-rkit.nes", romBytes(s, ROM_NAME)));
  if (id == null) throw new Error("addSystem failed");

  // A valid populated 8K .rkit bank that DIFFERS from the base ROM's slot 1 (every slot bakes a kit, so a copy of
  // slot 1 would prove nothing): another baked bank's bytes, staged on disk.
  const file = romBytes(s, ROM_NAME);
  const base = BlipToasterRom.fromBytes(file);
  const bank1 = base.getKitBank(1)!;
  let src = -1;
  for (let n = 0; n < base.kitBankCapacity() && src < 0; n++) {
    if (n === 1) continue;
    const b = base.getKitBank(n);
    if (b && b.some((x: number, i: number) => x !== bank1[i])) src = n;
  }
  expect(src, "some other baked bank differs from slot 1").toBeGreaterThanOrEqual(0);
  const rkit = base.getKitBank(src)!.slice();
  let probe = -1;
  for (let i = 0; i < rkit.length && probe < 0; i++) if (rkit[i] !== bank1[i]) probe = i;
  expect(probe, "the .rkit differs from slot 1 somewhere").toBeGreaterThanOrEqual(0);
  const rkitPath = stage(s, "bliptoaster-multikit-slot1.rkit", rkit);

  // Link it into slot 1 (reserved on the base ROM) and reset: the role folds it into the effective ROM.
  s.project.systems.setRoleConfig(id, "bliptoaster-assets", {
    overrides: [{ type: "kit", slot: 1, name: "HATS", path: rkitPath }],
  });
  const id2 = s.project.systems.reset(id);
  if (id2 == null) throw new Error("reset failed");

  // The fold reached the image the core booted: its slot 1 is the .rkit, byte for byte.
  const booted = BlipToasterRom.fromBytes(bootedImage(s, id2, file));
  expect([...booted.getKitBank(1)!]).toEqual([...rkit]);

  let atProbe = -1;
  let magicAtBank1 = -1;
  let dmcEnabled = false;
  const tl = new Timeline()
    .midi(200, [CC_STATUS_CH5, CC_DMC_BANK, 1]) // select the now-populated slot 1
    .at(300, (ss) => {
      magicAtBank1 = ss.backend.readCpu(id2, KIT_MAGIC_ADDR) ?? -1;
      atProbe = ss.backend.readCpu(id2, 0xc000 + probe) ?? -1;
    })
    .midi(320, [CC_STATUS_CH5, CC_DMC_LOOP, 127]) // loop so playback is observable mid-render
    .noteOn(340, 0, { channel: 5, velocity: 127 }); // ch5 note 0 -> slot-0 sample of the (now populated) bank 1
  // LATCH rather than sample once: `dmc.enabled` is only true while the sample is actually being fed, and this kit's
  // slot-0 sample runs out around 430ms. A single read at 600ms caught the tail-off, not the playback, so a sample
  // shorter than the read offset read as "never played". Poll across the note and assert it was enabled at SOME
  // point: that is what "it actually plays" means, and it stays true whatever the kit's sample length or the loop
  // CC's semantics.
  for (const t of [360, 400, 450, 500, 600, 700]) {
    tl.at(t, (ss) => (dmcEnabled = dmcEnabled || ss.backend.getApuState(id2).dmc.enabled));
  }
  renderTimeline(s, tl, { durationMs: 900, warmupMs: 1100 });
  s.project.systems.removeSystem(id2);

  expect(atProbe, "the $C000 window shows the .rkit's byte, not the base slot 1's").toBe(rkit[probe]);
  expect(magicAtBank1).toBe(0xa5); // the override bank is populated + mapped at $C000
  expect(dmcEnabled).toBe(true); // ...and it actually plays
});
