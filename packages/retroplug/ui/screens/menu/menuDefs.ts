// The menu trees, ported from legacy menuDefs.tsx. Every leaf drives a store method; current
// values are baked into labels and recomputed each render (there's no separate "checked" state — the
// label IS the display). The bindings editor is no longer deferred - it is `bindingsChildren` in bindingsMenu.ts,
// a profile switcher plus a capture row per button.

import type { SystemView } from "../../../src/systemsStore";
import { firstWinsMenuIds, menuPlacement } from "../../host/menuContributions";
import { suggestionLabel } from "../../app/packHints";
import { memberRows } from "../../../src/packs/resolve/offerText";
import { plain } from "../../../src/packs/index/text";
import { stem, basename } from "../../../src/pathUtil";
import { needText, roleNeedText } from "../../../src/packs/needs";
import { embeddedRomOf, embeddedRoms } from "../../../src/embeds";
import type { TrackerIntegration } from "@retroplug/tracker/trackerIntegration";
import { resolveTracker } from "../../../src/trackerRegistry";
import type { HostBackend, ControlPlaneBackend } from "../../../src/backend";
import { saveProjectInteractive } from "../../app/saveProjectInteractive";
import type { MenuItem, MenuTree } from "@retroplug/ui/menu";
import { noteStorages } from "../../views/files/filesState";
import { action, infoRow, separator, submenu } from "@retroplug/ui/menu";
import { trackerVersionSupported, buildContext } from "./assetRom";
import { hostOf, type MenuContext } from "./menuContext";
import { isStandalone, songGuardedAction } from "./menuHelpers";
import { saveProjectLabel, projectChildren, recentChildren } from "./projectMenu";
import { runLoad, applyLoad, browseAdd, offerAdd, browseReplace, offerReplace, fromPacksRows } from "./romRows";
import { settingsChildren } from "./settingsMenu";
import { systemChildren } from "./systemMenu";
import { trackerChildren } from "./trackerMenu";

export type { MenuContext } from "./menuContext";
export { validAudioRoutings } from "./projectMenu";

// --- top-level builders -------------------------------------------------------------------------------

/** The ROM's own internal name is a full-file scan (LSDj title / risa "RISA V" marker); cache it per
 *  romPath so the per-render title composition doesn't re-scan a 512 KB ROM. A given path's ROM is stable
 *  (the asset caches make the same assumption). */
const cartRomNameCache = new Map<string, string | null>();
function cartRomName(backend: Pick<HostBackend, "readFile">, tracker: TrackerIntegration, romPath: string): string | null {
  const key = `${tracker.id}:${romPath}`;
  if (cartRomNameCache.has(key)) return cartRomNameCache.get(key) ?? null;
  const rom = romPath ? backend.readFile(romPath) : null;
  const name = rom ? tracker.romName(rom) : null;
  cartRomNameCache.set(key, name);
  return name;
}

/** The title subtitle for a tracker cart (LSDj / risa): the WORKING song name, then the ROM's OWN name (its
 *  internal title / version marker, NOT the on-disk filename) — e.g. "MYSONG - LSDj v9.4.2". Either piece is
 *  dropped when absent (no song loaded / an unversioned ROM). null for a non-tracker system, so the caller
 *  keeps its default project/rom-stem title. */
export function trackerCartLabel(backend: Pick<ControlPlaneBackend, "readFile" | "readSram" | "readRam">, sys: SystemView): string | null {
  const tracker = resolveTracker(sys.roles);
  if (!tracker) return null;
  const romName = cartRomName(backend, tracker, sys.romPath);
  const sram = backend.readSram(sys.id);
  // The window title is the most visible place the working song is named, and for smsggdj the only
  // source is the cart's own song_name in work RAM. An asset-only cart (BlipToaster) has no battery to name.
  const song = sram && tracker.songs ? tracker.songs.workingName(sram, backend.readRam(sys.id) ?? undefined) : null;
  const segs = [song, romName].filter((s): s is string => !!s);
  return segs.length ? segs.join(" - ") : null;
}

/** The standalone OS window title: "RetroPlug v<version> - <subtitle>". The subtitle is the tracker cart
 *  label ("<song> - <ROM name>") when given, else the project name; empty segments are dropped, so a
 *  nameless project shows just "RetroPlug v<version>". */
export function composeWindowTitle(version: string, project: string, cart?: string | null): string {
  const base = version ? `RetroPlug v${version}` : "RetroPlug";
  const subtitle = cart || project; // a tracker cart's "song - ROM name" supersedes the project name
  return subtitle ? `${base} - ${subtitle}` : base;
}

/** The instance-menu title. For a tracker cart: "RetroPlug v<version> - <song> - <ROM name>" (the cart's
 *  own name, not the filename). Otherwise "RetroPlug v<version> - <project> - <rom>", where ROM = the file
 *  stem, or the embedded ROM's OWN short name ("mGB" for the synth, its declaration's shortLabel), dropped when it
 *  equals the project name so it isn't shown twice. */
function instanceTitle(ctx: MenuContext, sys: SystemView): string {
  const base = ctx.version ? `RetroPlug v${ctx.version}` : "RetroPlug";
  const cart = trackerCartLabel(ctx.stores.backend, sys);
  if (cart) return `${base} - ${cart}`;
  const project = ctx.stores.project.displayName(); // the user's name, else the one derived from the systems
  const embed = sys.embeddedRom ? embeddedRomOf(sys.embeddedRom) : undefined;
  const rom = embed ? embed.shortLabel ?? embed.label : stem(sys.romPath);
  const segs = [base];
  if (project) segs.push(project);
  if (rom && rom !== project) segs.push(rom);
  return segs.join(" - ");
}

/** A placeholder's menu (docs/downloadable-packs-m3-design.md section 8): what it needs, then Remove, its only edit. */
function placeholderMenu(ctx: MenuContext, sys: SystemView): MenuTree {
  const reasons = [...new Set((sys.placeholder?.needs ?? []).map(needText))];
  const items: MenuItem[] = [
    ...reasons.map((reason, i) => ({ ...infoRow(`inst-needs-${i}`, reason), warn: true })),
    separator("inst-sep-needs"),
    action("inst-remove", "Remove Instance", () => ctx.stores.project.systems.removeSystem(sys.id)),
  ];
  const base = ctx.version ? `RetroPlug v${ctx.version}` : "RetroPlug";
  const rom = basename(sys.romPath) || sys.embeddedRom;
  return { title: rom ? `${base} - ${rom}` : base, items };
}

/** The Suggested Pack rows of a system's menu: one per cart pack the held index has for its ROM, unless the user
 *  dismissed the ROM, behind a separator. The row is a submenu of the set's members, Install... (the offer modal with
 *  that set) and Don't Suggest. */
function suggestedPackRows(ctx: MenuContext, sys: SystemView): MenuItem[] {
  if (sys.placeholder || sys.embedded || sys.romPath === "") return [];
  const hint = ctx.packHints?.(sys.romPath);
  if (!hint || ctx.userConfig.packs.dismissedHints.includes(hint.sha)) return [];
  const file = basename(sys.romPath);
  const rows = hint.suggestions.map((s) =>
    submenu(`inst-suggest-${s.id}`, suggestionLabel(s), [
      ...s.members.flatMap((m, i) => memberRows(m).map((t, j) => infoRow(`inst-suggest-${s.id}-m${i}-${j}`, t))),
      action(`inst-suggest-${s.id}-install`, "Install...", () =>
        ctx.offerPacks?.({
          title: "Suggested Pack",
          lead: [`${plain(s.name)} adds to ${plain(file)}.`],
          choices: [{ key: `cart:${s.id}`, label: plain(`${s.name} ${s.version}`), answer: { members: s.members } }],
          providers: {},
        }),
      ),
      action(`inst-suggest-${s.id}-dismiss`, "Don't Suggest for This ROM", () => {
        ctx.stores.userConfig.dismissPackHint(hint.sha);
      }),
    ]),
  );
  return rows.length > 0 ? [separator("inst-sep-suggest"), ...rows] : [];
}

export function buildInstanceMenu(ctx: MenuContext): MenuTree {
  const sys = ctx.system!;
  if (sys.placeholder) return placeholderMenu(ctx, sys);
  const systems = ctx.stores.project.systems;
  const multi = ctx.systems.length > 1; // Replace / Remove / Link Group are peer-only rows
  // The tracker submenu (LSDj / risa / …) — one generic branch, gated on the marker role the ROM sniffed.
  const tracker = resolveTracker(sys.roles);
  // The tracker submenu, then the contributed device entries in product order (Launchpad, then N8 Pro): both drive
  // real hardware, so they belong beside the trackers rather than buried in Settings, and an entry whose device is
  // not here contributes nothing and hides itself.
  const block: MenuItem[] = [
    ...(tracker
      ? [
          trackerVersionSupported(tracker, ctx.stores.backend, sys.romPath)
            ? submenu(`inst-${tracker.id}`, tracker.label, trackerChildren(tracker, ctx, sys))
            : infoRow(`inst-${tracker.id}`, `${tracker.label} (Unsupported Version)`),
        ]
      : []),
    ...menuPlacement("instance.devices", hostOf(ctx), sys, buildContext(ctx)),
  ];
  const items: MenuItem[] = [
      // "Load…" is a project-level op (load the sibling project / new project from the ROM) — it never
      // swaps this instance. Swapping a single instance in place is "Replace Instance".
      action("inst-load", "Load...", () => runLoad(ctx)),
      ...fromPacksRows(ctx, "inst-load-packs", "Load From Installed Packs", (p) =>
        applyLoad(ctx, ctx.stores.fileSelection.resolvePath(p)),
      ),
      action("inst-save", saveProjectLabel(ctx), () => void saveProjectInteractive(ctx.stores)),
      action("inst-new", "New Project", () => ctx.newProject()),
      submenu("inst-recent", "Recent", recentChildren(ctx)),
      // The tracker submenu and the contributed device entries share the block right under Recent, fenced by a
      // separator on each side (the one below here, and inst-sep-top). The fence appears when anything in it does.
      ...(block.length > 0 ? [separator("inst-sep-tracker"), ...block] : []),
      separator("inst-sep-top"),
      submenu("inst-system", "System", systemChildren(ctx, sys), () => {
        // Ask which storages the system presents; the menu rebuilds when the answer changes the cache.
        hostOf(ctx)
          .systems.storages(sys.id)
          .then((list) => noteStorages(sys.id, list.length), () => noteStorages(sys.id, 0));
      }),
      submenu("inst-project", "Project", projectChildren(ctx)),
      submenu("inst-settings", "Settings", settingsChildren(ctx)),
      // The host-transport readout (the MIDI Clock submenu) fences itself and sits BETWEEN the two groups, belonging to
      // neither: the midi package builds it at the `instance.clock` placement, and a host with no transport contributes
      // nothing.
      ...menuPlacement("instance.clock", hostOf(ctx), sys, buildContext(ctx)),
      separator("inst-sep1"),
      action("inst-add", "Add Instance", () => void browseAdd(ctx, sys.id)),
      ...fromPacksRows(ctx, "inst-add-packs", "Add From Installed Packs", (p) =>
        offerAdd(ctx, sys.id, ctx.stores.fileSelection.addPath(p, sys.id)),
      ),
      action("inst-dup", "Duplicate Instance", () => {
        const id = systems.duplicateSystem(sys.id);
        if (id != null) systems.inheritLinkGroup(id, sys.id);
      }),
      // Replace / Remove only make sense with a peer instance: hidden for a lone instance.
      ...(multi
        ? [
            songGuardedAction(ctx, sys, "inst-replace", "Replace Instance", () => void browseReplace(ctx, sys.id)),
            ...fromPacksRows(
              ctx,
              "inst-replace-packs",
              "Replace From Installed Packs",
              (p) => offerReplace(ctx, sys.id, ctx.stores.fileSelection.replacePath(sys.id, p)),
              (rowId, rowLabel, run) => songGuardedAction(ctx, sys, rowId, rowLabel, run),
            ),
            songGuardedAction(ctx, sys, "inst-remove", "Remove Instance", () => systems.removeSystem(sys.id)),
          ]
        : []),
      // The instance footer: what a console contributes after Remove Instance and before Exit (the Game Boy's Link
      // Group, a peer-only row), so a console's own rows sit with the instance's rather than in its System submenu.
      ...menuPlacement("instance.footer", hostOf(ctx), sys, buildContext(ctx)),
      ...suggestedPackRows(ctx, sys),
      ...(isStandalone() ? [separator("inst-sep-exit"), action("inst-exit", "Exit RetroPlug", () => ctx.requestExit())] : []),
      // Deferred: About panel.
  ];
  // A duplicate id here would replace the row a user can see (the menu is keyed by id), and a hand-edited asset
  // override can produce one: the first row is kept, the later ones are reported, and the menu still renders.
  // A role the graph cannot place, its pack missing or refused, is marked at the top of the menu in the warning style
  // (docs/downloadable-packs-m3-design.md section 8): read-only, so the cursor opens on the first real row.
  const missing: MenuItem[] = (sys.missingRoles ?? []).map((need, i) => ({
    ...infoRow(`inst-missing-${i}`, `${roleNeedText(need)} [!]`),
    warn: true,
  }));
  const unique = firstWinsMenuIds([...missing, ...items], `the ${sys.platform} instance menu`);
  return { title: instanceTitle(ctx, sys), items: unique };
}

export function buildStartMenu(ctx: MenuContext): MenuTree {
  const items: MenuItem[] = [
      submenu("start-recent", "Recent", recentChildren(ctx)),
      action("start-load", "Load...", () => runLoad(ctx)),
      ...fromPacksRows(ctx, "start-load-packs", "Load From Installed Packs", (p) =>
        applyLoad(ctx, ctx.stores.fileSelection.resolvePath(p)),
      ),
      // One row per embedded ROM the product's packages declare (mGB's synth today), its label from the declaration, so
      // the menu names no cart. The action's id keeps the embedded id, which is what a menu test keys on.
      ...embeddedRoms().map((embed) =>
        action(`start-${embed.id}`, `Load ${embed.label}`, () => ctx.stores.project.systems.loadEmbedded(embed.id)),
      ),
      // A device's start-menu block (the N8 Pro's today), in its own fenced block mirroring the instance menu's
      // tracker block: its streaming + card ops need no loaded system, so the cart can be configured - or a ROM
      // loaded onto it - before anything is opened in RetroPlug.
      ...menuPlacement("start", hostOf(ctx), null, buildContext(ctx)),
      separator("start-sep0"),
      submenu("start-project", "Project", projectChildren(ctx)),
      submenu("start-settings", "Settings", settingsChildren(ctx)),
      ...(isStandalone() ? [separator("start-sep-exit"), action("start-exit", "Exit RetroPlug", () => ctx.requestExit())] : []),
      // Deferred: About panel.
  ];
  const unique = firstWinsMenuIds(items, "the start menu");
  return { title: ctx.version ? `RetroPlug v${ctx.version}` : "RetroPlug", items: unique };
}
