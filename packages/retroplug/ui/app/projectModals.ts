// The project overlays' trees (see useProjectModals, which owns the pending state and the operations) -
// pure data, no React, so the pure-TS tests can check them, the same split as songImport / useSongImport.

import type { AppStores } from "../../src/appStores";
import type { LoadOutcome } from "../../src/projectStore";
import type { MissingFile } from "../../src/projectMissing";
import { basename } from "../../src/pathUtil";
import { SAV_PATTERNS } from "../../src/savPaths";
import { romPatterns } from "../../src/fileSelection";
import { missingPackText, type MissingPack } from "../../src/packs/needs";
import { unsavedRows } from "./unsavedRows";
import { button, infoRow, noticeTree, submenu, type MenuItem, type MenuTree } from "@retroplug/ui/menu";
import { plain } from "../../src/packs/index/text";
import { progressText, type DownloadState } from "../../src/packs/packIndexPage";
import { choiceLead, memberRows } from "../../src/packs/resolve/offerText";
import type { SetAnswer } from "../../src/packs/resolve/resolve";
import type { PackIndex } from "../../src/packs/index/indexFormat";
import type { OfferChoice, PackOffer } from "./offerState";

const SRAM_PATTERNS = SAV_PATTERNS; // .sav / .srm battery saves

// One overlay at a time: a discard confirm before a destructive New/Load, an OK notice, or the relink
// prompt for a project that loaded with files missing.
export type PendingModal =
  | { kind: "confirm"; proceed: () => void; saving?: boolean }
  // `then` runs from OK only: what a pack install's result was raised before (the ROM that waited for the pack).
  | { kind: "notice"; title: string; body: string; then?: () => void }
  // The packs a set would install, with each one's licence, and the choice of providers when a platform has several.
  | ({ kind: "packOffer" } & PackOffer)
  | { kind: "relink"; missing: MissingFile[] }
  // A load's packs it does not have (docs/downloadable-packs-m3-design.md section 8): what each covers, kept and saved.
  // `offers` (one per pack, undefined where the index has none) is set once the held or cached index has answered;
  // `index` is what they were computed from, so an offer's provider pick can resolve against it.
  // `checkError` is why the last Look Up Online... could not reach the index.
  | {
      kind: "missingPacks";
      packs: MissingPack[];
      offers?: readonly (SetAnswer | undefined)[];
      index?: PackIndex;
      checkError?: string;
    }
  // A recent SONG row's load, when the cart it lands on holds uncommitted working-song work. The row asked
  // to open song X; silently destroying song Y on the way is not what was agreed to.
  | { kind: "songDiscard"; song: string; working: string }
  // An op that REPLACES what one cart holds (a dropped .sav or ROM), when that cart's working song lives
  // outside its battery and is unsaved. `error` is set when "Save song first" could not store it.
  | { kind: "songReplace"; id: number; proceed: () => void; error?: string; saving?: boolean };

/** The missing-packs notice's place in the overlay order: at most one modal shows, so a notice waits for the one in
 *  front of it (a song-discard prompt) and a prompt raised over a showing notice sends it back to wait. */
export class NoticeQueue {
  private waiting: MissingPack[] | null = null;
  private showing: MissingPack[] | null = null;

  /** A load's notice, to show once nothing is in front of it; replaces any older one. */
  queue(packs: MissingPack[] | null): void {
    this.showing = null;
    this.waiting = packs;
  }

  /** The notice to raise now, or null; it counts as showing from here. */
  take(): MissingPack[] | null {
    const packs = this.waiting;
    this.waiting = null;
    this.showing = packs;
    return packs;
  }

  /** Another modal replaced the notice on screen: it waits for that one to clear. */
  covered(): void {
    if (this.showing) this.waiting = this.showing;
    this.showing = null;
  }

  /** A notice is waiting for the modal in front of it to clear. */
  hasWaiting(): boolean {
    return this.waiting !== null;
  }

  /** The modal on screen was dismissed. */
  dismissed(): void {
    this.showing = null;
  }
}

export interface ProjectModalHandlers {
  /** Route a load's outcome to the next overlay (a relink's load finishes through here too). */
  handleOutcome: (o: LoadOutcome) => void;
  /** Esc / Cancel: dismiss (withdrawing a held relink or song request). */
  onClose: () => void;
  /** "Discard & load": confirm the parked song request. */
  proceedSong: () => void;
  /** "Save song first": save system `id`'s working song into its battery and that to its .sav, then `proceed`. */
  saveSongThen: (id: number, proceed: () => void) => void;
  /** The New / Load confirm's Save: save the project (its working songs too), then `proceed`. */
  saveThen: (proceed: () => void) => void;
  /** The Missing Packs notice's Install from File...: pick a .rppack, install it, and say what happened. */
  installFromFile: () => void;
  /** The offer's Install on choice `key`: install its members and say what happened. */
  installChoice: (key: string) => void;
  /** The offer's provider button: `id` provides `platform` for choice `key`. */
  pickProvider: (key: string, platform: string, id: string) => void;
  /** The offer's Look Up Online...: fetch the index and recompute the offer. */
  lookUp: () => void;
  /** The Missing Packs notice's `Install <name>...` on pack `i`: open the offer for that pack. */
  installMissing: (i: number) => void;
  /** The Missing Packs notice's Look Up Online...: fetch the index and fill in its offers. */
  lookUpMissing: () => void;
  /** The download in flight (the pack store's), for the offer's progress row and its disabled Install. */
  download?: DownloadState;
  /** The pack index is being fetched (a Look Up Online...). */
  checking?: boolean;
}

/** Why a working song could not be saved, as a one-line readout. */
export const SONG_SAVE_REFUSED: Record<"full" | "format" | "corrupt" | "unwritable" | "busy", string> = {
  full: "Cart full - the song can't be saved",
  format: "Old save format - the song can't be saved",
  corrupt: "Damaged save - the song can't be saved",
  unwritable: "The battery couldn't be written",
  busy: "The cart kept writing its battery - try again",
};

/** The overlay tree for `pending`. Every button is keepOpen (the overlay owns dismissal itself), and
 *  read-only lines are infoRows, so the cursor opens on the FIRST BUTTON - which is therefore always the
 *  safe one: Menu puts the cursor there, and one stray Enter (or the second half of the double-tap that
 *  raised the prompt) runs it. */
export function buildProjectModal(pending: PendingModal, stores: AppStores, h: ProjectModalHandlers): MenuTree {
  const { handleOutcome, installFromFile, onClose, proceedSong, saveSongThen, saveThen } = h;
  if (pending.kind === "packOffer") return offerTree(pending, h);
  if (pending.kind === "confirm") {
    const { proceed, saving } = pending;
    // While its Save runs, Save and Don't Save are inert rather than disabled (a disabled Save would hand the cursor
    // to Don't Save): Don't Save pressed mid-save would start the new project, and the save would then resume and write
    // the NEW, empty project over the user's .rplg.
    const live = (onSelect: () => void) => (saving ? () => {} : onSelect);
    // Leads with WHAT is unsaved (the project file + each dirty battery's target .sav), greyed and skipped
    // by nav, so the user can see what Save writes / Don't Save throws away. Same block as the close guard.
    return {
      title: "Unsaved changes",
      items: [
        ...unsavedRows(stores.backend, stores.project),
        button("discard-save", saving ? "Saving..." : "Save", live(() => saveThen(proceed))),
        button("discard-nosave", "Don't Save", live(proceed)),
        button("discard-cancel", "Cancel", onClose),
      ],
    };
  }

  if (pending.kind === "songReplace") {
    const { id, proceed, error, saving } = pending;
    const go = (): void => {
      onClose();
      proceed();
    };
    // While a save is in flight only Cancel does anything: a second Save would run the op twice, and a
    // Discard would replace the cart out from under the write. The cursor opens on "Save song first", which
    // keeps the song either way.
    const busy = (onSelect: () => void) => (saving ? () => {} : onSelect);
    return {
      title: "Unsaved song",
      items: [
        infoRow("song-replace-what", saving ? "Saving the song..." : (error ?? "The working song has unsaved changes")),
        button("song-replace-save", "Save song first", busy(() => saveSongThen(id, proceed))),
        button("song-replace-discard", "Discard song", busy(go)),
        button("song-replace-cancel", "Cancel", onClose),
      ],
    };
  }

  if (pending.kind === "songDiscard") {
    const { song, working } = pending;
    // No "save first" here (unlike the Songs menu): the cart has only just booted, so this is a plain
    // proceed-or-cancel. Cancel leaves the project loaded showing whatever song the cart came up on, and
    // comes FIRST so the cursor opens on it: "Discard" destroys the working song and must be a choice.
    return {
      title: "Unsaved song",
      items: [
        infoRow("song-discard-what", `"${working}" has unsaved changes`),
        button("song-discard-cancel", "Keep current song", onClose),
        button("song-discard-go", `Discard & load "${song}"`, proceedSong),
      ],
    };
  }

  if (pending.kind === "missingPacks") {
    return {
      title: "Missing Packs",
      items: [
        ...pending.packs.map((p, i) => infoRow(`missing-pack-${i}`, missingPackText(p))),
        infoRow("missing-packs-kept", "Kept and saved unchanged"),
        button("missing-packs-ok", "OK", onClose),
        // After OK: the notice opens on its first button, which must be the safe one (a stray Enter opens no dialog).
        ...pending.packs.flatMap((p, i) =>
          pending.offers?.[i]
            ? [button(`missing-pack-install-${i}`, `Install ${plain(p.name)}...`, () => h.installMissing(i))]
            : [],
        ),
        button("missing-packs-install", "Install from File...", installFromFile),
        // The index answered and has nothing for any of them (or none is held): ask it online.
        ...(pending.offers && !pending.offers.some((o) => o) && !h.checking
          ? [button("missing-packs-lookup", "Look Up Online...", h.lookUpMissing)]
          : []),
        ...(h.checking ? [infoRow("missing-packs-checking", "Checking...")] : []),
        ...(pending.checkError && !h.checking ? [infoRow("missing-packs-check-error", pending.checkError)] : []),
      ],
    };
  }

  if (pending.kind === "notice") {
    const { then } = pending;
    return noticeTree("notice", pending.title, pending.body, then ? () => (onClose(), then()) : onClose);
  }

  // relink: one "Locate …" per missing file (the store auto-resolves folder-mates, so one pick often
  // clears the rest), then Cancel.
  const items = pending.missing.map((m, i) =>
    button(`relink-${i}`, `Locate ${basename(m.path) || m.itemKind}...`, () =>
      void stores.backend
        .openFileBrowser({ title: `Locate ${basename(m.path) || m.itemKind}`, patterns: m.itemKind === "rom" ? romPatterns() : SRAM_PATTERNS })
        .then((p) => {
          if (p) handleOutcome(stores.project.relink(m, p));
        }),
    ),
  );
  items.push(button("relink-cancel", "Cancel", onClose));
  return { title: "Missing files", items };
}

function choiceItems(c: OfferChoice, h: ProjectModalHandlers): MenuItem[] {
  const busy = h.download !== undefined;
  const a = c.answer;
  if ("refused" in a) return [infoRow(`offer-${c.key}-refused`, `Cannot install: ${plain(a.refused)}`)];
  if ("choice" in a) {
    const { platform, packs } = a.choice;
    return [
      infoRow(`offer-${c.key}-lead`, choiceLead(platform)),
      ...packs.map((id) =>
        button(`offer-${c.key}-pick-${id}`, plain(id), () => h.pickProvider(c.key, platform, id), busy),
      ),
    ];
  }
  // Only the asked pack, and it is installed already: nothing to install.
  if (a.members.length === 0 && a.installedAsked) {
    const { id, version } = a.installedAsked;
    const text = `${id} ${version} is installed already; it loads at the next launch.`;
    return [infoRow(`offer-${c.key}-installed`, plain(text))];
  }
  return [
    ...a.members.flatMap((m, i) => memberRows(m).map((row, j) => infoRow(`offer-${c.key}-${i}-${j}`, row))),
    button(
      `offer-${c.key}-install`,
      a.members.length > 1 ? `Install ${a.members.length} Packs` : "Install",
      () => h.installChoice(c.key),
      busy,
    ),
  ];
}

/** The pack offer's tree: Cancel first (the safe row), the lead, one submenu per choice, Look Up Online... when the
 *  offer can, and the download's progress while one runs. */
function offerTree(offer: PackOffer, h: ProjectModalHandlers): MenuTree {
  return {
    title: offer.title,
    items: [
      button("offer-cancel", "Cancel", h.onClose),
      ...offer.lead.map((l, i) => infoRow(`offer-lead-${i}`, l)),
      ...offer.choices.map((c) => submenu(`offer-${c.key}`, c.label, choiceItems(c, h))),
      ...(offer.lookUp ? [button("offer-lookup", "Look Up Online...", h.lookUp, h.download !== undefined)] : []),
      ...(h.checking ? [infoRow("offer-checking", "Checking...")] : []),
      ...(h.download ? [infoRow("offer-progress", progressText(h.download))] : []),
    ],
  };
}

/** What a notice does to the modal on screen: a modal with cleanup of its own (relink, song prompts, confirm) is not
 *  replaced and the notice is held for when it closes, and neither is a pack offer other than the one the notice
 *  answers (`ownToken`; a notice with none answers no offer); nothing, a notice, the missing-packs notice or the
 *  notice's own offer is replaced. */
export function offerNotice(
  pending: PendingModal | null,
  notice: { readonly title: string; readonly body: string; readonly then?: () => void },
  ownToken?: object,
): { readonly pending: PendingModal; readonly held: false } | { readonly pending: PendingModal; readonly held: true } {
  if (pending && pending.kind !== "notice" && pending.kind !== "missingPacks") {
    if (pending.kind !== "packOffer" || ownToken === undefined || pending.token !== ownToken) {
      return { pending, held: true };
    }
  }
  const shown: PendingModal = { kind: "notice", title: notice.title, body: notice.body };
  return { pending: notice.then ? { ...shown, then: notice.then } : shown, held: false };
}
