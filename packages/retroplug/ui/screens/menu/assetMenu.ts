// A tracker's asset submenus over its override list, and the two rows that bake the overrides into a ROM.

import type { SystemView } from "../../../src/systemsStore";
import { stem, basename, extension } from "../../../src/pathUtil";
import { romPatterns } from "../../../src/fileSelection";
import { filesPngHost } from "../../../src/hostGroups";
import { effectiveAssets, readAssetOverrides } from "@retroplug/tracker/assetCatalog";
import type { AssetOverride, AssetSlotRow, AssetTypeInfo } from "@retroplug/tracker/assetCatalog";
import type { AssetMenuSpec, MenuBuildContext } from "@retroplug/ui/contribution";
import type { MenuAction, MenuItem } from "@retroplug/ui/menu";
import { roleConfig } from "@retroplug/core/systemRoles";
import { action, actionCycler, browseThen, separator, submenu } from "@retroplug/ui/menu";
import { assetRomBytes, invalidateAssetRom, buildContext } from "./assetRom";
import { hostOf, type MenuContext } from "./menuContext";

// --- shared tracker asset submenus (kits / palettes-or-themes / fonts) --------------------------------
// LSDj + risa both expose replaceable ROM assets as a per-system NON-DESTRUCTIVE override list (the
// `*-assets` role config, applied to the ROM in memory at construct — the base file is never written). The
// STRUCTURE is unified here: a generic assetMenu renders each asset type (submenu → per-slot Export / Replace
// / Delete-for-kits / Remove-Override rows, a top Add… for kits) over an AssetCatalog (src/tracker), which
// supplies the base-ROM slot list (baseSlots) + the effective merge (effectiveAssets). The per-console FILE
// actions (Export/Replace — which own the .kit/.lsdpal/.png vs .rit/.chr/.rkit formats) stay below as the
// spec's callbacks. A new console adds an AssetCatalog + an AssetMenuSpec.

// The override list out of a system's `*-assets` role config (console-agnostic: the generic rows only read
// type/slot/name/erase; the file-actions read the typed list for their console-specific fields).
const overridesFor = (sys: SystemView, role: string): AssetOverride[] => readAssetOverrides(roleConfig(sys.roles, role));

// Persist an override list + rebuild so onConstruct re-patches the effective ROM. setRoleConfig merges at the
// top level, so this leaves any sibling key (BlipToaster's baked `settings`) alone.
function writeOverrides(ctx: MenuContext, sys: SystemView, role: string, overrides: AssetOverride[]): void {
  ctx.stores.project.systems.setRoleConfig(sys.id, role, { overrides });
  ctx.stores.project.systems.reloadSystem(sys.id);
}

function removeOverride(spec: AssetMenuSpec, ctx: MenuContext, sys: SystemView, kind: string, slot: number): void {
  writeOverrides(ctx, sys, spec.catalog.assetRole, overridesFor(sys, spec.catalog.assetRole).filter((o) => !(o.type === kind && o.slot === slot)));
}

// Non-destructively remove a kit from a slot: drop any existing kit override there, and — when the BASE ROM
// has a kit in that slot — record an `erase` override so construct empties it. (A slot present only via a
// replace override just reverts to base-empty once that override is dropped.)
function deleteAsset(spec: AssetMenuSpec, ctx: MenuContext, sys: SystemView, type: AssetTypeInfo, slot: number): void {
  const bytes = assetRomBytes(ctx.stores.backend, sys.romPath);
  const baseHas = !!bytes && spec.catalog.baseSlots(bytes, type.kind).some((s) => s.slot === slot);
  const overrides = overridesFor(sys, spec.catalog.assetRole).filter((o) => !(o.type === type.kind && o.slot === slot));
  if (baseHas) overrides.push({ type: type.kind, slot, name: "", erase: true });
  writeOverrides(ctx, sys, spec.catalog.assetRole, overrides);
}

// Add an asset from disk into the first free effective slot (a replace override on an unused slot).
function addAsset(spec: AssetMenuSpec, ctx: MenuContext, sys: SystemView, type: AssetTypeInfo): void {
  const bytes = assetRomBytes(ctx.stores.backend, sys.romPath);
  if (!bytes) return;
  const used = new Set(effectiveAssets(spec.catalog.baseSlots(bytes, type.kind), overridesFor(sys, spec.catalog.assetRole), type.kind, type.noun).map((r) => r.slot));
  let slot = 0;
  while (slot < type.maxSlots && used.has(slot)) slot++;
  if (slot >= type.maxSlots) return; // all slots full
  spec.replaceAsset(hostOf(ctx), sys, type, slot);
}

// One asset item: Export / Replace, plus Select (where the console has a live slot), Delete (kits only) and
// Remove Override (when overridden).
//
// Every asset type renders those verbs INLINE — `[0] TR-606   <  Export...  >`, Left/Right picking and Enter
// running — rather than as a submenu per slot, which made patching any one of them a four-level descent.
//
// Two markers, and they mean different things: `*` is the LIVE slot (what the cart is set to), `~` is an
// overridden one (its contents replaced from disk). A slot can be both.
function assetRow(
  spec: AssetMenuSpec,
  ctx: MenuContext,
  sys: SystemView,
  type: AssetTypeInfo,
  row: AssetSlotRow,
  build: MenuBuildContext,
): MenuItem {
  const id = `${spec.id}-${type.kind}-${row.slot}`;
  const selected = spec.selectedSlot?.(hostOf(ctx), sys, type.kind, build) ?? null;
  const verbs: MenuAction[] = [];
  // Select leads, so landing on a row offers the thing the list is FOR; it keeps the menu open so a run of
  // themes can be auditioned without reopening it each time. Absent on the slot already live - there is
  // nothing to select - which also stops it being the default verb on exactly the row where it is a no-op.
  if (spec.selectSlot && selected !== null && selected !== row.slot) {
    verbs.push({
      id: `${id}-select`,
      label: "Select",
      keepOpen: true,
      onSelect: () => spec.selectSlot!(hostOf(ctx), sys, type.kind, row.slot, build),
    });
  }
  verbs.push(
    {
      id: `${id}-export`,
      label: "Export...",
      onSelect: () => spec.exportAsset(hostOf(ctx), sys, type, row.slot, row.name),
    },
    { id: `${id}-replace`, label: "Replace...", onSelect: () => spec.replaceAsset(hostOf(ctx), sys, type, row.slot) },
  );
  if (type.addable) verbs.push({ id: `${id}-delete`, label: "Delete", onSelect: () => deleteAsset(spec, ctx, sys, type, row.slot) });
  if (row.overridden) verbs.push({ id: `${id}-remove`, label: "Remove Override", onSelect: () => removeOverride(spec, ctx, sys, type.kind, row.slot) });
  const marks = `${selected === row.slot ? "*" : ""}${row.overridden ? "~" : ""}`;
  return actionCycler(id, `[${row.slot}] ${row.name}${marks ? ` ${marks}` : ""}`, verbs);
}

// Build a console's asset submenus (one per asset type); empty when the ROM can't be read (e.g. headless). A
// kit type leads with an "Add..." item (+ separator) and its rows get a Delete; other types are a fixed
// base-slot list (Export / Replace / Remove-Override only).
export function assetMenu(spec: AssetMenuSpec, ctx: MenuContext, sys: SystemView): MenuItem[] {
  const bytes = assetRomBytes(ctx.stores.backend, sys.romPath);
  if (!bytes) return [];
  const overrides = overridesFor(sys, spec.catalog.assetRole);
  // A catalog may refine its types per-ROM (BlipToaster: single-kit on NROM, addable/16 on a banking cart).
  const types = spec.catalog.resolveTypes ? spec.catalog.resolveTypes(bytes) : spec.catalog.types;
  const build = buildContext(ctx);
  return types.map((type) => {
    const rows = effectiveAssets(spec.catalog.baseSlots(bytes, type.kind), overrides, type.kind, type.noun);
    const children: MenuItem[] = [];
    if (type.addable) {
      children.push(action(`${spec.id}-${type.kind}-add`, "Add...", () => addAsset(spec, ctx, sys, type)));
      children.push(separator(`${spec.id}-${type.kind}-add-sep`));
    }
    children.push(...rows.map((row) => assetRow(spec, ctx, sys, type, row, build)));
    return submenu(`${spec.id}-${type.kind}s`, type.title, children);
  });
}

// --- baking the overrides into the ROM ----------------------------------------------------------------
// The overrides are deliberately non-destructive, which leaves the project depending on asset files spread
// around the disk (a `.lsdprj` import is the sharpest case: every kit it brought in links back to that one
// file). These two rows make the cart self-contained by writing out the EFFECTIVE ROM, the exact image
// construct already hands the core: in place (and the now-redundant overrides leave the .rplg), or to a
// file of the user's choosing (the project untouched).

// The effective ROM, the overrides that couldn't be applied ("kit 5"), and whether the patcher RECOGNISED the
// image at all; null when the base can't be read. Reads the base FRESH rather than through assetRomBytes:
// this feeds a write, so it must not race a cache seeded before someone edited the ROM underneath us.
//
// `recognised` is reference identity, and that is exactly what it means: both patchers bail with `return
// baseBytes` when the image isn't their console's (a swapped-out file, an LSDj build too old to parse), while
// a recognised one always comes back as a fresh clone from rom.bytes(). That bail happens BEFORE the
// per-override loop, so it reports no skips - it is silently "applied nothing", which the caller must not
// mistake for success.
function bakeRom(
  spec: AssetMenuSpec,
  ctx: MenuContext,
  sys: SystemView,
): { bytes: Uint8Array; skipped: string[]; recognised: boolean } | null {
  const base = sys.romPath ? ctx.stores.backend.readFile(sys.romPath) : null;
  if (!base) return null;
  const skipped: string[] = [];
  const bytes = spec.catalog.applyRoleConfig(
    base,
    roleConfig(sys.roles, spec.catalog.assetRole),
    filesPngHost(ctx.stores.backend),
    (ov, message) => {
      skipped.push(`${ov.type} ${ov.slot}`);
      // The row label is what the overlay shows; the REASON ("cannot read /kits/moved.rkit") has nowhere to
      // go in one line of red text, and it is the half that says what to do about it. The role modules used
      // to log it themselves, from library code, whether or not anyone was listening - so it is logged here
      // instead, by the caller that asked to be told.
      console.log(`[${spec.id}-assets] skipped ${ov.type} slot ${ov.slot}: ${message}`);
    },
  );
  return { bytes, skipped, recognised: bytes !== base };
}

// Overwrite the base ROM with the effective image and drop the (now baked-in) overrides. Returns null on
// success, else the message the confirm overlay shows in red. This is the one irreversible write here, and
// clearing the list throws away links the user may still be able to repair, so it is STRICT: it aborts before
// writing anything unless the whole list genuinely made it into the image.
function patchRomInPlace(spec: AssetMenuSpec, ctx: MenuContext, sys: SystemView): string | null {
  const baked = bakeRom(spec, ctx, sys);
  if (!baked) return "Could not read the ROM";
  // Nothing was applied: the ROM on disk isn't one this console's patcher can read. Baking would write the
  // base back over itself and then drop every override, so refuse instead.
  if (!baked.recognised) return `Could not patch ${basename(sys.romPath)} - unrecognised ROM image`;
  if (baked.skipped.length) return `Could not apply ${baked.skipped.join(", ")} - fix or remove first`;
  if (!ctx.stores.backend.writeFileAtomic(sys.romPath, baked.bytes)) return `Could not write ${basename(sys.romPath)}`;
  invalidateAssetRom(sys.romPath);
  // No reloadSystem: the effective ROM is byte-identical to what the core is already running, so a cold boot
  // would cost the playback position and buy nothing. setRoleConfig re-renders the menu + marks the project
  // dirty on its own (a feature role is pure TS - see SystemsStore.setRoleConfig).
  //
  // `settings` is cleared with the overrides, and for the same reason: it is now IN the file, so keeping the
  // pin would only re-write the bytes it already matches - and would go on overriding a later hand-edit of the
  // ROM the user would expect to take effect. Consoles without that key are unaffected.
  ctx.stores.project.systems.setRoleConfig(sys.id, spec.catalog.assetRole, { overrides: [], settings: {} });
  return null;
}

// Write the effective ROM to a picked file. Best-effort (unlike the in-place bake): what lands is what the
// core is playing right now - including the case where the patcher recognised nothing and that IS the base
// ROM. Nothing on disk or in the project is at risk, so it stays silent on failure like every other
// Export... row.
function exportPatchedRom(spec: AssetMenuSpec, ctx: MenuContext, sys: SystemView): void {
  const defaultName = `${stem(sys.romPath)}-patched${extension(sys.romPath)}`;
  const opts = { title: "Export Patched ROM", patterns: romPatterns(), saving: true, defaultName };
  browseThen(hostOf(ctx), opts, (path) => {
    const baked = bakeRom(spec, ctx, sys);
    if (baked) ctx.stores.backend.writeFileAtomic(path, baked.bytes);
  });
}

// The two bake rows, greyed when there's nothing to bake. Both live at the tracker submenu's root (they're
// whole-ROM ops, not per-asset-type), below the asset submenus.
export function romPatchRows(spec: AssetMenuSpec, ctx: MenuContext, sys: SystemView): MenuItem[] {
  const config = roleConfig(sys.roles, spec.catalog.assetRole);
  // The catalog decides what counts as a pending edit: for most consoles that is a non-empty override list, but
  // BlipToaster also pins the cart's baked settings, and a bake that ignored those would grey the rows out with
  // real changes waiting (and then write an image missing them).
  const none = !(spec.catalog.hasEdits ? spec.catalog.hasEdits(config) : readAssetOverrides(config).length > 0);
  return [
    separator(`${spec.id}-patch-sep`),
    {
      id: `${spec.id}-patch-rom`,
      label: "Patch ROM in Place",
      kind: "prompt" as const,
      keepOpen: true,
      disabled: none,
      prompt: {
        title: `Overwrite ${basename(sys.romPath)} with the patched ROM?`,
        hint: "Enter to patch  |  Esc to cancel",
        confirm: true,
        onConfirm: () => patchRomInPlace(spec, ctx, sys),
      },
    },
    action(`${spec.id}-export-patched-rom`, "Export Patched ROM...", () => exportPatchedRom(spec, ctx, sys), none),
  ];
}
