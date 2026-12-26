// useProjectModals — the app-level overlays around New Project / Load Project.
//
// Two gaps this closes: (1) New/Load used to discard unsaved work with no prompt; (2) project.load()'s
// LoadOutcome (incompatible / missing / error) was voided at every call site, so a project saved by a
// newer build, or one whose ROM/sav moved, failed silently. This owns a single modal at a time and the
// guarded operations the menu drives (ctx.newProject / ctx.loadProject).
//
// Load outcomes arrive AFTER the file dialog closes (the menu is gone by then), so they surface as a
// full-window overlay - App renders its tree above everything, exactly like the close-guard prompt. The
// overlay is a plain MenuTree (data), rebuilt each render from the pending state, so its handlers never
// go stale. Mirrors useCloseGuard's Save/Discard/Cancel flow via the shared saveProjectInteractive.
//
// It also owns the settling of a SONG REQUEST (ProjectStore.requestSong): the song a Recent row asked
// for, or one the Songs menu picked. The store parks the request and applies it on the first tick the
// cart can take it, which for a console whose working song is work RAM (smsggdj) is after its boot, not
// the frame the project loaded; this hook is what ticks it, and what raises the discard prompt when the
// store reports that loading would destroy unsaved work.

import { useEffect, useRef, useState } from "react";

import type { AppStores } from "../../src/appStores";
import type { LoadOutcome, ProjectStore } from "../../src/projectStore";
import { hasUnsavedChanges } from "../../src/unsavedChanges";
import { savEditWouldDiscard, saveWorkingSong } from "../../src/tracker/liveSav";
import { flushDirtySram } from "../../src/sramAutoSave";
import { useNativeEvent } from "@retroplug/ui-react";
import type { Overlay } from "./overlay";
import { buildProjectModal, NoticeQueue, offerNotice, SONG_SAVE_REFUSED, type PendingModal } from "./projectModals";
import { saveProjectInteractive } from "./saveProjectInteractive";
import { packActions } from "./packActions";
import type { Notice } from "../../src/packs/packSettings";
import { setInstallNotice } from "../../src/packs/resolve/offerText";
import {
  canRaiseOffer,
  installReady,
  lookUpLanded,
  type OfferChoice,
  pickProvider as pickProviderOf,
  resolveMissing,
  resultNotice,
  romChoices,
  unopened,
  type PackOffer,
} from "./offerState";
import { checkNow, heldOrCached, installMembers, snapshot as packIndexSnapshot } from "./packIndex";
import type { MissingPack } from "../../src/packs/needs";
import type { PackIndex } from "../../src/packs/index/indexFormat";
import { plain } from "../../src/packs/index/text";
import { missingPackOffers, packsForRom, type RomAnswer, type SetAnswer } from "../../src/packs/resolve/resolve";
import { fileRangeReader } from "../../src/packs/resolve/fileReader";
import { romOfferLead } from "../../src/packs/resolve/offerText";
import { resolveContext } from "../../src/packs/resolve/context";

export interface ProjectModals extends Overlay {
  /** Start a new project, guarding unsaved changes first. */
  newProject: () => void;
  /** Load `path`, guarding unsaved changes first and surfacing the outcome. `song` (a recent row's) is
   *  loaded into the cart once the project lands, so picking a song row reopens that song. */
  loadProject: (path: string, song?: string) => void;
  /** Open `romPath` as a fresh project (with an optional paired sav), guarding unsaved changes first. */
  loadRomAsProject: (romPath: string, explicitSav?: string) => void;
  /** Run `proceed` (an op that replaces what system `id` holds), first offering to save its working song
   *  when that song lives outside the battery and is unsaved - the drop-target twin of the menu's guarded
   *  rows. Runs it straight away otherwise. */
  guardSongReplace: (id: number, proceed: () => void) => void;
  /** Show a notice in front of the app (Settings > Packs' answers). `then` runs from its OK only. */
  notify: (notice: Notice & { readonly then?: () => void }) => void;
  /** Raise the pack offer over nothing, a notice or Missing Packs; over any other modal it is dropped (logged). */
  offerPacks: (offer: PackOffer) => void;
  /** `path` is a ROM no installed pack opens: offer the pack that would, and run `retry` once it is installed and
   *  loaded. A `pick` always offers (naming what is missing when the index has no answer); a `drop` only when the held
   *  or cached index has a pack for the file. */
  offerRom: (path: string, retry: () => void, from: "pick" | "drop") => Promise<boolean>;
}

/** What the index has for `path`, read from the file. */
async function answerFor(index: PackIndex, path: string): Promise<RomAnswer> {
  const reader = fileRangeReader(path);
  try {
    return await packsForRom(index, resolveContext(), path, reader);
  } finally {
    await reader.close();
  }
}

/** The project revision the missing-packs notice last showed for, per store: once per project, whether the load came
 *  through a menu here or (in the plugin) through the control plane before the editor opened. Spent only when the
 *  notice is actually displayed. */
const noticeRevision = new WeakMap<ProjectStore, number>();

export function useProjectModals(stores: AppStores): ProjectModals {
  const [pending, setPending] = useState<PendingModal | null>(null);
  const project = stores.project;
  // The song a recent row asked for, held until its load actually lands. A ref (not state) because it must
  // survive the relink round-trip - locate the missing ROM, and the song still gets loaded - without
  // re-rendering anything itself.
  const pendingSong = useRef<string>("");
  // Bumped whenever an overlay is dismissed. A save started from an overlay is async (it waits for the
  // battery write to land), and what runs after it must not outlive the overlay: Cancel pressed while it
  // was in flight used to be followed by the save landing and running the very op the user cancelled.
  const modalEpoch = useRef(0);
  // The missing-packs notice waiting for the modal in front of it (a song-discard prompt) to clear, and the one on
  // screen now (a prompt raised over it sends it back to the queue).
  const notices = useRef(new NoticeQueue());

  // A pack installed since the queued notice was made: what it lists is out of date, so it is read again when it shows
  // (and not at all when nothing is missing any more).
  const staleNotice = useRef(false);

  // The index's answer for each missing pack, once the held or cached index is read (never the network): the notice
  // shows at once and its Install rows fill in when this lands, if the notice is still the modal on screen.
  const lastOffers = useRef<{
    packs: MissingPack[];
    offers: (SetAnswer | undefined)[];
    index?: PackIndex;
  } | null>(null);
  const fillOffers = (packs: MissingPack[]): void => {
    heldOrCached()
      .then((index) => {
        const offers = index
          ? missingPackOffers(index, resolveContext(), packs).map((o) => o.offer)
          : packs.map(() => undefined);
        lastOffers.current = { packs, offers, ...(index ? { index } : {}) };
        setPending((p) =>
          p?.kind === "missingPacks" && p.packs === packs ? { ...p, offers, ...(index ? { index } : {}) } : p,
        );
      })
      .catch((err) => console.warn(`[packs] reading the pack index failed: ${String(err)}`));
  };

  // Show the queued notice, spending the project's revision only now that it displays.
  const flushNotice = (): void => {
    if (staleNotice.current && notices.current.hasWaiting()) {
      staleNotice.current = false;
      const fresh = project.missingPacks();
      notices.current.queue(fresh.length ? fresh : null);
    }
    const packs = notices.current.take();
    if (!packs) return;
    noticeRevision.set(project, project.revision());
    // The same packs shown again keep the offers already read, so the rows do not blink out while they are read again.
    const last = lastOffers.current?.packs === packs ? lastOffers.current : null;
    setPending({
      kind: "missingPacks",
      packs,
      ...(last ? { offers: last.offers, ...(last.index ? { index: last.index } : {}) } : {}),
    });
    fillOffers(packs);
  };

  // A project the control plane loaded before this editor mounted (a DAW session's state chunk) raises the notice here,
  // once per project.
  useEffect(() => {
    const packs = project.missingPacks();
    if (packs.length && noticeRevision.get(project) !== project.revision()) {
      notices.current.queue(packs);
      flushNotice();
    }
  }, []);

  // Give the parked song request a chance to apply. "waiting" means the cart is not up yet (or the discard
  // prompt is showing) and the frame tick will ask again; "discard" raises that prompt; anything else is
  // finished, one way or the other, and there is nothing to show for it.
  const settleSong = (): boolean => {
    const r = project.settleSong();
    if (r === "waiting" || typeof r !== "object") return false;
    // The prompt replaces whatever shows: a notice under it waits for the prompt to clear.
    notices.current.covered();
    setPending({ kind: "songDiscard", song: r.song, working: r.working });
    return true;
  };
  useNativeEvent("frame", () => {
    if (project.hasSongRequest()) settleSong();
    // A working song a reset is carrying across the reboot goes back in on the first frame its cart is up.
    if (project.systems.hasCarries()) project.systems.settleCarries();
    // Which saved slot each work-RAM working song is, kept true to loads, saves and NEWs made on the
    // cart's own screens - every frame, so an in-cart NEW cannot be edited before it is noticed.
    project.systems.observeWorkingSongs();
  });

  // A load result → the next overlay: loaded clears; incompatible/error notify; missing offers relink.
  const handleOutcome = (outcome: LoadOutcome): void => {
    // Every completed load funnels through here (including one finished by a relink), so this is the one
    // place the requested song can be handed over. A load that didn't land drops it - except "missing",
    // which is still in flight awaiting the relink.
    const song = pendingSong.current;
    if (outcome.kind !== "missing") pendingSong.current = "";
    switch (outcome.kind) {
      case "loaded": {
        setPending(null);
        staleNotice.current = false;
        notices.current.queue(outcome.missingPacks?.length ? outcome.missingPacks : null);
        // The row's song is a REQUEST, not a load: the project has only just been rebuilt, and on a
        // console whose working song is work RAM the cart is still booting - a write now is a write the
        // boot erases. The store applies it on the first tick the cart is ready (LSDj / risa: this very
        // call), and guards it THEN, when the cart's working song is real; the discard prompt, if any,
        // comes back through settleSong.
        let prompted = false;
        if (song) {
          project.requestSong({ name: song, confirmed: false });
          prompted = settleSong();
        }
        if (!prompted) flushNotice();
        break;
      }
      case "incompatible":
        setPending({ kind: "notice", title: "Incompatible Project", body: "Saved by a newer version of RetroPlug." });
        break;
      case "error":
        setPending({ kind: "notice", title: "Load Failed", body: "The project file couldn't be read." });
        break;
      case "missing":
        setPending({ kind: "relink", missing: outcome.missing });
        break;
    }
  };

  // Run `proceed` now if the project is clean, else raise the discard confirm first.
  // A prompt raised over a showing Missing Packs notice (a retry run from a result notice's OK, after the notice came
  // back) sends it back to wait, so it returns when the prompt clears.
  const guard = (proceed: () => void): void => {
    if (hasUnsavedChanges(stores.backend, project)) {
      notices.current.covered();
      setPending({ kind: "confirm", proceed });
    } else proceed();
  };

  const newProject = (): void =>
    guard(() => {
      setPending(null);
      project.newProject();
    });

  const loadProject = (path: string, song?: string): void =>
    guard(() => {
      pendingSong.current = song ?? "";
      handleOutcome(project.load(path));
    });

  const loadRomAsProject = (romPath: string, explicitSav?: string): void =>
    guard(() => {
      setPending(null);
      project.openRom(romPath, explicitSav ? { explicitSav } : undefined);
    });

  const onClose = (): void => {
    modalEpoch.current++;
    setPending((p) => {
      if (p?.kind === "relink") {
        project.cancelLoad(); // abandoning the relink drops the held load
        pendingSong.current = ""; // …and the song it was going to open
      }
      if (p?.kind === "songDiscard") project.cancelSong(); // "Keep current song": the request is withdrawn
      return null;
    });
    notices.current.dismissed();
    flushNotice();
  };

  // "Discard & load": the store has the request; agreeing is what lets the next settle apply it.
  const proceedSong = (): void => {
    project.confirmSong();
    setPending(null);
    if (!settleSong()) flushNotice();
  };

  const guardSongReplace = (id: number, proceed: () => void): void => {
    const sys = project.systems.systems().find((x) => x.id === id);
    if (sys && savEditWouldDiscard(project.systems, sys)) {
      notices.current.covered();
      setPending({ kind: "songReplace", id, proceed });
    } else proceed();
  };

  // "Save song first": into the cart's battery, then that battery to its .sav, then the replacing op.
  const saveSongThen = (id: number, proceed: () => void): void => {
    const epoch = modalEpoch.current;
    void (async () => {
      const sys = project.systems.systems().find((x) => x.id === id);
      if (!sys) return setPending(null);
      setPending({ kind: "songReplace", id, proceed, saving: true });
      const r = await saveWorkingSong(stores.backend, project.systems, sys).catch(
        (): { kind: "refused"; reason: "unwritable" } => ({ kind: "refused", reason: "unwritable" }),
      );
      if (modalEpoch.current !== epoch) return; // dismissed while saving: run nothing on its behalf
      if (r.kind === "refused") {
        return setPending({ kind: "songReplace", id, proceed, error: SONG_SAVE_REFUSED[r.reason] });
      }
      const now = project.systems.systems().find((x) => x.id === id);
      if (now) flushDirtySram(stores.backend, [now]);
      setPending(null);
      proceed();
    })();
  };

  // The New / Load confirm's Save: the same rule - a dismissal while it saves cancels what follows it.
  // While it runs, Don't Save is inert: pressed mid-save it used to proceed (start the new project) and
  // the save then resumed and wrote the NEW, empty project over the user's .rplg.
  const saveThen = (proceed: () => void): void => {
    const epoch = modalEpoch.current;
    setPending({ kind: "confirm", proceed, saving: true });
    void saveProjectInteractive(stores)
      .catch((err) => {
        console.warn(`[project] save failed: ${String(err)}`);
        return false;
      })
      .then((saved) => {
        if (modalEpoch.current !== epoch) return;
        if (saved) proceed();
        else setPending({ kind: "confirm", proceed }); // cancelled Save-As, a refused song, a failure: choose again
      });
  };

  // A result for the user (Settings > Packs, the Missing Packs notice's install): a notice in front of the app; a
  // missing-packs notice on screen is done with.
  // A modal with cleanup of its own (relink, song prompts, confirm) is not replaced: the notice queues here and shows
  // when that modal closes, one per close. The check reads the modal on screen when the notice arrives (a functional
  // update), not the render the caller's closure saw: an action holds its notify across an await. Held notices are
  // dropped if the editor unmounts.
  const held = useRef<(Notice & { then?: () => void })[]>([]);
  // `own` is the pack offer the notice answers: its retry rides on the notice, and the notice replaces the offer, only if
  // that very offer (its token) is still the modal on screen; any other offer holds the notice like a relink does.
  const place = (
    notice: Notice & { then?: () => void },
    own?: { readonly token: object; readonly then: (() => void) | undefined },
  ): void => {
    setPending((p) => {
      const offer = offerNotice(p, resultNotice(p, notice, own), own?.token);
      if (offer.held) {
        // The updater may run twice; the notice object is the same each time.
        if (!held.current.includes(notice)) held.current.push(notice);
      } else if (p?.kind === "missingPacks") {
        // The notice waits behind the result and comes back (read again) when its OK is pressed.
        notices.current.covered();
      } else {
        notices.current.dismissed();
      }
      return offer.pending;
    });
  };
  const notify = (notice: Notice & { then?: () => void }): void => place(notice);
  useEffect(() => {
    if (pending || held.current.length === 0) return;
    const n = held.current.shift()!;
    setPending({ kind: "notice", title: n.title, body: n.body, ...(n.then ? { then: n.then } : {}) });
  }, [pending]);

  // The pack offer: raised over nothing, a notice or Missing Packs only (the rule offerNotice holds for notices), so an
  // offer never displaces a prompt with cleanup of its own.
  const offerPacks = (offer: PackOffer): void => {
    // Read the modal on screen when the offer arrives (a functional update), not the render the caller saw: an offer
    // for a ROM is raised after the index and the file are read.
    setPending((p) => {
      if (canRaiseOffer(p)) {
        // The notice the offer replaces waits behind it, and comes back when the offer closes.
        if (p?.kind === "missingPacks") notices.current.covered();
        return { kind: "packOffer", ...offer, token: offer.token ?? {} };
      }
      console.warn("[packs] an offer was dropped: another prompt is showing");
      return p;
    });
  };

  // A ROM no installed pack opens (docs/downloadable-packs-part5-design.md). The pick or drop that failed
  // gave the path and the retry; the index is read from the held or cached copy, and Look Up Online... fetches it.
  // Answers whether an offer was raised (a drop tries each unclassified path until one is).
  const offerRom = async (path: string, retry: () => void, from: "pick" | "drop"): Promise<boolean> => {
    if (!unopened(stores.backend, path)) return false;
    const fileName = path.split(/[\\/]/).pop() ?? path;
    const compute = async (index: PackIndex | undefined): Promise<{ lead: string[]; choices: OfferChoice[] }> => {
      if (!index) return { lead: romOfferLead(fileName, "noIndex"), choices: [] };
      const choices = romChoices(index, await answerFor(index, path));
      return { lead: romOfferLead(fileName, choices.length > 0 ? "matches" : "noMatch"), choices };
    };
    try {
      const first = await compute(await heldOrCached());
      const matched = first.choices.length > 0;
      if (from === "drop" && !matched) return false;
      const lookUp = matched
        ? undefined
        : async () => {
            await checkNow();
            const r = await compute(await heldOrCached());
            // A check that failed says why, under the lead the cached or missing index gave.
            const { refusal, offline } = packIndexSnapshot().s;
            const why = refusal ?? offline;
            return { lead: why ? [...r.lead, plain(`Could not check the index: ${why}`)] : r.lead, choices: r.choices };
          };
      offerPacks({
        title: "No Pack Opens This ROM",
        lead: first.lead,
        choices: first.choices,
        providers: {},
        ...(lookUp ? { lookUp } : {}),
        then: retry,
      });
      return true;
    } catch (err) {
      console.warn(`[packs] offering a pack for ${path} failed: ${String(err)}`);
      return false;
    }
  };

  // The offer's Install: the members go in through the pack store, and the result is a notice. The offer's `then` (the
  // ROM that waited for the pack) rides on that notice's OK, only for a set that installed with no refusal and only
  // while the offer was not dismissed (Cancel moves the epoch; the download goes on and its notice still shows).
  const installChoice = (key: string): void => {
    if (pending?.kind !== "packOffer") return;
    // A press while a download runs does nothing (the buttons are disabled; this is a second press before the render).
    if (packIndexSnapshot().s.download !== undefined) return;
    const choice = pending.choices.find((c) => c.key === key);
    if (!choice || !("members" in choice.answer)) return;
    const { members, installedAsked } = choice.answer;
    const { then } = pending;
    const token = pending.token ?? {};
    const epoch = modalEpoch.current;
    void installMembers(members).then((result) => {
      if ("installed" in result && result.installed.length > 0) staleNotice.current = true;
      const clean = modalEpoch.current === epoch && installReady(result, installedAsked);
      place(setInstallNotice(result, installedAsked), { token, then: clean ? then : undefined });
    });
  };

  const pickProvider = (key: string, platform: string, id: string): void =>
    setPending((p) => (p?.kind === "packOffer" ? { kind: "packOffer", ...pickProviderOf(p, key, platform, id) } : p));

  // Look Up Online...: the offer's own fetch, then its lead and choices are replaced (unless it was dismissed meanwhile,
  // or another offer is on screen by the time the answer lands).
  const lookUp = (): void => {
    if (pending?.kind !== "packOffer" || !pending.lookUp) return;
    const epoch = modalEpoch.current;
    const { token } = pending;
    pending
      .lookUp()
      .then((r) => {
        if (modalEpoch.current !== epoch) return;
        setPending((p) => (p?.kind === "packOffer" ? { ...lookUpLanded(p, token, r), kind: "packOffer" } : p));
      })
      .catch((err) => console.warn(`[packs] looking up the index failed: ${String(err)}`));
  };

  // The Missing Packs notice's Install <name>...: that pack's one choice in the offer modal. The notice goes back to
  // waiting, so Cancel (or the result notice's OK) brings it back, read again if anything installed.
  const installMissing = (i: number): void => {
    if (pending?.kind !== "missingPacks") return;
    const { index, packs } = pending;
    const answer = pending.offers?.[i];
    const missing = packs[i];
    if (!index || !answer || !missing) return;
    // Providers come first, so the asked pack is the last member; an already-installed one is named by the need.
    const asked = "members" in answer && !answer.installedAsked ? answer.members[answer.members.length - 1] : undefined;
    const label = plain(asked ? `${asked.name} ${asked.version}` : missing.name);
    const resolve = (providers: Readonly<Record<string, string>>): SetAnswer =>
      resolveMissing(index, resolveContext(), missing, answer, providers);
    notices.current.covered();
    setPending({
      kind: "packOffer",
      title: plain(`Install ${missing.name}`),
      lead: [],
      choices: [{ key: "pack", label, answer, resolve }],
      providers: {},
      token: {},
    });
  };

  // The notice's Look Up Online...: fetch the index, then compute the offers from it. A check that failed says why on
  // a row, as the ROM offer's does.
  const lookUpMissing = (): void => {
    if (pending?.kind !== "missingPacks") return;
    const { packs } = pending;
    checkNow()
      .then(() => {
        const { refusal, offline } = packIndexSnapshot().s;
        const why = refusal ?? offline;
        const checkError = why ? plain(`Could not check the index: ${why}`) : undefined;
        setPending((p) => {
          if (p?.kind !== "missingPacks" || p.packs !== packs) return p;
          const { checkError: _old, ...rest } = p;
          return checkError ? { ...rest, checkError } : rest;
        });
        fillOffers(packs);
      })
      .catch((err) => console.warn(`[packs] checking the pack index failed: ${String(err)}`));
  };

  // The Missing Packs notice's Install from File...: the same install Settings > Packs runs. A Now install's load
  // re-resolves the project, so its placeholders and missing roles come alive (M3).
  const installFromFile = (): void => {
    staleNotice.current = true;
    void packActions({
      browse: (opts) => stores.backend.openFileBrowser(opts),
      notify,
      userConfig: stores.userConfig,
    }).installFromFile();
  };

  const tree = pending
    ? buildProjectModal(pending, stores, {
        handleOutcome,
        installFromFile,
        installChoice,
        pickProvider,
        lookUp,
        installMissing,
        lookUpMissing,
        // Read at build time: App re-renders on every pack-index change (usePackStatusRevision), so this stays true.
        download: packIndexSnapshot().s.download,
        checking: packIndexSnapshot().s.checking,
        onClose,
        proceedSong,
        saveSongThen,
        saveThen,
      })
    : null;
  return { tree, onClose, newProject, loadProject, loadRomAsProject, guardSongReplace, notify, offerPacks, offerRom };
}
