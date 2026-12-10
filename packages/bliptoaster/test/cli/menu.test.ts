// The BlipToaster instance submenu, on the SDK's menu model (what the UI composes from the cart's ui half, run on the
// real backend): gated on the `bliptoaster` marker role the ROM provider attaches to a BlipToaster cart, ASSET-ONLY (no
// song battery, so no Songs submenu, only Themes + Kits + Fonts), with the baked rig settings as cyclers at its top.
// Each case stages its own ROM under its own name (the menu's asset cache is keyed by path) and removes what it added.
// The images are synthetic ones, so Mesen logs "Game has crashed" for them: expected, nothing here depends on it
// running. The shell's half of these properties (no Songs without a song spec, Export closing the menu, the cache,
// the staging nodes) is held by RetroPlug's own menu tests.
import { test, expect, bootSession, menuModel, type MenuNode, type MenuStaged } from "retroplug-cli";
import { actionsOf, childrenOf, findNode, rolesOf } from "./menuRig.js";
import { app, bootedImage, romBytes, stage } from "./rig.js";
import { blipToasterMultiKitRom, blipToasterRom, loadableNesRom } from "./fixtures.js";

const s = bootSession();
const menu = await menuModel(s);
const { BlipToasterRom } = await app();
const systems = s.project.systems;

const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** The one system a case runs: a rebuild gives it a new id, so every read asks for the id it has now. */
const now = (): number => systems.view()[0].id;

/** `file` staged as `name`, added as the only system, and handed to `body` with its path; every system goes after. */
async function withRom(name: string, file: Uint8Array, body: (path: string) => Promise<void>): Promise<void> {
  const path = stage(s, name, file);
  if (systems.addSystem(path) == null) throw new Error(`${name} did not load`);
  try {
    await body(path);
  } finally {
    for (const v of systems.view()) systems.removeSystem(v.id);
  }
}

/** The BlipToaster submenu's rows, read afresh as the UI rebuilds them per render. */
const rows = (): readonly MenuNode[] => childrenOf(menu.instance(now()).items, "inst-bliptoaster");
const label = (id: string): string | undefined => findNode(rows(), id)?.label;
const pinned = (): Record<string, unknown> =>
  (rolesOf(s, now(), "bliptoaster-assets")?.settings ?? {}) as Record<string, unknown>;

test("the BlipToaster submenu appears only for a BlipToaster ROM, is asset-only (no Songs), and lists Kits + Fonts",
  async () => {
    // A plain NES ROM (no "bliptoaster" marker) gets no `bliptoaster` role, so no submenu.
    await withRom("menu-plain.nes", loadableNesRom(), async () => {
      expect(findNode(menu.instance(now()).items, "inst-bliptoaster")).toBe(undefined);
    });

    // A BlipToaster ROM: the provider attaches `bliptoaster`, the submenu shows, asset-only (no Songs submenu).
    await withRom("menu-synth.nes", blipToasterRom(), async () => {
      expect(findNode(menu.instance(now()).items, "inst-bliptoaster")?.kind).toBe("submenu");
      expect(findNode(rows(), "bliptoaster-songs")).toBe(undefined); // no song battery, so no Songs submenu
      expect(findNode(rows(), "bliptoaster-themes")?.kind).toBe("submenu");
      expect(findNode(rows(), "bliptoaster-kits")?.kind).toBe("submenu");
      expect(findNode(rows(), "bliptoaster-fonts")?.kind).toBe("submenu");
      // The settings rows live in THIS list, not behind a "Settings" submenu of their own.
      expect(findNode(rows(), "bliptoaster-settings")).toBe(undefined);
      expect(findNode(rows(), "bliptoaster-set-basech")?.kind).toBe("cycler");
    });
  });

// Settings: the cart's baked rig defaults. These rows are how you CHOOSE among the baked themes / fonts / kits; the
// asset submenus replace an entry's contents. Each row is a cycler over the ROM's own entries, and a change is pinned
// on the bliptoaster-assets role (folded into the ROM in memory at construct; the .nes on disk is untouched).

test("the Settings rows show the ROM's own baked values, naming the entry each field selects", async () => {
  await withRom("menu-baked.nes", blipToasterRom(), async () => {
    // A ROM straight out of the build: every field at its power-on default.
    expect(label("bliptoaster-set-basech")).toBe("Base MIDI Channel: 01");
    // No row for anything the menu names ELSEWHERE: theme and font are picked in their own lists (a `*` on the live
    // slot, `Select` on the rest), and the DMC kit with ch5 CC 14.
    expect(findNode(rows(), "bliptoaster-set-theme")).toBe(undefined);
    expect(findNode(rows(), "bliptoaster-set-font")).toBe(undefined);
    expect(findNode(rows(), "bliptoaster-set-kit")).toBe(undefined);
    expect(label("bliptoaster-set-ppu")).toBe("PPU Enabled: On"); // the one field whose default is on
    expect(label("bliptoaster-set-curve")).toBe("Velocity Curve: Linear");
    // Nothing pinned yet, so there is nothing to apply and nothing to reset.
    expect(findNode(rows(), "bliptoaster-set-apply")).toBe(undefined);
    expect(findNode(rows(), "bliptoaster-set-reset")).toBe(undefined);
  });
});

test("cycling a Settings row pins that field on the role and leaves the others unpinned", async () => {
  await withRom("menu-set.nes", blipToasterRom(), async () => {
    const sent: MenuStaged[] = [];
    const cycle = async (id: string, dir: 1 | -1 = 1): Promise<void> => {
      expect(findNode(rows(), id)?.kind).toBe("cycler");
      sent.push(...(await menu.cycle(now(), id, dir)).staged);
    };

    await cycle("bliptoaster-set-basech"); // 0 -> 1
    expect(label("bliptoaster-set-basech")).toBe("Base MIDI Channel: 02");
    expect(pinned()).toEqual({ baseChannel: 1 });

    await cycle("bliptoaster-set-basech", -1); // 1 -> 0: still PINNED, at the same value the ROM bakes
    expect(pinned()).toEqual({ baseChannel: 0 });

    await cycle("bliptoaster-set-ppu");
    expect(label("bliptoaster-set-ppu")).toBe("PPU Enabled: Off");
    expect(Object.keys(pinned()).sort()).toEqual(["baseChannel", "ppu"]); // accumulated, not replaced
    expect(pinned().baseChannel).toBe(0);
    expect(pinned().ppu).toBe(false);

    // A cycler pins but does NOT reboot: it tells the RUNNING cart instead, with the rig SysEx, so there is no
    // "Apply" row to reboot into the change. The send goes to THIS system, bypassing the musical routing.
    expect(findNode(rows(), "bliptoaster-set-apply")).toBe(undefined);
    // Each row stages the whole block at this system's node, and at the cart node the document places for it (a NES
    // drives a real cart by default), so the emulated core and the console hear one message in one block.
    expect(sent.length).toBe(6); // one per cycle above, per node
    expect(sent[sent.length - 2].nodeId).toBe(`sys-${now()}`);
    expect(sent[sent.length - 1].nodeId).toBe(`cart-${now()}`);
    // F0 7D 42 03 <baseCh> <ppu> <curve> <theme> <font> F7 - the pins just made (base 0, ppu off) inside it.
    expect(sent[sent.length - 1].bytes).toEqual([0xf0, 0x7d, 0x42, 0x03, 0, 0, 0, 0, 0, 0xf7]);

    // Reset clears the lot back to the ROM's bytes, and reboots so the cart actually comes up that way.
    await menu.select(now(), "bliptoaster-set-reset");
    expect(pinned()).toEqual({});
    expect(label("bliptoaster-set-basech")).toBe("Base MIDI Channel: 01");
    expect(label("bliptoaster-set-ppu")).toBe("PPU Enabled: On");
  });
});

test("what can be SELECTED is exactly what the cart carries - the list is the bound", async () => {
  // Selecting from the list makes the old wrap-point checks structural instead of arithmetic: a slot the cart has no
  // record for has no row, so it has no Select either, and there is no index left to get wrong. The NROM fixture has
  // ONE CHR bank and sixteen themes, and the lists say so.
  await withRom("menu-bounded.nes", blipToasterRom(), async () => {
    const fonts = childrenOf(rows(), "bliptoaster-fonts");
    expect(fonts.map((f) => f.label)).toEqual(["[0] Font 0 *"]); // the one bank, and it is the live one
    expect(actionsOf(fonts, "bliptoaster-font-0").some((a) => a.id === "bliptoaster-font-0-select")).toBe(false);

    const themes = childrenOf(rows(), "bliptoaster-themes");
    expect(themes.length).toBe(16);
    expect(themes.filter((t) => t.label.includes("*")).length).toBe(1); // exactly one live theme
  });
});

test("a ROM whose block leaves the screen fields reserved still gets live rows, reading them as 0", async () => {
  const rom = blipToasterRom();
  const at = 0x100 + 6 + 16 * 11; // the settings block
  rom.fill(0xff, at + 11, at + 16); // the reserved tail, as a build predating the theme + font fields left it
  await withRom("menu-oldsett.nes", rom, async () => {
    // The theme/font rows used to be greyed as "(ROM Too Old)" on exactly this ROM, from when carts in the wild
    // predated the fields; nothing unreleased does. The 0xFF decodes to slot 0, so slot 0 is simply the live one and
    // the list is fully usable.
    const themes = childrenOf(rows(), "bliptoaster-themes");
    expect(themes[0].label).toBe("[0] DFLT *");
    expect(actionsOf(themes, "bliptoaster-theme-1")[0].id).toBe("bliptoaster-theme-1-select");

    expect(findNode(rows(), "bliptoaster-set-basech")?.kind).toBe("cycler");
    await menu.cycle(now(), "bliptoaster-set-basech", 1);
    expect(label("bliptoaster-set-basech")).toBe("Base MIDI Channel: 02");
  });
});

test("a ROM with no readable settings block gets no Settings submenu (the asset submenus still show)", async () => {
  const rom = blipToasterRom();
  rom.fill(0, 0x100 + 6 + 16 * 11, 0x100 + 6 + 16 * 11 + 6); // wipe the SETT magic
  await withRom("menu-nosett.nes", rom, async () => {
    expect(findNode(rows(), "bliptoaster-set-basech")).toBe(undefined); // no readable block, so no settings rows
    expect(findNode(rows(), "bliptoaster-themes")?.kind).toBe("submenu");
  });
});

test("the Themes submenu lists ALL 16 baked themes with Export/Replace (no Remove until overridden)", async () => {
  await withRom("menu-themes.nes", blipToasterRom(), async () => {
    const themes = childrenOf(rows(), "bliptoaster-themes");
    // The cart bakes 16 and CC 16 switches between them live, so all 16 must be reachable here. A single row was the
    // bug this pins: the count was hard-coded to 1 and the reader used risa's split layout.
    expect(themes.length).toBe(16);
    expect(themes.map((t) => t.label)).toEqual([
      "[0] DFLT *", "[1] DARK", "[2] NEON", "[3] LITE", "[4] CRT", "[5] ICE", "[6] FIRE", "[7] GB",
      "[8] AQUA", "[9] MONO", "[10] PLSM", "[11] MTRX", "[12] FOG", "[13] SUN", "[14] MOON", "[15] AMBR",
    ]); // decoded, space-trimmed theme names
    // The live slot offers no Select (there is nothing to select); every other one leads with it, so landing on a row
    // offers the thing the list is for.
    expect(actionsOf(themes, "bliptoaster-theme-0").map((a) => a.id))
      .toEqual(["bliptoaster-theme-0-export", "bliptoaster-theme-0-replace"]);
    expect(actionsOf(themes, "bliptoaster-theme-15").map((a) => a.id))
      .toEqual(["bliptoaster-theme-15-select", "bliptoaster-theme-15-export", "bliptoaster-theme-15-replace"]);
  });
});

test("a theme override shows a * marker + a Remove Override row", async () => {
  await withRom("menu-themeov.nes", blipToasterRom(), async () => {
    systems.setRoleConfig(now(), "bliptoaster-assets", {
      overrides: [
        {
          type: "theme",
          slot: 0,
          name: "NEON",
          theme: {
            name: "NEON", bg: "0x0D", normal: "0x30", shaded: "0x10", alternate: "0x20", status: "0x05",
            cursor: "0x15", selection: "0x25",
          },
        },
      ],
    });
    const themes = childrenOf(rows(), "bliptoaster-themes");
    // Slot 0 is BOTH the live theme (the cart's baked default) and the overridden one, so it wears both markers: they
    // are different facts about a slot and neither hides the other.
    expect(themes[0].label).toBe("[0] NEON *~");
    expect(actionsOf(themes, "bliptoaster-theme-0").some((a) => a.id === "bliptoaster-theme-0-remove")).toBe(true);
    // ...and being live, it offers no Select: there is nothing to select.
    expect(actionsOf(themes, "bliptoaster-theme-0").some((a) => a.id === "bliptoaster-theme-0-select")).toBe(false);
    expect(actionsOf(themes, "bliptoaster-theme-1")[0].id).toBe("bliptoaster-theme-1-select"); // leads on the rest
  });
});

test("the Kits + Fonts submenus list the base ROM's assets with Export/Replace (no Add/Delete - Replace-only)",
  async () => {
    await withRom("menu-kitsfonts.nes", blipToasterRom(), async () => {
      const kits = childrenOf(rows(), "bliptoaster-kits");
      expect(findNode(kits, "bliptoaster-kit-add")).toBe(undefined); // single kit, so not addable
      const k0 = findNode(kits, "bliptoaster-kit-0")!; // the fixture's base "TEST" kit
      expect(k0.label).toBe("[0] TEST");
      // A kit is one inline row carrying its own verbs (Left/Right pick, Enter runs): no submenu to descend into.
      expect(k0.kind).toBe("actionCycler");
      expect(actionsOf(kits, "bliptoaster-kit-0").map((a) => a.id)).toEqual([
        "bliptoaster-kit-0-export",
        "bliptoaster-kit-0-replace",
        // not addable, so no Delete; no override yet, so no Remove Override
      ]);

      const fonts = childrenOf(rows(), "bliptoaster-fonts");
      expect(findNode(fonts, "bliptoaster-font-0")!.label).toBe("[0] Font 0 *"); // the live font, the only bank here
      expect(actionsOf(fonts, "bliptoaster-font-0").map((a) => a.id))
        .toEqual(["bliptoaster-font-0-export", "bliptoaster-font-0-replace"]);
    });
  });

test("a banking ROM makes Kits addable (Add... + per-kit Delete) and shows a high-slot override row", async () => {
  // mapper 69 (FME-7): 16 switchable kit banks
  await withRom("menu-bank.nes", blipToasterMultiKitRom(), async () => {
    const kits = (): readonly MenuNode[] => childrenOf(rows(), "bliptoaster-kits");

    // Kits is now addable (16 banks): leads with Add..., and the base kit row gains a Delete.
    expect(findNode(kits(), "bliptoaster-kit-add")?.kind).toBe("action");
    expect(findNode(kits(), "bliptoaster-kit-0")!.label).toBe("[0] TEST");
    expect(actionsOf(kits(), "bliptoaster-kit-0").some((a) => a.id === "bliptoaster-kit-0-delete")).toBe(true);

    // A linked override into slot 5 adds a second row [5] HATS ~ alongside the base kit.
    const hats = stage(s, "menu-bank-hats.rkit", BlipToasterRom.fromBytes(blipToasterMultiKitRom()).getKitBank(0)!);
    const overrides = [{ type: "kit", slot: 5, name: "HATS", path: hats }];
    systems.setRoleConfig(now(), "bliptoaster-assets", { overrides });
    expect(findNode(kits(), "bliptoaster-kit-0")).toBeTruthy(); // base kit still present
    expect(findNode(kits(), "bliptoaster-kit-5")!.label).toBe("[5] HATS ~");
    expect(actionsOf(kits(), "bliptoaster-kit-5").some((a) => a.id === "bliptoaster-kit-5-remove")).toBe(true);

    // Delete drops the base kit's row, and closes the menu.
    const r = await menu.select(now(), "bliptoaster-kit-0-delete");
    expect(r.keepOpen).toBe(false);
    expect(findNode(kits(), "bliptoaster-kit-0")).toBe(undefined);
  });
});

test("a linked kit override shows a * marker + a Remove Override row", async () => {
  await withRom("menu-kitov.nes", blipToasterRom(), async () => {
    const drums = stage(s, "menu-kitov-drums.rkit", BlipToasterRom.fromBytes(blipToasterRom()).getKitBank(0)!);
    const overrides = [{ type: "kit", slot: 0, name: "DRUMS", path: drums }];
    systems.setRoleConfig(now(), "bliptoaster-assets", { overrides });

    const kits = childrenOf(rows(), "bliptoaster-kits");
    // the override name + the ~ marker (* is the LIVE slot)
    expect(findNode(kits, "bliptoaster-kit-0")!.label).toBe("[0] DRUMS ~");
    expect(actionsOf(kits, "bliptoaster-kit-0").some((a) => a.id === "bliptoaster-kit-0-remove")).toBe(true);
  });
});

test("Select on a theme row makes it the live one: the star moves, the pin lands, the cart is told", async () => {
  await withRom("menu-sel.nes", blipToasterRom(), async () => {
    const id = now();
    const themes = (): readonly MenuNode[] => childrenOf(rows(), "bliptoaster-themes");
    const starred = (): string[] => themes().filter((t) => t.label.includes("*")).map((t) => t.id);

    expect(starred()).toEqual(["bliptoaster-theme-0"]); // the cart's baked default

    const r = await menu.select(id, "bliptoaster-theme-2-select");

    // The star moved, and slot 2 no longer offers Select while slot 0 now does: the list IS the picker.
    expect(starred()).toEqual(["bliptoaster-theme-2"]);
    expect(actionsOf(themes(), "bliptoaster-theme-2").some((a) => a.id === "bliptoaster-theme-2-select")).toBe(false);
    expect(actionsOf(themes(), "bliptoaster-theme-0")[0].id).toBe("bliptoaster-theme-0-select");

    // Pinned on the role (what a load replays, what a bake writes)...
    expect(pinned()).toEqual({ theme: 2 });
    // ...and declared to the running cart, whole-block, to THIS system.
    expect(r.staged.length).toBe(2);
    expect(r.staged.map((c) => c.nodeId)).toEqual([`sys-${id}`, `cart-${id}`]);
    expect(r.staged[0].bytes).toEqual([0xf0, 0x7d, 0x42, 0x03, 0, 1, 0, 2, 0, 0xf7]);
  });
});

test("Select keeps the menu open, so a run of themes can be auditioned without reopening it", async () => {
  await withRom("menu-sel2.nes", blipToasterRom(), async () => {
    const themes = childrenOf(rows(), "bliptoaster-themes");
    const select = actionsOf(themes, "bliptoaster-theme-2").find((a) => a.id === "bliptoaster-theme-2-select")!;
    expect(select.keepOpen).toBe(true);
    // Its neighbours do NOT: Export opens a dialog the menu should get out of the way of.
    expect(actionsOf(themes, "bliptoaster-theme-2").find((a) => a.id === "bliptoaster-theme-2-export")!.keepOpen)
      .toBe(undefined);
    // and the model's own answer for running it agrees with the verb's flag
    expect((await menu.select(now(), "bliptoaster-theme-2-select")).keepOpen).toBe(true);
    const exported = await menu.select(now(), "bliptoaster-theme-2-export", { browse: null });
    expect(exported.keepOpen).toBe(false);
  });
});

test("a second NES project stages BlipToaster's settings at its OWN system only, not at the other NES's cart",
  async () => {
    // The cart node the project places belongs to the first NES in slot order, which is not necessarily this one: every
    // NES drives a real cart by default. BlipToaster's rig SysEx is for the BlipToaster ROM's node, so a project where
    // another system drives the N8 must not send it there.
    const other = systems.addSystem(stage(s, "menu-other.nes", loadableNesRom()));
    if (other == null) throw new Error("the plain NES did not load");
    // withRom removes every system after, the plain NES included.
    await withRom("menu-two.nes", blipToasterRom(), async (path) => {
      const bt = systems.view().find((v) => v.romPath === path)!.id;
      const r = await menu.cycle(bt, "bliptoaster-set-basech", 1);

      expect(r.staged.map((c) => c.nodeId)).toEqual([`sys-${bt}`]);
      expect(r.staged.some((c) => c.nodeId === `cart-${other}`)).toBe(false);
    });
  });

test("the live theme's marker reads the same cached ROM the rows do: a rebuild reads the file no more than once",
  async () => {
    // The `*` marker is what makes the theme/font lists the picker, so it is read once per ROW. Reading it from disk
    // there copied the whole image for every one of the sixteen theme rows on every menu build (a synchronous native
    // RPC in the plugin); it goes through the shell's per-path cache the rows already use, so a warm rebuild reads
    // nothing.
    await withRom("menu-counted.nes", blipToasterRom(), async (path) => {
      let romReads = 0;
      const read = s.backend.readFile.bind(s.backend);
      s.backend.readFile = (p: string): Uint8Array | null => {
        if (p === path) romReads++;
        return read(p);
      };
      try {
        menu.instance(now()); // the first build seeds the per-path caches
        // The positive control: the counter sees this path's reads, so the zeros below are a cache and not a dead hook.
        expect(romReads).toBeGreaterThanOrEqual(1);
        romReads = 0;
        menu.instance(now());
        menu.instance(now());
        expect(romReads).toBe(0);
      } finally {
        s.backend.readFile = read;
      }
    });
  });

test("BlipToaster's bake carries the pinned SETTINGS too, and a settings pin alone un-greys the rows", async () => {
  await withRom("menu-bake.nes", blipToasterRom(), async (path) => {
    expect(findNode(rows(), "bliptoaster-patch-rom")?.disabled).toBe(true);

    // A pinned setting is an edit worth baking even with an empty override list: the rows read that off the catalog
    // (hasEdits), not off the override list alone.
    systems.setRoleConfig(now(), "bliptoaster-assets", { settings: { theme: 11, ppu: false } });
    expect(findNode(rows(), "bliptoaster-patch-rom")?.disabled).toBeFalsy();

    // Bake must be the image construct hands the core, settings included, or the .nes on disk would boot differently
    // from the project that wrote it.
    if (systems.reset(now()) == null) throw new Error("reset failed");
    const effective = bootedImage(s, now(), blipToasterRom());
    const r = await menu.confirm(now(), "bliptoaster-patch-rom", "");
    expect(r.error).toBe(null);
    expect(same(s.backend.readFile(path)!, effective)).toBe(true);

    const baked = BlipToasterRom.fromBytes(s.backend.readFile(path)!);
    expect(baked.settings()).toEqual({ baseChannel: 0, ppu: false, velCurve: false, theme: 11, font: 0 });
    // And the pin is gone: the bytes are in the file now, so the rows grey out again and a later hand-edit of the .nes
    // is not silently overridden by a stale project pin.
    expect(pinned()).toEqual({});
    expect(findNode(rows(), "bliptoaster-patch-rom")?.disabled).toBe(true);
  });
});

test("the Settings rows cycle both ways, Reset appears once a field is pinned and closes the menu, and Select moves "
  + "the star and stays open", async () => {
  // The real ROM the run is given: the model's half of what the UI test held (the renderer's half is the shell's).
  await withRom("menu-real.nes", romBytes(s, "bliptoaster.nes"), async () => {
    const lastLabel = (id: string): string => label(id) ?? "<absent>";

    expect(lastLabel("bliptoaster-set-basech")).toBe("Base MIDI Channel: 01");
    await menu.cycle(now(), "bliptoaster-set-basech", 1);
    expect(lastLabel("bliptoaster-set-basech")).toBe("Base MIDI Channel: 02");
    await menu.cycle(now(), "bliptoaster-set-basech", -1);
    expect(lastLabel("bliptoaster-set-basech")).toBe("Base MIDI Channel: 01");

    expect(lastLabel("bliptoaster-set-ppu")).toBe("PPU Enabled: On");
    await menu.cycle(now(), "bliptoaster-set-ppu", 1);
    expect(lastLabel("bliptoaster-set-ppu")).toBe("PPU Enabled: Off");
    expect(lastLabel("bliptoaster-set-curve")).toBe("Velocity Curve: Linear");

    // Theme and font are picked in their own lists, so the settings list carries no row for either.
    expect(rows().some((r) => r.label.startsWith("Theme:"))).toBe(false);
    expect(rows().some((r) => r.label.startsWith("Font:"))).toBe(false);

    // Reset is present once a field is pinned (it is, above), closes the menu when run, and is gone after.
    expect(findNode(rows(), "bliptoaster-set-reset")).toBeTruthy();
    const reset = await menu.select(now(), "bliptoaster-set-reset");
    expect(reset.keepOpen).toBe(false);
    expect(findNode(rows(), "bliptoaster-set-reset")).toBe(undefined);
    expect(label("bliptoaster-set-ppu")).toBe("PPU Enabled: On");
    expect(findNode(rows(), "bliptoaster-set-apply")).toBe(undefined);
  });

  await withRom("menu-real2.nes", romBytes(s, "bliptoaster.nes"), async () => {
    // Reset is absent while nothing is pinned.
    expect(findNode(rows(), "bliptoaster-set-reset")).toBe(undefined);

    const themes = (): readonly MenuNode[] => childrenOf(rows(), "bliptoaster-themes");
    expect(themes()[0].label).toBe("[0] DFLT *");
    // [2] NEON's row: its first verb is Select, which keeps the menu open and moves the star.
    expect(themes()[2].label).toBe("[2] NEON");
    expect(actionsOf(themes(), "bliptoaster-theme-2")[0].label).toBe("Select");
    const r = await menu.select(now(), "bliptoaster-theme-2");
    expect(r.keepOpen).toBe(true);
    expect(themes()[0].label).toBe("[0] DFLT");
    expect(themes()[2].label).toBe("[2] NEON *");
  });
});
