// The rows of an instance's System submenu.

import type { SystemView } from "../../../src/systemsStore";
import { consoleOfPlatform } from "../../../src/consoles";
import { roleRowItems } from "./configRows";
import { speedAutoValues } from "../../../src/graph/buildGraph";
import { menuPlacement, roleRows } from "../../host/menuContributions";
import { resolveSavPath, siblingPath, SAV_PATTERNS } from "../../../src/savPaths";
import { basename, stem } from "../../../src/pathUtil";
import type { MenuItem } from "@retroplug/ui/menu";
import { roleConfig } from "@retroplug/core/systemRoles";
import { hasStorage, openFiles } from "../../views/files/filesState";
import { action, browseThen, cycler, separator } from "@retroplug/ui/menu";
import { buildContext } from "./assetRom";
import { hostOf, type MenuContext } from "./menuContext";
import { OFF_ON, songGuardedAction } from "./menuHelpers";
import { renderSubmenu } from "./renderMenu";
import { browseSwap } from "./romRows";

// Glob filters for the file dialogs (realBackend space-joins them for DPF).
const STATE_PATTERNS = ["*.ss?"]; // slot-numbered savestates (.ss0..ss9)
const SRAM_PATTERNS = SAV_PATTERNS; // .sav / .srm — battery saves (some NES/risa carts use .srm)

export function systemChildren(ctx: MenuContext, sys: SystemView): MenuItem[] {
  const systems = ctx.stores.project.systems;
  // Reset reboots carrying the battery — pathless, reconstructing in place (no live GB_reset). It leads the
  // menu; the Render submenu (a WAV background job) sits right below it, then a separator. A working song
  // that lives outside the battery (smsggdj) is carried across too - see SystemsStore.reset.
  const items: MenuItem[] = [action("sys-reset", "Reset", () => void systems.reset(sys.id))];
  if (sys.romPath) items.push(renderSubmenu(ctx, sys));
  items.push(
    separator("sys-sep-reset"),
    cycler("sys-reload", "Reload on ROM Change", OFF_ON, sys.settings.reloadOnRomChange ? 1 : 0, (n) =>
      systems.setReloadOnRomChange(sys.id, n === 1),
    ),
  );
  // A console's core-role knobs are its package's declarative rows (its UI contribution), rendered here over the role
  // config: the SameBoy display group and a pack's per-platform knobs, in the product order their packages sit in. A
  // speed knob's Auto says what it runs as on this host (`Auto (Fast)`).
  const nodeType = consoleOfPlatform(sys.platform)?.nodeType;
  const autos =
    nodeType === undefined
      ? {}
      : speedAutoValues(nodeType, roleConfig(sys.roles, sys.core), ctx.stores.project.graph.perfDefaults);
  items.push(
    ...roleRowItems(
      roleRows(),
      sys,
      (kind) => ctx.stores.registry.roleType(kind),
      (role, key, value) => systems.setRoleConfig(sys.id, role, { [key]: value }),
      (role, key) => (role === sys.core && Object.prototype.hasOwnProperty.call(autos, key) ? autos[key] : undefined),
    ),
    // Then the rows a package builds itself, where a cycler cannot say it (a folder picked through a dialog: the NES
    // SD card).
    ...menuPlacement("system.settings", hostOf(ctx), sys, buildContext(ctx)),
  );
  // The Files view's row (a shell action): the storage cache is filled by the System submenu's onOpen. A row that
  // leaves the menu (keepOpen absent) closes it, and the cell then has the keyboard.
  if (hasStorage(sys.id)) items.push(action("sys-files", "Files...", () => openFiles(sys.id)));
  // Save/Load SRAM + State. The quick "Save SRAM"/"Save State" write to the ROM's sibling path with no
  // dialog (a real ROM only — the embedded synth has no on-disk target); the "As…" variants browse. The
  // store reads/writes the resolved path (the registry read is safe while playing; load reconstructs the
  // core in place). "New SRAM…" cold-boots a blank battery and repoints the auto-save target to a file you
  // name, so it creates a fresh save rather than silently overwriting the ROM's own <rom>.sav; it's gated
  // on a battery cart (a battery-less cart has no save to create — the dialog would produce nothing), like
  // the Save-SRAM rows. Load SRAM reads a picked save into the live core (any cart). The two Save-SRAM rows
  // grey out for a battery-less cart (no save memory → only a stray empty .sav).
  const romStem = stem(sys.romPath);
  const noSave = !sys.battery;
  // The instance's own sibling .sav name (suffix-aware) — the sensible default target for its fresh save.
  const sramName = sys.savSuffix >= 2 ? `${romStem}-${sys.savSuffix}.sav` : `${romStem}.sav`;
  items.push(separator("sys-sep-state"));
  // Swap the ROM in place but keep the running battery SRAM (e.g. an LSDj version bump that keeps the song).
  // ROM-only browser; distinct from "Replace Instance", which cold-boots a fresh sav. Sits just above the
  // New/Load SRAM rows.
  items.push(action("sys-swaprom", "Swap ROM (Preserve SRAM)...", () => void browseSwap(ctx, sys.id)));
  if (sys.romPath && !noSave)
    items.push(
      songGuardedAction(ctx, sys, "sys-newsram", "New SRAM...", () =>
        browseThen(
          hostOf(ctx),
          { title: "New SRAM", patterns: SRAM_PATTERNS, saving: true, defaultName: sramName },
          (p) => void systems.newSramAs(sys.id, p),
        ),
      ),
    );
  items.push(
    songGuardedAction(ctx, sys, "sys-loadsram", "Load SRAM...", () =>
      browseThen(hostOf(ctx), { title: "Load SRAM", patterns: SRAM_PATTERNS }, (p) => void systems.loadSram(sys.id, p)),
    ),
  );
  if (sys.romPath)
    items.push(
      action("sys-quicksavesram", "Save SRAM", () => systems.saveSram(sys.id, resolveSavPath(sys.romPath, sys.savSuffix, sys.savPath)), noSave),
    );
  // Offered under the file name of the save this instance uses, so a second instance of one ROM is not handed the
  // first one's.
  const saveAsName = sys.romPath ? basename(resolveSavPath(sys.romPath, sys.savSuffix, sys.savPath)) : "sram.sav";
  items.push(
    action(
      "sys-savesram",
      "Save SRAM As...",
      () =>
        browseThen(
          hostOf(ctx),
          { title: "Save SRAM", patterns: SRAM_PATTERNS, saving: true, defaultName: saveAsName },
          (p) => systems.saveSram(sys.id, p),
        ),
      noSave,
    ),
    songGuardedAction(ctx, sys, "sys-loadstate", "Load State...", () =>
      browseThen(hostOf(ctx), { title: "Load State", patterns: STATE_PATTERNS }, (p) =>
        void systems.loadState(sys.id, p),
      ),
    ),
  );
  if (sys.romPath)
    items.push(action("sys-quicksavestate", "Save State", () => systems.saveState(sys.id, siblingPath(sys.romPath, sys.savSuffix, ".ss0"))));
  const stateAsName = sys.romPath ? basename(siblingPath(sys.romPath, sys.savSuffix, ".ss0")) : "savestate.ss0";
  items.push(
    action("sys-savestate", "Save State As...", () =>
      browseThen(
        hostOf(ctx),
        { title: "Save State", patterns: STATE_PATTERNS, saving: true, defaultName: stateAsName },
        (p) => systems.saveState(sys.id, p),
      ),
    ),
  );
  return items;
}
