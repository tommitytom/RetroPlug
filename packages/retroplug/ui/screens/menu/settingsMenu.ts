// The Settings submenu.

import { menuPlacement, menuPlacementOpen } from "../../host/menuContributions";
import { SRAM_AUTO_SAVES } from "../../../src/userConfig";
import { packsSubmenu } from "./packsMenu";
import { currentPackListing } from "../../app/packActions";
import { snapshot as packIndexSnapshot } from "../../app/packIndex";
import { packHostInfo } from "../../../src/packs/index/packHostInfo";
import { indexPage } from "../../../src/packs/packIndexPage";
import { openPath } from "../../host/openPath";
import type { MenuItem } from "@retroplug/ui/menu";
import { action, browseThen, cycleInt, cycler, separator, submenu } from "@retroplug/ui/menu";
import { buildContext } from "./assetRom";
import { bindingsChildren } from "./bindingsMenu";
import { hostOf, type MenuContext } from "./menuContext";
import { isStandalone, dirLabel } from "./menuHelpers";

const SRAM_AUTO_SAVE_LABELS: Record<string, string> = { OnProjectSave: "On Save", Continuous: "Continuous" };

export function settingsChildren(ctx: MenuContext): MenuItem[] {
  const userConfig = ctx.stores.userConfig;
  const sramIdx = Math.max(0, SRAM_AUTO_SAVES.indexOf(ctx.userConfig.sramAutoSave));
  // The persisted default render folder (System > Render seeds its Output Dir from this; "" = unset →
  // each cart falls back to its .sav / ROM folder). Set via a native folder picker; Clear returns to unset.
  const defaultDir = ctx.userConfig.render.outputDir;
  const renderDirItem = submenu("set-render-dir", dirLabel("Default Render Dir: ", defaultDir || "(unset)"), [
    action("set-render-dir-set", "Set...", () =>
      browseThen(
        hostOf(ctx),
        { title: "Default Render Dir", patterns: [], directory: true, startDir: defaultDir },
        (p) => userConfig.setRenderOutputDir(p),
      ),
    ),
    action("set-render-dir-clear", "Clear", () => userConfig.setRenderOutputDir(""), !defaultDir),
  ]);
  // The device pickers (Audio + MIDI) lead the menu: standalone-only, and their rows are the packages' - the shell owns
  // the two containers and the placements, nothing about a backend, a driver or a port name (docs/modular-graph-phase-
  // f5b-design.md section 6.5). A package that has no device to show (the plugin, whose rows are not drawn at all)
  // contributes none, and the container goes with them; the separator under them is emitted only when at least one is
  // present, so a DAW build doesn't open on a stray leading rule.
  const host = hostOf(ctx);
  // A device container: the package's rows inside the row the shell keeps, with the placement's open hook - opening it
  // is when a package re-reads what its rows show (the MIDI checklist's port listing), and the shell names neither the
  // package nor the device to carry it there.
  const container = (
    id: string,
    label: string,
    placement: "settings.audio" | "settings.midi",
  ): MenuItem[] => {
    if (!isStandalone()) return [];
    const rows = menuPlacement(placement, host, ctx.system ?? null, buildContext(ctx));
    if (rows.length === 0) return [];
    return [submenu(id, label, rows, menuPlacementOpen(placement, host))];
  };
  const deviceRows: MenuItem[] = [
    ...container("set-audio", "Audio", "settings.audio"),
    ...container("set-midi", "MIDI", "settings.midi"),
  ];
  return [
    ...deviceRows,
    ...(deviceRows.length ? [separator("set-sep-devices")] : []),
    // The input-binding editors sit right below the device pickers, with their own separator under them.
    submenu("set-keybindings", "Keyboard Bindings", bindingsChildren(ctx, "keyboard")),
    submenu("set-gamepad-bindings", "Gamepad Bindings", bindingsChildren(ctx, "gamepad")),
    separator("set-sep-bindings"),
    packsSubmenu({
      development: ctx.userConfig.packs.development,
      browse: (opts) => host.dialogs.browse(opts),
      notify: ctx.notify ?? ((n) => console.warn(`[packs] ${n.title}: ${n.body}`)),
      offerPacks: ctx.offerPacks,
      userConfig: ctx.stores.userConfig,
      checkAtLaunch: ctx.userConfig.packs.checkUpdatesAtLaunch,
      index: indexPage(packIndexSnapshot().s, currentPackListing(), packHostInfo()?.platform ?? "", Date.now()),
    }),
    cycler("set-sram", "SRAM Auto-Save", SRAM_AUTO_SAVES.map((m) => SRAM_AUTO_SAVE_LABELS[m] ?? m), sramIdx, (n) => userConfig.setSramAutoSave(SRAM_AUTO_SAVES[n])),
    { id: "set-defzoom", label: `Default Zoom: ${ctx.userConfig.defaultZoom}x`, kind: "cycler", keepOpen: true, onSelect: () => userConfig.setDefaultZoom(cycleInt(ctx.userConfig.defaultZoom, 1, 6, 1)), onCycle: (dir) => userConfig.setDefaultZoom(cycleInt(ctx.userConfig.defaultZoom, 1, 6, dir)) },
    renderDirItem,
    // The host's OS file dialog (default) vs the in-app browser. On a host with no OS dialog it stays in-app.
    cycler("set-native-dialogs", "File Dialogs", ["In-App", "OS Native"], ctx.userConfig.useNativeFileDialogs ? 1 : 0, (n) => userConfig.setUseNativeFileDialogs(n === 1)),
    action("set-open-folder", "Open Settings Folder", () => openPath(ctx.stores.backend.configDir())),
  ];
}
