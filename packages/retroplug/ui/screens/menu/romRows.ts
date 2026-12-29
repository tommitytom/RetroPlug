// The rows that bring a ROM in: Load, Add, Replace and Swap with their missing-pack offers, and From Installed
// Packs.

import { plain } from "../../../src/packs/index/text";
import { copyPackRom } from "../../../src/packs/roms/packRomCopy";
import type { PackRomEntry } from "../../../src/packs/roms/packRomList";
import { siblingRplgPath } from "../../../src/savPaths";
import type { ResolvedLoad, SelectionOutcome } from "../../../src/fileSelection";
import type { MenuItem } from "@retroplug/ui/menu";
import { action, infoRow, separator, submenu } from "@retroplug/ui/menu";
import type { MenuContext } from "./menuContext";

/** The shared "Load…" leaf (start + instance): browse a ROM/sav (resolve-only), then apply the pick behind
 *  the unsaved-changes guard — a sibling `<rom>.rplg` loads that project, a fresh ROM opens as a new project.
 *  Never mutates an existing instance (that's "Replace Instance"). Fire-and-forget; the store's change
 *  notification re-renders when it lands. */
export function runLoad(ctx: MenuContext): void {
  void ctx.stores.fileSelection.resolveLoad().then((r) => applyLoad(ctx, r));
}

// What a resolved Load does, whether the path came from the browser or from a pack ROM's copy.
export function applyLoad(ctx: MenuContext, r: ResolvedLoad): void {
  if (r.kind === "project") ctx.loadProject(r.path);
  else if (r.kind === "rom") ctx.loadRomAsProject(r.romPath, r.explicitSav);
  // A file nothing opens offers the pack that would (and loads then); any other error is a bad pair target and
  // silently no-ops, as before. Cancelled has nothing to apply.
  else if (r.kind === "error") {
    // The retry repeats resolveLoad's decision: a sibling project loads as that project, unless a save was paired.
    const retry = (): void => {
      const rplg = siblingRplgPath(r.path);
      if (!r.explicitSav && ctx.stores.backend.fileExists(rplg)) ctx.loadProject(rplg);
      else ctx.loadRomAsProject(r.path, r.explicitSav);
    };
    void ctx.offerRom?.(r.path, retry, "pick");
  }
}

// The three instance picks. A pick that fails on a ROM nothing opens offers the pack that would, and repeats itself
// once that pack is loaded, with the save it was paired with. The system a retry acts on is read at retry time: a live
// pack load can rebuild systems under new ids, and a system that is gone then ends the retry.
export async function browseAdd(ctx: MenuContext, parent: number): Promise<void> {
  offerAdd(ctx, parent, await ctx.stores.fileSelection.browseAdd(parent));
}

export function offerAdd(ctx: MenuContext, parent: number, r: SelectionOutcome): void {
  if (r.kind !== "error") return;
  const systems = ctx.stores.project.systems;
  const opts = r.explicitSav ? { explicitSav: r.explicitSav } : undefined;
  void ctx.offerRom?.(
    r.path,
    () => {
      const id = systems.addSystem(r.path, opts);
      const from = systems.currentId(parent);
      if (id !== null && from !== null) systems.inheritLinkGroup(id, from);
    },
    "pick",
  );
}

export async function browseReplace(ctx: MenuContext, target: number): Promise<void> {
  offerReplace(ctx, target, await ctx.stores.fileSelection.browseReplace(target));
}

export function offerReplace(ctx: MenuContext, target: number, r: SelectionOutcome): void {
  if (r.kind !== "error") return;
  const systems = ctx.stores.project.systems;
  const opts = r.explicitSav ? { explicitSav: r.explicitSav } : undefined;
  void ctx.offerRom?.(
    r.path,
    () => {
      const id = systems.currentId(target);
      if (id === null) return;
      const run = (): void => void systems.replaceSystem(systems.currentId(id) ?? id, r.path, opts);
      if (ctx.guardSongReplace) ctx.guardSongReplace(id, run);
      else run();
    },
    "pick",
  );
}

// "<Verb> From Installed Packs": a header row per loaded pack carrying a ROM, then a row per ROM ("<name> -
// <license>"); picking one copies it into the user's roms folder (packRomCopy.ts) and hands the copy to `open`.
// Absent when no loaded pack carries a ROM. Row ids join the pack id with `:`, which a pack id cannot hold, so two
// packs' ids never meet. `guard` wraps a ROM row (Replace's song guard).
export function fromPacksRows(
  ctx: MenuContext,
  id: string,
  label: string,
  open: (path: string) => void,
  guard?: (rowId: string, rowLabel: string, run: () => void) => MenuItem,
): MenuItem[] {
  const view = ctx.packRoms?.();
  if (!view || view.groups.length === 0) return [];
  const children: MenuItem[] = [];
  view.groups.forEach((g, gi) => {
    if (gi > 0) children.push(separator(`${id}:${g.id}:sep`));
    children.push(infoRow(`${id}:${g.id}`, `${plain(g.name)} ${g.version}`));
    g.roms.forEach((r: PackRomEntry, i) => {
      const pick = (): void => {
        const copy = copyPackRom(ctx.stores.backend, view.root, g, r);
        if ("refused" in copy) {
          const notice = { title: "ROM Not Copied", body: copy.refused };
          if (ctx.notify) ctx.notify(notice);
          else console.log(`${notice.title}: ${notice.body}`);
          return;
        }
        open(copy.path);
      };
      const rowId = `${id}:${g.id}:${i}`;
      const rowLabel = `${plain(r.name)} - ${plain(r.license)}`;
      children.push(guard ? guard(rowId, rowLabel, pick) : action(rowId, rowLabel, pick));
    });
  });
  return [submenu(id, label, children)];
}

export async function browseSwap(ctx: MenuContext, target: number): Promise<void> {
  const r = await ctx.stores.fileSelection.browseSwap(target);
  if (r.kind !== "error") return;
  const systems = ctx.stores.project.systems;
  void ctx.offerRom?.(
    r.path,
    () => {
      const id = systems.currentId(target);
      if (id !== null) systems.swapRom(id, r.path);
    },
    "pick",
  );
}
