// risa's half of the ROM bake (RetroPlug's menu/rom-patch.test.ts holds the shell's, built once off the AssetMenuSpec):
// risa gets the same two whole-ROM rows, and patching bakes an inline theme override into the .nes, read back off the
// new bytes on disk. Moved from packages/retroplug/test/menu/rom-patch-risa.test.ts (part 6d-1), on a booted synthetic
// image (./fixtures.js, with an idle loop) and the SDK's menu model.
import { test, expect, bootSession, menuModel, type MenuNode } from "retroplug-cli";
import { app, stage } from "./rig.js";
import { risaRomFull, withBootLoop } from "./fixtures.js";

const s = bootSession();
const menu = await menuModel(s);
const systems = s.project.systems;
const { RisaRom, decodeThemeFromRom } = await app();

const findItem = (items: readonly MenuNode[], id: string): MenuNode | undefined => items.find((i) => i.id === id);
const childrenOf = (items: readonly MenuNode[], id: string): readonly MenuNode[] =>
  items.find((i) => i.id === id)?.children ?? [];

test("risa gets the same two rows, and patching bakes a theme into the .nes", async () => {
  const path = stage(s, "bake.nes", withBootLoop(risaRomFull()));
  let id = systems.addSystem(path);
  if (id == null) throw new Error("bake.nes did not load");
  try {
    const kids = () => childrenOf(menu.instance(id!).items, "inst-risa");
    expect(findItem(kids(), "risa-patch-rom")?.disabled).toBe(true); // the shared builder, not an LSDj-only row

    systems.setRoleConfig(id, "risa-assets", {
      overrides: [
        {
          type: "theme",
          slot: 1,
          name: "NEON",
          theme: {
            name: "NEON",
            bg: "0x0D",
            normal: "0x30",
            shaded: "0x10",
            alternate: "0x20",
            status: "0x05",
            cursor: "0x15",
            selection: "0x25",
          },
        },
      ],
    });
    expect(findItem(childrenOf(kids(), "risa-themes"), "risa-theme-1")?.label).toBe("[1] NEON ~"); // override

    const run = await menu.confirm(id, "risa-patch-rom", "");
    expect(run.error).toBe(null);
    if (run.system != null) id = run.system;

    // Baked into the .nes: the theme survives with no override behind it (no *), read back off the new bytes.
    expect(findItem(childrenOf(kids(), "risa-themes"), "risa-theme-1")?.label).toBe("[1] NEON");
    const role = systems.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "risa-assets");
    expect((role?.config.overrides as unknown[]).length).toBe(0);

    const baked = RisaRom.fromBytes(s.backend.readFile(path)!);
    const theme = baked.getTheme(1)!;
    expect(decodeThemeFromRom(theme.recordBytes, theme.nameBytes).name).toBe("NEON");
  } finally {
    for (const v of systems.view()) systems.removeSystem(v.id);
  }
});
