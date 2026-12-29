// A tracker's Songs submenu.

import type { SystemView } from "../../../src/systemsStore";
import { saveWorkingSong, songLoadWouldDiscard } from "../../../src/tracker/liveSav";
import { workingSongTargets } from "@retroplug/tracker/songCatalog";
import { SONG_BLOCKED } from "../../app/unsavedRows";
import type { SongMenuSpec } from "@retroplug/ui/contribution";
import type { MenuItem } from "@retroplug/ui/menu";
import { action, infoRow, separator, submenu } from "@retroplug/ui/menu";
import { hostOf, type MenuContext } from "./menuContext";

// LSDj song names are 8 chars from its own font: uppercase letters, digits and space. Distinct from
// sanitizeName (`@retroplug/core/path`), which builds a FILENAME (lowercase + dots are fine there, not here). The
// prompt pairs this with casing:"upper", so the field already shows what will be stored.
const isSongNameChar = (ch: string): boolean => /^[A-Z0-9 ]$/.test(ch);
const toSongName = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9 ]/g, "").trim().slice(0, 8);

// --- the shared Songs submenu (SongCatalog-driven) -------------------------------------------------
// LSDj + risa songs are both the BATTERY, not a ROM override: edits act on the live SRAM through the host's liveSongs
// group (readSram → byte-level catalog op → writeFileAtomic → loadSram cold-boot). One generic songMenu renders
// the structure over a SongCatalog — Load / Delete / reorder are its byte-ops; the console supplies the
// file-dialog actions (Export/Replace/Add, which own their formats). Reorder (Move Up/Down) rows show only
// when the catalog implements reorder — risa's positional records, or LSDj by swapping saved slots.
// The "Load..." row when loading would discard uncommitted work: a submenu whose children are the two real
// answers, with Esc/Back as cancel. The first child is an inert line naming the casualty, so the warning is
// visible without having to read the option labels - the same "say what is unsaved" convention the
// unsaved-changes prompt follows. (A submenu rather than PromptSpec because there are three answers and
// PromptSpec carries two.)
interface LoadGuard {
  spec: SongMenuSpec;
  ctx: MenuContext;
  sys: SystemView;
  sav: Uint8Array;
  workingLabel: string; // the working song whose unsaved changes loading would discard
  song: { index: number; name: string }; // the saved song picked to load
  doLoad: () => void;
}

function loadGuard({ spec, ctx, sys, sav, workingLabel, song, doLoad }: LoadGuard): MenuItem {
  const idp = `${spec.id}-song-${song.index}-load`;

  // Commit + load as ONE byte-level mutation, not two chained ones. mutateLiveSav cold-boots the core and
  // `loadSram` allocates a NEW system id, so a second call against the SystemView captured here would read
  // a dead id and silently do nothing - discarding the very work the user asked to save. One transform also
  // makes it atomic: either both land or the sav is untouched. Mirrors addLsdsngToSav's add-then-load.
  const saveAndLoad = (name?: string): boolean => {
    const ok = hostOf(ctx).liveSongs.mutate(sys, (bytes) => {
      const saved = spec.commitWorking?.(bytes, name);
      return saved ? spec.catalog.load(saved, song.index) : null;
    });
    if (ok) ctx.stores.project.recordSong(song.name);
    return ok;
  };

  const saveRow = ((): MenuItem => {
    // A working song OUTSIDE the battery (smsggdj) cannot be saved by a byte transform on the sav - it is
    // not in it. Save it the way the close prompt does (into the live battery, no reboot), then load the
    // picked song through the same request every Load goes through. Offered only when a dry run says the
    // cart can take it, and greyed with the real reason when not - this row used to say "no free slot"
    // on a cart with thirty.
    const catalog = spec.catalog;
    if (catalog.commitWorkingSong) {
      const systems = ctx.stores.project.systems;
      const image = systems.workingSongImage(sys.id);
      const dry = image ? catalog.commitWorkingSong(sav, image) : null;
      if (!dry || !dry.ok) {
        return infoRow(`${idp}-save-unavailable`, `Save Working Song & Load (${dry ? SONG_BLOCKED[dry.reason] : "nothing to save"})`);
      }
      return action(`${idp}-save`, "Save Working Song & Load", () => {
        void (async () => {
          const r = await saveWorkingSong(ctx.stores.backend, systems, sys).catch(() => null);
          if (!r || r.kind === "refused") {
            console.warn(`[songs] working song not saved${r ? `: ${r.reason}` : ""}; nothing loaded`);
            return;
          }
          ctx.stores.project.requestSong({ index: song.index, confirmed: true, systemId: sys.id });
          ctx.stores.project.settleSong();
        })();
      });
    }
    if (!spec.commitWorking || !(spec.canCommitWorking?.(sav) ?? true)) {
      // Not offerable: no such op, or the catalog can't take it (full). Say why rather than fail on click.
      return infoRow(`${idp}-save-unavailable`, "Save Working Song & Load (no free slot)");
    }
    if (!spec.workingNeedsName?.(sav)) {
      return action(`${idp}-save`, "Save Working Song & Load", () => void saveAndLoad());
    }
    return {
      id: `${idp}-save`,
      label: "Save Working Song & Load...",
      kind: "prompt",
      keepOpen: true,
      prompt: {
        title: "Save working song as:",
        initial: "UNTITLED",
        hint: "Enter to save + load  |  Esc to cancel",
        casing: "upper",
        filter: isSongNameChar,
        onConfirm: (value) => {
          const name = toSongName(value);
          if (!name) return "name required";
          return saveAndLoad(name) ? null : "couldn't save the working song";
        },
      },
    };
  })();

  return submenu(idp, "Load...", [
    infoRow(`${idp}-warn`, `"${workingLabel}" has unsaved changes`),
    separator(`${idp}-warn-sep`),
    saveRow,
    action(`${idp}-discard`, "Discard & Load", doLoad),
  ]);
}

export function songMenu(spec: SongMenuSpec, ctx: MenuContext, sys: SystemView): MenuItem {
  const cat = spec.catalog;
  const bytes = ctx.stores.project.systems.readSram(sys.id);
  const songs = bytes ? cat.list(bytes) : [];
  const last = songs.length - 1;
  // Would loading ANY song discard uncommitted work? One question per menu build, not per row - it's a
  // property of the working song, not of the row you're pointing at. Loading the song you're already on
  // still overwrites working memory from the stored slot, so every row is guarded, including that one.
  const ram = cat.workingSongOutsideBattery ? (ctx.stores.project.systems.readRam(sys.id) ?? undefined) : undefined;
  // Asked of the working song as an IMAGE (songLoadWouldDiscard), not of live RAM: inside a reset's boot
  // window the cart holds nothing yet but the song being carried back is real, and a RAM-only check turned
  // every row into a plain action there - Move Up then cold-booted the cart and dropped the carry.
  const discards = bytes ? songLoadWouldDiscard(ctx.stores.project.systems, sys) : false;
  const workingLabel = (bytes ? cat.workingName(bytes, ram) : null) || "the working song";
  // Every row below rewrites the battery and cold-boots the cart. On a console whose working song lives
  // OUTSIDE the battery that boot destroys it, so Delete / Replace / Move are as destructive as Load -
  // the assumption that only Load could lose work was LSDj's and risa's, not a universal one. When it
  // holds, this is false and nothing below changes.
  const rebootDiscards = (cat.workingSongOutsideBattery ?? false) && discards;
  const rebootWarning = ` ${workingLabel} has unsaved changes and the cart will restart - they will be lost.`;

  const rows: MenuItem[] = songs.map((s, i) => {
    const name = s.name || `Song ${s.index}`;
    // A REQUEST to the store, settled right here when the cart can take it - which for LSDj, risa and a
    // running smsggdj is now, so the menu keeps its immediacy - and by the frame tick otherwise: an
    // smsggdj that is still booting would have its song erased by that boot a moment after the write,
    // and used to be cold-booted blank instead. The store picks the live path (straight into work RAM, no
    // `.sav` rewrite, no reboot) or the cold-boot spine per console, and records the song's Recent row
    // itself, by NAME, so the row is at the top before the user gets back there. `confirmed`: this row was
    // already guarded (loadGuard below) or had nothing to guard, so the store must not ask again.
    const doLoad = (): void => {
      ctx.stores.project.requestSong({ index: s.index, confirmed: true, systemId: sys.id });
      ctx.stores.project.settleSong();
    };
    const items: MenuItem[] = [
      // Clean working song: load outright - a confirm that fires when nothing would be lost is worse than
      // none, because it trains people to dismiss it. Dirty: a submenu of the two ways forward, where
      // backing out (Esc) IS the cancel. A submenu rather than a yes/no prompt because there are three
      // answers and PromptSpec only carries two.
      discards ? loadGuard({ spec, ctx, sys, sav: bytes!, workingLabel, song: s, doLoad }) : action(`${spec.id}-song-${s.index}-load`, "Load...", doLoad),
      action(`${spec.id}-song-${s.index}-export`, "Export...", () => spec.exportSong(hostOf(ctx), sys, s.index, name)),
      // Replace overwrites a SAVED slot - the durable copy, gone with no undo - so it always confirms,
      // whatever the working song's state. Confirm first, then browse: the picker is the console's own
      // (it owns the file formats), and a cancel there simply does nothing.
      {
        id: `${spec.id}-song-${s.index}-replace`,
        label: "Replace...",
        kind: "prompt" as const,
        keepOpen: true,
        prompt: {
          title: `Replace saved song "${name}"?${rebootDiscards ? rebootWarning : ""}`,
          hint: "Enter to pick a file  |  Esc to cancel",
          confirm: true,
          onConfirm: () => {
            spec.replaceSong(hostOf(ctx), sys, s.index);
            return null;
          },
        },
      },
    ];
    if (cat.reorder) {
      // reorder takes LIST POSITIONS (index into the rendered list), not the row's `index` — they coincide
      // for a positional catalog (risa) but not for LSDj's sparse slot numbers.
      // Reordering normally gets no confirm, and shouldn't: it is cheap, reversible and repeated, so a
      // prompt on every nudge would be pure friction. When the reboot costs the working song it is
      // neither cheap nor reversible, so it gains one for exactly that case and no other.
      const move = (dir: "up" | "down", to: number, disabled: boolean): MenuItem => {
        const label = dir === "up" ? "Move Up" : "Move Down";
        const id = `${spec.id}-song-${s.index}-${dir}`;
        const run = (): void => {
          hostOf(ctx).liveSongs.mutate(sys, (sav) => cat.reorder!(sav, i, to));
        };
        if (disabled || !rebootDiscards) return action(id, label, run, disabled);
        return {
          id,
          label,
          kind: "prompt" as const,
          keepOpen: true,
          prompt: {
            title: `${label}?${rebootWarning}`,
            hint: "Enter to continue  |  Esc to cancel",
            confirm: true,
            onConfirm: () => {
              run();
              return null;
            },
          },
        };
      };
      items.push(move("up", i - 1, i === 0));
      items.push(move("down", i + 1, i === last));
    }
    items.push({
      id: `${spec.id}-song-${s.index}-delete`,
      label: "Delete",
      kind: "prompt" as const,
      keepOpen: true,
      prompt: {
        title: `Delete song "${name}"?${rebootDiscards ? rebootWarning : ""}`,
        hint: "Enter to delete  |  Esc to cancel",
        confirm: true,
        onConfirm: () => {
          hostOf(ctx).liveSongs.mutate(sys, (sav) => cat.delete(sav, s.index));
          return null;
        },
      },
    });
    return submenu(`${spec.id}-song-${s.index}`, `[${s.index}] ${name}`, items);
  });
  const body = rows.length ? rows : [infoRow(`${spec.id}-song-none`, "(no saved songs)")];
  // The live working song, surfaced as a synthetic top row when (and only when) it holds work no saved slot
  // has (`discards`, the same content-level question the load guard asks). That covers both a cart whose song
  // lives only in working memory and the far commoner "loaded a song and edited it" state; a working song
  // that merely matches a slot gets no row, because it is already listed AS that slot. It's not a catalog
  // index, so it gets its own actions (save / Export), never Load/Delete/reorder.
  const working = discards && bytes ? cat.workingSong?.(bytes) : null;
  const workingRows: MenuItem[] = [];
  if (working) {
    const wName = working.name || "Working Song";
    const wItems: MenuItem[] = [];
    // An UNLINKED working song names no slot, so saving it can only append - and when a saved song already
    // carries its name, that append is a second "SUNDOWNS" next to the first, which is the duplicate this
    // whole row exists to avoid. Offer those same-named slots as explicit overwrite targets first. Advisory,
    // never automatic: 8-char names aren't unique and overwriting a saved song has no undo, so the menu lists
    // the candidates by slot and the user picks. (A LINKED song already knows its slot and skips all this.)
    if (!working.linked && cat.saveWorkingToSlot) {
      for (const t of workingSongTargets(cat, bytes!)) {
        wItems.push(
          action(`${spec.id}-song-working-save-${t.index}`, `Save Changes to [${t.index}] ${t.name}`, () => {
            hostOf(ctx).liveSongs.mutate(sys, (sav) => cat.saveWorkingToSlot!(sav, t.index));
          }),
        );
      }
    }
    // Name the save by what it does, since the row now shows in both states and the two differ in a way the
    // user cares about: a LINKED song overwrites the slot it came from, an unlinked one grows the catalog.
    if (spec.saveWorkingToCatalog)
      wItems.push(
        action(`${spec.id}-song-working-save`, working.linked ? "Save Changes" : "Save as New Song", () =>
          spec.saveWorkingToCatalog!(hostOf(ctx), sys),
        ),
      );
    if (spec.exportWorking)
      wItems.push(
        action(`${spec.id}-song-working-export`, "Export...", () => spec.exportWorking!(hostOf(ctx), sys, wName)),
      );
    // "(unsaved)" is what separates this row from the identically-named slot row below it when the song is
    // linked - without it the two read as two songs rather than one song and its uncommitted edits.
    workingRows.push(submenu(`${spec.id}-song-working`, `[working] ${wName} (unsaved)`, wItems), separator(`${spec.id}-song-working-sep`));
  }
  // Add reaches the battery too, so it reboots as well - the file picker it opens makes that easy to
  // forget. Confirm BEFORE browsing: cancelling in the picker then costs nothing, and a prompt after the
  // user has already chosen a file reads as a second, redundant question.
  const addRow = rebootDiscards
    ? {
        id: `${spec.id}-song-add`,
        label: "Add...",
        kind: "prompt" as const,
        keepOpen: true,
        prompt: {
          title: `Add a song?${rebootWarning}`,
          hint: "Enter to pick a file  |  Esc to cancel",
          confirm: true,
          onConfirm: () => {
            spec.addSong(hostOf(ctx), sys);
            return null;
          },
        },
      }
    : action(`${spec.id}-song-add`, "Add...", () => spec.addSong(hostOf(ctx), sys));
  return submenu(`${spec.id}-songs`, "Songs", [...workingRows, addRow, separator(`${spec.id}-song-add-sep`), ...body]);
}
