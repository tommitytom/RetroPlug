// The Project and Recent submenus, the Save Project label, and the audio routings a project offers.

import type { SystemView } from "../../../src/systemsStore";
import { MIDI_ROUTING_VALUES } from "@retroplug/core/midiRouting";
import { consoleOfPlatform } from "../../../src/consoles";
import { LAYOUT_VALUES, AUDIO_ROUTING_VALUES, type AudioRouting } from "../../../src/settingsEnums";
import { saveProjectInteractive } from "../../app/saveProjectInteractive";
import { hasUnsavedChanges, unsavedChanges } from "../../../src/unsavedChanges";
import { SONG_BLOCKED } from "../../app/unsavedRows";
import type { MenuItem } from "@retroplug/ui/menu";
import { action, browseThen, cycleInt, cycler, separator } from "@retroplug/ui/menu";
import { hostOf, type MenuContext } from "./menuContext";

// --- name tables (mirror the native enums, ported from legacy menuDefs.tsx) ---------------------------
const MIDI_ROUTING_NAMES = ["Send to All", "4 Ch / Inst", "1 Ch / Inst", "Ch -> Inst"];
// Indices 3..5 (channelSplit / pinSplit / stereoPinSplit) fan ONE system's channels across the 8 outputs,
// so they're offered only for a single system — and the two pin rows only for a NES, the only console
// with output pins to split (see validAudioRoutings). Native gates them the same way and is the
// authority. "Channels" / "Pins" deliberately match the System > Render submenu's SPLIT_LABELS: same
// concept, same words. "Stereo Pins" spends a whole output pair on each pin so a DAW that can only
// bus/FX whole stereo pairs can treat each one separately.
const AUDIO_ROUTING_NAMES = ["Stereo", "2 Ch / Inst", "1 Ch / Inst", "Channels", "Pins", "Stereo Pins"];

/** The NES-only routing modes: both pin splits. A GB has no 2A03 output pins to fan out. */
const NES_ONLY_ROUTINGS: readonly AudioRouting[] = ["pinSplit", "stereoPinSplit"];

/** Which routing modes the Audio Routing cycler offers for a project. UX only — native re-checks.
 *  A split needs exactly one system (a lone system has no link peers), and the pin rows additionally
 *  need an output layout that HAS pins, which is the console descriptor's own declaration (`splits.pins`: the NES).
 *  Mirrors `validSplits` (ui/host/render.ts), which gates the Render submenu on the same declaration. */
export function validAudioRoutings(systems: readonly Pick<SystemView, "platform">[]): AudioRouting[] {
  if (systems.length !== 1) return [...AUDIO_ROUTING_VALUES.slice(0, 3)];
  const all = [...AUDIO_ROUTING_VALUES];
  return consoleOfPlatform(systems[0].platform)?.splits?.pins
    ? all
    : all.filter((v) => !NES_ONLY_ROUTINGS.includes(v));
}
const LAYOUT_NAMES = ["Auto", "Row", "Column", "Grid"];

// Glob filters for the file dialogs (realBackend space-joins them for DPF).
const PROJECT_PATTERNS = ["*.rplg"]; // thin project (raw JSON) — the Save target
const ZIP_PATTERNS = ["*.rplg.zip"]; // exported project (PKZIP) — always `.rplg.zip`
const LOAD_PATTERNS = ["*.rplg", "*.rplg.zip"]; // load/locate accept either on-disk shape

/** "Save Project", with a trailing " *" when the project or any battery SRAM is unsaved (the same signal the
 *  close guard asks). The star is the file's established "modified" marker (cf. the asset-override rows). */
export function saveProjectLabel(ctx: MenuContext): string {
  if (!hasUnsavedChanges(ctx.stores.backend, ctx.stores.project)) return "Save Project";
  // A working song Save cannot store (a full cart, an old save format) stays unsaved however often the row
  // is pressed - say so here, where the press visibly did nothing, rather than only in the log.
  const blocked = unsavedChanges(ctx.stores.backend, ctx.stores.project).find((i) => i.kind === "song" && i.blocked);
  return blocked?.kind === "song" && blocked.blocked ? `Save Project * (song: ${SONG_BLOCKED[blocked.blocked]})` : "Save Project *";
}

export function projectChildren(ctx: MenuContext): MenuItem[] {
  const project = ctx.stores.project;
  const items: MenuItem[] = [];
  // Order: New → Load → Save → Save As → Export. New/Save/SaveAs/Export need a project (systems > 0); Load
  // is always available (even from an empty start menu, where it's the only file op).
  if (ctx.systems.length > 0) items.push(action("proj-new", "New Project", () => ctx.newProject()));
  // Load is guarded + outcome-aware via ctx.loadProject.
  items.push(action("proj-load", "Load Project...", () =>
    browseThen(hostOf(ctx), { title: "Load Project", patterns: LOAD_PATTERNS }, (p) => ctx.loadProject(p)),
  ));
  if (ctx.systems.length > 0) {
    // Save writes to the known path when there is one (else Save As covers it). Save As / Export browse
    // for a target; each store method already takes a resolved path.
    // Both go through saveProjectInteractive, which flushes each cart's battery first. Calling
    // project.save directly meant this row carried the unsaved-battery "*" in its own label and then
    // saved everything except the battery.
    if (project.currentPath()) items.push(action("proj-save", saveProjectLabel(ctx), () => void saveProjectInteractive(ctx.stores)));
    items.push(action("proj-saveas", "Save Project As...", () =>
      // Through the same save as every other route, so an unsaved work-RAM working song is saved into its
      // battery first - flushing and saving directly here skipped it, and the user believed they had saved.
      browseThen(
        hostOf(ctx),
        { title: "Save Project", patterns: PROJECT_PATTERNS, saving: true, defaultName: "project.rplg" },
        (p) => void saveProjectInteractive(ctx.stores, p),
      ),
    ));
    items.push(action("proj-export", "Export Zip...", () =>
      browseThen(
        hostOf(ctx),
        { title: "Export Zip", patterns: ZIP_PATTERNS, saving: true, defaultName: "project.rplg.zip" },
        (p) => project.export(p),
      ),
    ));
  }
  items.push(separator("proj-sep0"));
  // The project's own name - blank until the user types one here, and only then persisted in the .rplg.
  // Blank shows what the recents entry / titles fall back to: the name derived from the systems (the primary
  // cart's sav/rom stem). Clearing the field restores that fallback.
  if (ctx.systems.length > 0) {
    const own = project.name();
    const derived = project.displayName(); // == own when set; "" for an embedded cart (nothing to derive from)
    items.push({
      id: "proj-name",
      label: `Name: ${own || (derived ? `${derived} (auto)` : "(None)")}`,
      kind: "prompt",
      keepOpen: true,
      prompt: {
        title: "Project name:",
        hint: "Enter to set  |  empty to use the instance name  |  Esc to cancel",
        initial: own,
        onConfirm: (v: string) => {
          project.setName(v);
          return null;
        },
      },
    });
  }
  const audioRoutings = validAudioRoutings(ctx.systems);
  items.push(
    cycler("proj-layout", "Layout", LAYOUT_NAMES, Math.max(0, LAYOUT_VALUES.indexOf(ctx.settings.layout)), (n) => project.setLayout(LAYOUT_VALUES[n])),
    { id: "proj-zoom", label: `Zoom: ${ctx.settings.zoom === 0 ? "Default" : `${ctx.settings.zoom}x`}`, kind: "cycler", keepOpen: true, onSelect: () => project.setZoom(cycleInt(ctx.settings.zoom, 0, 6, 1)), onCycle: (dir) => project.setZoom(cycleInt(ctx.settings.zoom, 0, 6, dir)) },
    separator("proj-sep1"),
    cycler("proj-midi", "MIDI Routing", MIDI_ROUTING_NAMES, Math.max(0, MIDI_ROUTING_VALUES.indexOf(ctx.settings.midiRouting)), (n) => project.setMidiRouting(MIDI_ROUTING_VALUES[n])),
    // The split modes are single-system-only (and Pins NES-only), so the cycler offers a filtered list
    // and steps through THAT — not a prefix of the full table, since dropping Pins while keeping
    // Channels would otherwise shift the indices. The per-instance modes always stay; they're the
    // multi-system routes. Native is the authority and can't mis-route regardless; this is UX only.
    cycler(
      "proj-audio",
      "Audio Routing",
      audioRoutings.map((v) => AUDIO_ROUTING_NAMES[AUDIO_ROUTING_VALUES.indexOf(v)]),
      Math.max(0, audioRoutings.indexOf(ctx.settings.audioRouting)),
      (n) => project.setAudioRouting(audioRoutings[n]),
    ),
  );
  return items;
}

export function recentChildren(ctx: MenuContext): MenuItem[] {
  if (ctx.recent.length === 0) return [action("recent-none", "(No Recent Files)", () => {})];
  return ctx.recent.map((entry, i) => {
    // A single action row (no nested submenu): Enter loads the project WITH this row's song - or Locates it
    // when its file is gone; Del (onDelete) drops just this row, a hotkey the Menu drives off that field. A
    // project holds one row per song it has had loaded, so picking a row is "reopen that song". Label leads
    // with the song, then the project half: "SONG - project", ASCII " - " (the LVGL font has no emdash
    // glyph), matching the tracker window-title order. That half is whatever ProjectStore.recentName
    // resolved when the entry was recorded - the name the user gave the project, else its cart's
    // "<sav.ext> [<rom>]" identity, so a nameless entry reads "SONG - mysongs.sav [LSDj-v5.3.0]". A missing
    // entry is drawn yellow (warn) with a trailing " [!]".
    const base = entry.song ? `${entry.song} - ${entry.label}` : entry.label;
    const row: MenuItem = {
      id: `recent-${i}`,
      label: entry.missing ? `${base} [!]` : base,
      kind: "action",
      warn: entry.missing,
      onSelect: entry.missing
        ? () =>
            browseThen(
              hostOf(ctx),
              { title: "Locate Project", patterns: LOAD_PATTERNS },
              (p) => ctx.stores.recent.relink(entry.path, p),
            )
        : () => ctx.loadProject(entry.path, entry.song),
      onDelete: () => ctx.stores.recent.remove(entry.path, entry.song),
    };
    return row;
  });
}
