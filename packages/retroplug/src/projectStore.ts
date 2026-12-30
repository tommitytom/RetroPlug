// ProjectStore: the top-level project state and source of truth. It owns the systems
// store (wiring its onChange to mark the project dirty) + the project settings +
// currentPath + dirty, and drives new / save / export / load with the missing-files
// scan + relink. TS produces AND consumes the config JSON — a fresh project round-trips
// faithfully (native restores omitted rich fields via DefaultIfMissing).
//
// Two on-disk shapes, one config model — distinguished by EXTENSION, not by content:
//   - THIN `.rplg` (save) = raw JSON, paths only. save = build config → writeFileAtomic;
//     load = readFile → parse → toAbsolute → scan/relink → adopt each system from disk. A `.rplg` is
//     ALWAYS pure JSON — never a zip; load errors if the bytes aren't valid JSON.
//   - EXPORT `.rplg.zip` (PKZIP) = the same thin project.json PLUS the emulator's live blobs
//     (per-system SRAM/savestate). export gathers the blobs via the pump (backend.read*)
//     and frames the archive; native only compresses (backend.zip). A `.rplg.zip`
//     loads back through the same scan/relink tail, its blobs seeding each system.

import type { ControlPlaneBackend, GraphError, ZipEntry } from "./backend";
import { protocolId } from "./graph/buildGraph";
import { SystemsStore, type PlaceholderEntry } from "./systemsStore";
import { EngineGraph } from "./engineGraph";
import type { SystemEntry } from "./systemsList";
import type { RoleRegistry } from "@retroplug/core/systemRoles";
import type { RecentStore } from "./recentStore";
import { workingSongReady, songLoadByNameWouldDiscard, songLoadWouldDiscard, loadSongLive, mutateLiveSav } from "./tracker/liveSav";
import { resolveSongCatalog, resolveTracker } from "./trackerRegistry";
import type { ProjectService, ProjectServiceContext, ProjectServiceFactory } from "@retroplug/tracker/projectService";
import { projectSectionEntries, projectServiceEntries } from "./contributions/app";
import { basename, dirname, stem } from "./pathUtil";
import { siblingRplgPath, resolveSavPath } from "./savPaths";
import {
  type ProjectConfig,
  type ProjectSettings,
  defaultSettings,
  adoptProjectSection,
  projectSectionOf,
  assertSectionKey,
  K_PROJECT,
  VersionCheck,
  checkVersion,
  parseProjectVersion,
  buildConfig,
  serializeConfig,
  parseConfig,
  toAbsolute,
  sourceIndexOf,
  projectSection,
  readableProjectSection,
  defaultSections,
  readSectionVersion,
  type SectionEntry,
  classifySystem,
} from "./projectConfig";
import { MIDI_ROUTING_VALUES, MidiRouting } from "@retroplug/core/midiRouting";
import { type SystemLayout, type AudioRouting, LAYOUT_VALUES, AUDIO_ROUTING_VALUES } from "./settingsEnums";
import { scanMissingFiles, autoFindSiblings, relinkInConfig, type MissingFile } from "./projectMissing";
import { missingPacksOf, type MissingPack } from "./packs/needs";
import { subscribeContributions } from "./contributions/registry";
import { subscribePackStatus } from "./packs/refusals";
import { PROJECT_JSON, sramKey, stateKey, songKey, partitionEntries } from "./projectBinaries";
import { encodeWorkingSong, decodeWorkingSong } from "@retroplug/tracker/workingSongBlob";

/** What a project load answered. */
export type LoadOutcome =
  | { kind: "loaded"; systems: number; missingPacks?: MissingPack[] } // missingPacks: present when any is missing
  | { kind: "incompatible" } // schema stamped newer than this build
  | { kind: "missing"; missing: MissingFile[] } // needs relink before it can apply
  | { kind: "error" }; // unreadable / corrupt archive / not a RetroPlug project

const enc = new TextEncoder();
const dec = new TextDecoder();

/** What a store takes from the generated registries, and what a test may hand it instead: the sections its project
 *  parses, and the services it builds one instance of. A synthetic contributor is the only way to exercise the
 *  versioned, throw-isolated half of the mechanism, because no product's section declares a version today. */
export interface ProjectContributions {
  readonly sections?: readonly SectionEntry[];
  readonly services?: readonly { pkg: string; service: ProjectServiceFactory }[];
}

/** A service's throw is one package's fault, so it is warned about once per package and key, not once per publish. */
const warnedServices = new Set<string>();

function warnServiceOnce(pkg: string, key: string, doing: string, error: unknown): void {
  const id = `${pkg}\u0000${key}\u0000${doing}`;
  if (warnedServices.has(id)) return;
  warnedServices.add(id);
  console.warn(
    `[project] the ${pkg} package's project service ${key} threw while ${doing}: ${String(error)}. ` +
      "Treating it as having none; the rest of the project is unchanged.",
  );
}

// Parse JSON to a plain object, or null (invalid JSON / not an object). Used both to guard a thin `.rplg`
// load (it must be pure JSON — never a zip) and to edit a single field of a project file in place.
function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const doc = JSON.parse(text);
    return doc && typeof doc === "object" && !Array.isArray(doc) ? (doc as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// A project is a zip (PKZIP, blobs) iff its name ends `.rplg.zip`; a plain `.rplg` is always thin raw JSON.
// Load/rename dispatch on this extension — NOT on the file's bytes — so a `.rplg` is never treated as a zip.
function isZipProjectPath(path: string): boolean {
  return /\.rplg\.zip$/i.test(path);
}

// Inclusive upper bound for `zoom` (the one numeric setting; native validates + rejects above).
const ZOOM_MAX = 6;

// A Songs-menu row names the instance whose menu it is in `systemId`; a Recent row leaves it unset. Without it, a
// request parked while a cart booted settles into whichever instance is focused by then, and, arriving confirmed,
// replaces that instance's unsaved song with no prompt. It is followed through in-place rebuilds
// (`SystemsStore.currentId`). A Songs-menu Load is guarded before it gets here, so it arrives `confirmed`; a Recent
// row's is not, so `settleSong` asks once.
/** A song the user asked to have loaded into the primary cart, parked until the cart can take it.
 *  By NAME (what a Recent row carries) or by catalog INDEX (what a Songs-menu row carries - exact under
 *  duplicate names, where a name resolves to the first). */
export interface SongRequest {
  name?: string;
  index?: number;
  /** The system to load into; unset means the primary one. */
  systemId?: number;
  /** Whether discarding unsaved working-song work has already been agreed to. */
  confirmed: boolean;
}

/** A JSON object, which is what a section's value always is. */
const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** A system's seed from its archive entries: a savestate is the complete machine snapshot (it already holds the
 *  battery-backed SRAM), so a system boots from it ALONE; also seeding the battery would cold-reseed it and drop the
 *  restored runtime state (e.g. an LSDj armed in "wait for MIDI"). The sram entry seeds a system with no savestate (a
 *  thin load, or a battery-only export). With a working-song entry the archive is one moment only if the battery is
 *  too: the savestate's own battery lags by up to 0.5 s, so the exported battery (current, like the song and the
 *  tracked slot) is written over it once the core exists, live, so the restored runtime state is kept. */
function seedOf(sram?: Uint8Array, state?: Uint8Array, songBytes?: Uint8Array): Parameters<SystemsStore["adopt"]>[1] {
  const sysBlobs = state ? { stateBytes: state } : sram ? { sramBytes: sram } : undefined;
  const song = songBytes ? decodeWorkingSong(songBytes) : null;
  return song ? { ...sysBlobs, song, freshSram: state ? sram : undefined } : sysBlobs;
}

/** What `settleSong` did with the parked request this time. */
export type SongSettle =
  | "idle" // nothing requested
  | "waiting" // the cart cannot take it yet, or a discard confirm is pending - ask again next frame
  | "loaded" // the song is in the cart and its Recent row is recorded
  | "dropped" // nothing to do, or it could not be done (no cart, no catalog, song gone, budget spent)
  | { kind: "discard"; song: string; working: string }; // loading would destroy unsaved work - confirmSong() or cancelSong()

// How long a parked song request waits for the cart to come up, in settle ticks (the UI settles once per
// frame, so ~15 s at 60 fps). An smsggdj boot is ~3 s; a cart that never gets there is a cart that is
// not going to, and a request that waits forever is a write that lands in some later, unrelated session
// of the same tile. Dropped with a warning, never applied late.
const SONG_REQUEST_BUDGET = 900;

// Allowed value tuples for the string-enum settings — an unknown value is rejected (native re-validates).
const SETTING_VALUES = {
  layout: LAYOUT_VALUES,
  midiRouting: MIDI_ROUTING_VALUES,
  audioRouting: AUDIO_ROUTING_VALUES,
} as const;

/** The store a pack's arrival re-resolves: the one its host registered with followPacks (the plugin's control
 *  plane, the UI's own stores where no control plane shares its, a CLI session). One per module set; a store nobody
 *  registered adopts what arrived lazily, on its own reads, as every store always has. */
let liveStore: ProjectStore | null = null;
let following = false;
let scheduled = false;

/** One re-resolve of the live store, in a microtask: it runs once the code that committed has finished its synchronous
 *  stretch (loadPacks' commit, its parts marked loaded and its kind items accepted, its fallback's per-pack commits),
 *  and before anything awaiting that load continues. A promise job, not a timer: the native test host never fires
 *  one. */
function scheduleReresolve(): void {
  if (scheduled || !liveStore) return;
  scheduled = true;
  void Promise.resolve().then(() => {
    scheduled = false;
    try {
      liveStore?.reresolve();
    } catch (e) {
      console.warn(`[project] re-resolving the project after a pack arrived threw: ${String(e)}`);
    }
  });
}

export class ProjectStore {
  readonly systems: SystemsStore;
  private projectSettings: ProjectSettings = defaultSettings();
  private path = "";
  private projectName = ""; // the USER-set name (Project > Name); blank unless typed, persisted in the .rplg
  private dirty = false;
  /** Bumped whenever a whole project is adopted (a new one, a load): a UI service that resolved something against the
   *  previous project re-resolves on a change, even when the new project's bytes are equal (another machine's ports). */
  private projectRevision = 0;
  private pendingLoad: { cfg: ProjectConfig; path: string; blobs: Map<string, Uint8Array> } | null = null;
  private songRequest: (SongRequest & { ticks: number; asked: boolean }) | null = null; // see requestSong / settleSong
  private recentPending = false; // the open project's Recent row is owed, once its cart can say what it holds (see syncRecent)
  /** One instance per contributed service FACTORY, for this store's whole life: a service's state is its store's, and a
   *  plugin host's two instances share nothing. A factory's key is its model's and its section's (`controller`). */
  private readonly services: { pkg: string; key: string; service: ProjectService }[] = [];
  /** A test's fixed sections and services; undefined is the registries', adopted as they grow. */
  private readonly fixedSections?: readonly SectionEntry[];
  private readonly fixedServices?: readonly { pkg: string; service: ProjectServiceFactory }[];
  /** How many registered sections the current settings were read with, and how many service factories are built: the
   *  registries only grow, so the rest are what a commit added since (adoptPending). */
  private sectionsTaken = 0;
  private servicesTaken = 0;
  /** How many registered sections each pending parse was read with, so a load adopts what arrived between its parse
   *  and its commit. */
  private readonly parsedWith = new WeakMap<ProjectConfig, number>();

  /** The sections parseConfig and the readers consult: a test's, or the registry's as it stands. */
  private get sections(): readonly SectionEntry[] {
    return this.fixedSections ?? projectSectionEntries();
  }
  private systemsObservers: Array<() => void> = [];
  private onChangeCb: () => void = () => {};
  private holdGraph = false; // a load's adopts: the graph is published once they are all built
  private reresolving = false; // a pack's arrival is re-resolving: the systems store's edit signal is not told on
  /** Section keys whose stamped-newer refusal this session already warned about: one warning per key, not one per
   *  patch, as a root's warnStampedNewer warns once at load. */
  private refusedSections = new Set<string>();

  /** The engine's graph this project publishes (docs/modular-graph-phase-b2-design.md section 2.2). Share it
   *  with anything else that publishes to the same engine: the render calls' shapes, and a DirectGraph only
   *  while the stores place nothing (graph/directGraph.ts). */
  readonly graph: EngineGraph;

  constructor(
    private readonly backend: ControlPlaneBackend,
    private readonly recent: RecentStore,
    registry?: RoleRegistry,
    contributions: ProjectContributions = {},
  ) {
    this.fixedSections = contributions.sections;
    this.fixedServices = contributions.services;
    this.sectionsTaken = this.sections.length;
    this.graph = new EngineGraph(backend);
    // Any user mutation of the systems list marks the project dirty and tells the structure's observers; the systems
    // store publishes the graph itself where the edit changes it.
    this.systems = new SystemsStore(
      backend,
      () => {
        if (this.reresolving) return;
        this.markDirty();
        this.notifySystemsChange();
      },
      registry,
    );
    this.systems.setOnGraphChange((rearmTap) => this.publishGraph(rearmTap));
    this.systems.setOnLiveParam((systems) => this.graph.systemsMovedLive(systems));
    // Built once, here: a service's poll and model read the systems and the backend, never a file, so nothing
    // about them is per-project the way the settings are. `newProject` leaves them standing, as it leaves their state.
    for (const { pkg, service: factory } of this.fixedServices ?? projectServiceEntries()) {
      this.services.push({ pkg, key: factory.key, service: factory.create() });
    }
    this.servicesTaken = this.services.length;
  }

  /** Adopt the sections and services committed since this store last looked: a
   *  section's block parsed from what the project kept verbatim, or defaulted; a service built. True when anything was
   *  adopted. A store over a test's fixed contributions adopts nothing. */
  private adoptPending(): boolean {
    let adopted = false;
    if (!this.fixedSections) {
      const entries = projectSectionEntries();
      if (this.sectionsTaken < entries.length) {
        const sections = { ...this.projectSettings.sections };
        for (; this.sectionsTaken < entries.length; this.sectionsTaken++) {
          adoptProjectSection(sections, entries[this.sectionsTaken]);
        }
        this.projectSettings = { ...this.projectSettings, sections };
        adopted = true;
      }
    }
    if (!this.fixedServices) {
      const factories = projectServiceEntries();
      for (; this.servicesTaken < factories.length; this.servicesTaken++) {
        const { pkg, service: factory } = factories[this.servicesTaken];
        let service: ProjectService;
        try {
          service = factory.create();
        } catch (e) {
          warnServiceOnce(pkg, factory.key, "starting", e);
          continue; // the loop's increment still runs: a factory is tried once, never again
        }
        this.services.push({ pkg, key: factory.key, service });
        adopted = true;
      }
    }
    return adopted;
  }

  /** Adopt what was committed since this store last looked, then publish the graph and tell the observers: a new
   *  service's model is placed and a new section is seen at once. What a pack's loader calls after its commit (M2b); a
   *  read adopts too, without the publish. True when anything was adopted. */
  adoptContributions(): boolean {
    if (!this.adoptPending()) return false;
    this.publishGraph(false);
    this.notifySystemsChange();
    this.onChangeCb(); // the "project" channel hears an adopted section as it hears a setSection
    return true;
  }

  /** Make this store the module set's live project: a commit to the registries, or a move in the packs' status (a
   *  live load answered), re-resolves it (docs/downloadable-packs-m3-design.md section 6). The host that owns the live
   *  project calls this once; a later call by another store takes over. */
  followPacks(): void {
    liveStore = this;
    if (following) return;
    following = true;
    subscribeContributions(scheduleReresolve);
    subscribePackStatus(scheduleReresolve);
  }

  /** What a pack's arrival does to the open project (docs/downloadable-packs-m3-design.md section 6): each placeholder
   *  is tried again through the load path, a success taking its id and slot with its ROM and entries, and one that
   *  still fails keeps its needs, read again; the roles that were missing are placed (SystemsStore.retryMissingRoles);
   *  a running system gains the roles a ROM provider that arrived suggests for its ROM, as a load would give it
   *  (SystemsStore.attachArrivedRoles, and rebuildForArrivedRoles for a kind with a construct hook);
   *  the sections and services committed since are adopted. The observers are told once; the graph is published by the
   *  place step and once more for each system rebuilt for a role that arrived. Nothing the user did changed the
   *  project, so it is as clean or dirty as it was. True when anything changed. Called by the scheduler for the
   *  registered store, after the load that committed. */
  reresolve(): boolean {
    const wasDirty = this.dirty;
    let changed = false;
    // The systems store's own edit signal (a rebuild's markDirty) is held back: the re-resolve tells observers once.
    this.reresolving = true;
    try {
      // The placeholders swapped in, by id, with what they held: one the engine refuses goes back as it was.
      const swapped = new Map<number, PlaceholderEntry>();
      this.holdGraph = true;
      try {
        for (const held of this.systems.placeholders()) {
          const parsed = classifySystem(held.raw);
          if (!parsed) continue; // a raw that parsed once parses again: kept as it is
          if ("needs" in parsed) {
            this.systems.setNeeds(held.id, parsed.needs);
            continue;
          }
          const seed = seedOf(held.blobs.get("sram"), held.blobs.get("state"), held.blobs.get("song"));
          if (this.systems.adoptInto(held.id, parsed.system, seed) !== null) {
            swapped.set(held.id, held);
            changed = true;
          }
        }
        try {
          if (this.systems.retryMissingRoles()) changed = true;
          if (this.systems.attachArrivedRoles()) changed = true;
        } catch (e) {
          // A pack's own provider or schema threw: the swaps above are made, so they are still placed and told.
          console.warn(`[project] noting the roles that arrived threw: ${String(e)}`);
          changed = true;
        }
      } finally {
        this.holdGraph = false;
      }
      const adopted = this.adoptPending();
      if (changed || adopted) {
        try {
          // As a load places its systems: a system the engine refuses for a reason of its own is discarded, noted.
          this.placeLoadedSystems(swapped);
          this.systems.writeHeldBatteries();
        } catch (e) {
          console.warn(`[project] placing what a commit brought threw: ${String(e)}`);
        }
      }
      // After the document is out, through the ordinary edit: a refused rebuild rolls back, the system keeps running.
      try {
        if (this.systems.rebuildLateRoles()) changed = true;
      } catch (e) {
        console.warn(`[project] rebuilding a system for a role that arrived threw: ${String(e)}`);
      }
      try {
        if (this.systems.rebuildForArrivedRoles()) changed = true;
      } catch (e) {
        console.warn(`[project] rebuilding a system for a cart that arrived threw: ${String(e)}`);
      }
      changed = changed || adopted;
    } finally {
      this.reresolving = false;
      this.dirty = wasDirty;
      this.notifySystemsChange();
      this.onChangeCb();
    }
    return changed;
  }

  /** Parse a project's JSON with the sections registered now, remembering how many, so a section registered between
   *  this parse and the load's commit is adopted from the block the parse kept verbatim. */
  private parse(json: string): ProjectConfig {
    const sections = this.sections;
    const cfg = parseConfig(json, sections);
    this.parsedWith.set(cfg, sections.length);
    return cfg;
  }

  // Publish the engine's graph for the systems, the audio and MIDI routing and the controller as they stand
  // (docs/modular-graph-phase-b3b-design.md section 4): the systems store calls this at the end of every edit that
  // changes what the graph places for a system, and the settings the script nodes read (the MIDI routing, the
  // controller) publish it themselves. An edit that changes none of it sends nothing (the graph's dedupe).
  // `rearmTap` re-arms the NES tap, as every edit that builds or drops a core does. A load holds it back while it
  // adopts (holdGraph), then publishes once. A role node the engine cannot place is left out and the rest sent again.
  private publishGraph(rearmTap: boolean): boolean {
    if (this.holdGraph) return true;
    for (;;) {
      const planned = this.graph.publish(
        {
          systems: this.systems.graphSystems(),
          slots: this.systems.graphSlots(),
          routing: this.projectSettings.audioRouting,
          midiRouting: this.projectSettings.midiRouting,
          models: this.graphModels(),
        },
        { rearmTap },
      );
      if (planned) return true;
      // A role node whose type the engine does not have (a pack it refused, or one no build of it carries) is a
      // missing role, not a refused system (docs/downloadable-packs-m3-design.md section 2.3): it is left out and the
      // document sent again, for a load and an edit alike. Each pass leaves out at least one more kind, so this ends.
      let more = false;
      for (const error of this.graph.lastErrors) {
        if (error.code !== "unknown-type") continue;
        // The node's id is matched against each system's own roles (a kind may hold a "/"), as buildGraph names it.
        for (const e of this.systems.systems()) {
          for (const r of e.roles) {
            const id = protocolId(e.id, r.kind);
            if (error.nodeId !== id && error.nodeId !== `${id}/out`) continue;
            if (this.systems.leaveOut(e.id, r.kind, error.message)) more = true;
          }
        }
      }
      if (!more) return false;
    }
  }

  /** The services' models, by key: what the graph placers place (docs/modular-graph-phase-f5a-design.md section 6.3).
   *  A service with no model of its own contributes none, so a product whose packages place nothing publishes an empty
   *  record and no node of theirs appears. */
  private graphModels(): Record<string, unknown> {
    this.adoptPending();
    const models: Record<string, unknown> = {};
    for (const { pkg, key, service } of this.services) {
      if (!service.graphModel) continue;
      let model: unknown;
      try {
        model = service.graphModel(this.serviceContext(key));
      } catch (e) {
        warnServiceOnce(pkg, key, "publishing its model", e);
        continue;
      }
      if (model !== null && model !== undefined) models[key] = model;
    }
    return models;
  }

  /** What a service instance may read of this store: its own section, the systems, and the reads a poll makes (the
   *  battery, the work RAM, a ROM's header, the tracker integration's playback hook). Nothing more: a service asks
   *  for a member here rather than reading the store. */
  private serviceContext(key: string): ProjectServiceContext {
    return {
      section: <T>() => this.section<T>(key),
      // The store's own entries, not the UI's view: the view stats every ROM to fill `missing`, and a poll and a model
      // read this list at every publish.
      systems: () => this.systems.systems().map((e) => ({ id: e.id, romPath: e.romPath, roles: e.roles ?? [] })),
      readSram: (id) => this.backend.readSram(id),
      readRam: (id) => this.backend.readRam(id),
      readFilePrefix: (path, bytes) => this.backend.readFilePrefix(path, bytes),
      playbackOf: (roles) => resolveTracker(roles)?.playback ?? null,
    };
  }

  /** One poll of every contributed service, on the cadence the UI's song watch calls it at (every ~30 frames,
   *  editor-driven). True = something the graph reads moved, so the graph is re-published and the observers told.
   *  Deliberately does NOT mark the project dirty: what a service notices lives in the hardware, not the .rplg. */
  pollServices(): boolean {
    this.adoptPending();
    let moved = false;
    for (const { pkg, key, service } of this.services) {
      if (!service.poll) continue;
      try {
        if (service.poll(this.serviceContext(key)) === true) moved = true;
      } catch (e) {
        warnServiceOnce(pkg, key, "polling", e);
      }
    }
    if (!moved) return false;
    this.publishGraph(false);
    this.notifySystemsChange();
    return true;
  }

  /** What a service published (the controller cart's polled SYNC and its start anchor), or undefined for no such
   *  service - what `host.project.serviceState` answers a UI. */
  serviceState<T = unknown>(key: string): T | undefined {
    this.adoptPending();
    const entry = this.services.find((candidate) => candidate.key === key);
    if (!entry?.service.state) return undefined;
    try {
      return entry.service.state(this.serviceContext(key)) as T;
    } catch (e) {
      warnServiceOnce(entry.pkg, key, "answering its state", e);
      return undefined;
    }
  }

  /** A section of the project's settings, as its contributor parses it (raw JSON for a key no package contributes).
   *  A key that is not a section - one of the shell's own settings, or `__proto__` - is refused, not answered
   *  undefined. */
  section<T = unknown>(key: string): T {
    this.adoptPending();
    assertSectionKey(key);
    return readableProjectSection<T>(this.projectSettings, key, this.sections);
  }

  /** Apply a patch to a section through its contributor's `merge`, then mark the project changed, publish the graph and
   *  notify: a section's values are what the graph's placers place (the controller node is placed from this one at each
   *  publish), so a change that was never published would leave the audio thread running the previous session. A patch
   *  the contributor refuses THROWS, nothing written. A section stamped newer than its contributor is left alone, with
   *  one warning naming the key and both versions: this build must not rewrite what it cannot read. A patch that
   *  changes nothing is not an edit: it neither dirties, nor publishes, nor notifies. */
  setSection(key: string, patch: Readonly<Record<string, unknown>>): void {
    this.adoptPending();
    assertSectionKey(key);
    // Writing a block no package of this product contributes would create a key E5 then keeps in every save forever,
    // and a misspelt key would look like it worked: reading one is still allowed (a newer build's block), writing one
    // is not.
    const contributor = projectSectionOf(key, this.sections);
    if (!contributor) {
      throw new Error(`${key} is not a project section this product's packages contribute, so it cannot be written`);
    }
    // The writer reads the STORED block, not the reader's view: a block stamped newer is kept raw so it can be written
    // back as it came, and the stamp check below needs the stamp the file carries.
    const stored = projectSection<unknown>(this.projectSettings, key);
    const version = contributor?.version;
    // A section's stamp is its own rule (unstamped reads as version 1), not a root's.
    const stamped = version !== undefined && isObject(stored) ? readSectionVersion(stored) : 0;
    if (version !== undefined && stamped > version) {
      if (!this.refusedSections.has(key)) {
        this.refusedSections.add(key);
        console.warn(
          `[project] the section ${key} is stamped schemaVersion ${stamped}, this build reads ${version}: ` +
            "keeping it as it is, so the change was not applied.",
        );
      }
      return;
    }
    const current = this.section<Record<string, unknown>>(key);
    // Snapshotted BEFORE the merge: a contributor whose `merge` mutates the block it is handed would otherwise make
    // the comparison read the mutated block on both sides, and an edit that DID land would be dropped as no change.
    const before = JSON.stringify(current);
    // A contributor's schema parses the patched block, so `section()` answers the same shape a reload would: an
    // unparsed shallow merge would leave a hand-patched value in memory only.
    const next = contributor
      ? contributor.merge
        ? contributor.merge(current, patch)
        : contributor.schema.parse({ ...(isObject(current) ? current : {}), ...patch })
      : { ...(isObject(current) ? current : {}), ...patch };
    // A patch that lands on the values already there is not an edit (a cycler landing on its current value, a service
    // re-applying the saved section), so it dirties nothing, publishes nothing and notifies nothing: the audio thread
    // is already running it.
    if (JSON.stringify(next) === before) return;
    this.projectSettings = { ...this.projectSettings, sections: { ...this.projectSettings.sections, [key]: next } };
    this.markSettingsChanged();
    this.publishGraph(false);
    this.notifySystemsChange();
  }

  /** Add an observer of the systems structure, called whenever it changes (a user edit, or a load / new; the quiet
   *  rebuild path notifies at the end of commit/newProject), or when a setting the graph's script nodes read
   *  changes (MIDI routing, the controller, the controller cart's song). Observers are kept, in the order they were
   *  added: the store graph's own (the render list's prune, the UI notify) and a host's (the plugin's watched ROMs)
   *  each see every change, and none replaces another. The audio side needs no observer, since the graph this
   *  store publishes carries all of it. */
  addOnSystemsChange(fn: () => void): void {
    this.systemsObservers.push(fn);
  }

  private notifySystemsChange(): void {
    // One observer's throw must not skip the ones after it (the UI's notify, the plugin's watched ROMs), nor fail the
    // edit that signalled, nor replace a failed load's own error, which its failure paths throw after notifying: each
    // observer is isolated, and its throw logged.
    for (const fn of this.systemsObservers) {
      try {
        fn();
      } catch (e) {
        console.warn(`[project] a systems observer threw: ${String(e)}`);
      }
    }
  }

  /** Install a hook fired on ANY project-state change — settings edits (setLayout / setZoom / …) and
   *  dirty transitions (mutation, save, export, new, load). Distinct from addOnSystemsChange, which fires on
   *  a systems-structure change or a change to a setting the graph's script nodes read (MIDI routing, the
   *  controller). A UI multiplexer wires this to re-render the settings / dirty views, which would otherwise
   *  never be notified. */
  setOnChange(fn: () => void): void {
    this.onChangeCb = fn;
  }

  settings(): ProjectSettings {
    this.adoptPending();
    return { ...this.projectSettings, sections: { ...this.projectSettings.sections } };
  }
  currentPath(): string {
    return this.path;
  }
  /** How many whole projects this store has adopted (new, load): a signal for a service that must re-resolve. */
  revision(): number {
    return this.projectRevision;
  }
  /** The project's own name - what the user typed under Project > Name, "" when they haven't. The only
   *  name persisted in the .rplg; a derived one never is (see `displayName`). */
  name(): string {
    return this.projectName;
  }
  /** The name to SHOW (recents entry, window / menu titles): the user's name when set, else one derived
   *  from the live systems. Never written to the .rplg - a nameless project stays nameless on disk. */
  displayName(): string {
    return this.projectName || this.deriveName();
  }
  /** Set (or clear, with a blank value) the project's own name. Marks the project dirty, so the next save
   *  persists it. Returns whether the name actually changed. */
  setName(name: string): boolean {
    const trimmed = name.trim();
    if (trimmed === this.projectName) return false;
    this.projectName = trimmed;
    this.markDirty(); // fires onChangeCb - titles + the menu label follow
    return true;
  }
  isDirty(): boolean {
    return this.dirty;
  }

  /** The packs the open project needs (docs/downloadable-packs-m3-design.md section 2.4): its placeholders' and its
   *  live systems' missing roles', each pack once with what it covers. */
  missingPacks(): MissingPack[] {
    return missingPacksOf(this.systems.slotView());
  }

  // The system every derived name speaks for: the focused one, else the first. undefined with no systems.
  private primarySystem(): SystemEntry | undefined {
    return this.systems.primary();
  }

  // The name derived from the system instances: the primary system's paired-sav override stem, else its rom
  // stem, minus the extension - "the sav name, or the rom name if there's no [explicit] sav". Empty
  // (embedded / no systems) yields "", leaving the recents basename fallback.
  private deriveName(): string {
    const primary = this.primarySystem();
    return primary ? stem(primary.savPath || primary.romPath || "") : "";
  }

  // The name a recents entry is recorded under: the project's own name when it has one, else the primary
  // cart's identity, "<sav.ext> [<rom>]" - the LOADED sav's FILENAME (extension and all, so `.sav` vs `.srm`
  // reads off the label) then the ROM's stem, bracketed so the pair groups visually against the working-song
  // name the menu puts in front of it ("SONG - mysongs.sav [LSDj-v5.3.0]"). The sav segment needs a sav to
  // speak for - an explicit override, or the suffix-derived sibling of a battery cart - and is named in full
  // even when its stem is just the ROM's (the usual `<rom>.sav` case), so every cart reads the same way.
  // A cart with no battery and no override has no sav to name, so it's the bare ROM stem; an embedded cart
  // (no paths at all) is empty, which leaves the recents basename fallback to label it. The working-song
  // name is recorded separately (`currentSong`) and leads the composed label.
  private recentName(): string {
    if (this.projectName) return this.projectName;
    const primary = this.primarySystem();
    if (!primary) return "";
    const rom = stem(primary.romPath || "");
    const hasSav = !!primary.savPath || primary.battery;
    const savPath = hasSav ? resolveSavPath(primary.romPath, primary.savSuffix, primary.savPath) : "";
    const sav = savPath ? basename(savPath) : "";
    return sav && rom ? `${sav} [${rom}]` : sav || rom;
  }

  // The primary system's working-song name (a tracker cart's loaded song), for the recents label. undefined
  // for a non-tracker system or when there's no readable SRAM.
  private currentSong(): string | undefined {
    const primary = this.primarySystem();
    if (!primary) return undefined;
    const catalog = resolveSongCatalog(primary.roles);
    if (!catalog) return undefined;
    const sram = this.backend.readSram(primary.id);
    // Work RAM too: a console whose working song lives there (smsggdj) can only name it from the live
    // core, and the recents row this feeds is the whole point of asking.
    return sram ? catalog.workingName(sram, this.backend.readRam(primary.id) ?? undefined) ?? undefined : undefined;
  }

  /** Record `song` as a recents row for the open project. Recents holds one row per song, so this adds a row
   *  the first time a song is seen and moves its row to the front when you come back to it. Nothing to
   *  record without a project path (never saved) or a song name. Returns whether the list changed. Used
   *  where the song is KNOWN - a settled song request names the song it just loaded, with no need to wait
   *  for the core to publish a fresh snapshot. */
  recordSong(song: string): boolean {
    if (!this.path || !song) return false;
    return this.recent.add(this.path, this.recentName(), song);
  }

  // Record the project's own Recent row at the moment it becomes the open project (save / load / adopt) -
  // unless its primary cart is a tracker that cannot yet say what it holds. smsggdj's working song is work
  // RAM, and for the cart's first seconds that RAM is the boot sequence's, not the cart's: recording then
  // wrote a SONGLESS row for a project that was about to have a song, and the song watcher added the real
  // row a few seconds later, so Recent showed both. The row is owed instead, and syncRecent pays it on the
  // first tick the cart is ready - once, and correct on first appearance.
  private recordProjectRow(path: string): void {
    const sys = this.primarySystem();
    if (sys && resolveSongCatalog(sys.roles) && !workingSongReady(this.systems, sys)) {
      this.recentPending = true;
      return;
    }
    this.recentPending = false;
    this.recent.add(path, this.recentName(), this.currentSong());
  }

  /** Keep the Recent list in step with the focused cart. Two jobs, both cheap enough for a timer (the UI
   *  calls this every ~half second): pay an owed project row (see recordProjectRow) once the cart can be
   *  read, songless when the cart is genuinely blank; and record a song change the app did not make -
   *  the user picking a song on LSDj's / risa's / smsggdj's own file screen, which nothing else can see.
   *  RecentStore.add no-ops (no write, no notify) while the answer is unchanged. Returns whether the
   *  list changed. */
  syncRecent(): boolean {
    if (!this.path) return false; // never saved: nothing to record against
    if (this.recentPending) {
      const sys = this.primarySystem();
      if (sys && !workingSongReady(this.systems, sys)) return false; // still booting - next tick
      this.recentPending = false;
      return this.recent.add(this.path, this.recentName(), this.currentSong());
    }
    const song = this.currentSong();
    return song ? this.recordSong(song) : false;
  }

  /** Ask for a song to be loaded into the primary cart, and settle it when the cart can take it.
   *
   *  ONE mechanism for both places a song load starts - a Recent row (by name) and a Songs-menu row (by
   *  index) - because both were doing the load themselves, immediately, and on a console whose working
   *  song is work RAM "immediately" can be before the cart has booted: the write landed, `song_new` ran,
   *  and the song was gone. A Recent load used to work only because the discard prompt in front of it
   *  cost the user a couple of seconds. The request is parked here and `settleSong` applies it on the
   *  first tick the cart is ready; the UI settles once per frame while one is parked. A new request
   *  replaces the old (the user changed their mind); a new project clears it. */
  requestSong(req: SongRequest): void {
    this.songRequest = { ...req, ticks: 0, asked: false };
  }
  /** Drop a parked request - the user declined the discard, or nothing should load any more. */
  cancelSong(): void {
    this.songRequest = null;
  }
  /** The user agreed to discard the working song; the next settle loads. */
  confirmSong(): void {
    if (this.songRequest) this.songRequest.confirmed = true;
  }
  hasSongRequest(): boolean {
    return this.songRequest !== null;
  }

  /** Try to apply the parked song request. Called once per frame by the UI while a request exists, and
   *  once inline by whoever made the request (a cart that is already up - LSDj, risa, a running
   *  smsggdj - loads right there, so the menu keeps its immediacy).
   *
   *  The discard guard runs HERE, at apply time, because that is the only time the cart's working song
   *  is real: guarding a Recent load before the cart had booted was the "unsaved changes" prompt for a
   *  song nobody had written. It is asked once - the answer arrives through confirmSong / cancelSong,
   *  and until then every tick is "waiting". A request that arrived confirmed (the Songs menu guards its
   *  own rows first) skips it. Loading the song a Recent row names when it is ALREADY the working song is
   *  a no-op, reported as loaded; a menu row always loads, since re-loading the song you are on is a
   *  documented way to throw edits away. */
  settleSong(): SongSettle {
    const req = this.songRequest;
    if (!req) return "idle";
    // The named system (followed through a reset or reload), else the primary - and a named system that is
    // GONE drops the request rather than falling back to some other instance.
    const targetId = req.systemId !== undefined ? this.systems.currentId(req.systemId) : undefined;
    // Rebuilt under it (Load State, Load SRAM, a reset): whatever the confirmation agreed to discard is not
    // what the cart holds now - a Load State can restore unsaved work - so ask again if there is anything.
    if (targetId !== undefined && targetId !== null && targetId !== req.systemId) {
      req.systemId = targetId;
      req.confirmed = false;
      req.asked = false;
    }
    const sys = req.systemId !== undefined
      ? this.systems.systems().find((e) => e.id === targetId)
      : this.primarySystem();
    const catalog = sys ? resolveSongCatalog(sys.roles) : undefined;
    if (!sys || !catalog) return this.dropSongRequest();
    // A reset's carry still to land is the cart's song too: applied first, the request would be
    // overwritten by it a frame later - the Load silently undone, the song "discarded" coming back.
    if (!workingSongReady(this.systems, sys) || this.systems.isRestoringSong(sys.id)) {
      if (++req.ticks <= SONG_REQUEST_BUDGET) return "waiting";
      console.warn(`[project] song request ${req.name ?? `#${req.index}`} dropped: the cart never became ready`);
      return this.dropSongRequest();
    }
    const sram = this.systems.readSram(sys.id);
    if (!sram) return this.dropSongRequest();
    const songs = catalog.list(sram);
    const target = req.index !== undefined ? songs.find((s) => s.index === req.index) : songs.find((s) => s.name === req.name);
    if (!target) return this.dropSongRequest(); // renamed / deleted since the row was recorded
    if (req.index === undefined && catalog.workingName(sram, this.backend.readRam(sys.id) ?? undefined) === target.name) {
      this.songRequest = null; // already the working song: nothing to load, nothing to lose
      this.recordSong(target.name);
      return "loaded";
    }
    if (!req.confirmed) {
      if (req.asked) return "waiting"; // the prompt is up
      // By index (a Songs-menu row) the question is plain "would this load lose work"; the by-NAME form
      // treats the working song sharing the target's name as "already loaded, nothing to lose", which for a
      // DIFFERENT song of the same name let a re-asked request load over unsaved work without asking.
      const discards = req.index !== undefined
        ? songLoadWouldDiscard(this.systems, sys)
        : songLoadByNameWouldDiscard(this.systems, sys, target.name);
      if (discards) {
        req.asked = true;
        const working = catalog.workingName(sram, this.backend.readRam(sys.id) ?? undefined) || "the working song";
        return { kind: "discard", song: target.name, working };
      }
    }
    this.songRequest = null;
    // A cart that can be loaded LIVE is (the song goes straight into work RAM, no `.sav` rewrite, no
    // reboot); the others take the cold-boot spine, whose reboot restores their working song from the
    // image it just wrote.
    const ok = resolveTracker(sys.roles)?.liveLoad
      ? loadSongLive(this.backend, this.systems, sys, target.index)
      : mutateLiveSav(this.backend, this.systems, sys, (sav) => catalog.load(sav, target.index));
    if (!ok) return "dropped";
    // By NAME, now: the row should be at the top of Recent before the user gets back there, and a cold
    // boot's fresh snapshot is not needed to know which song was just loaded.
    this.recordSong(target.name);
    return "loaded";
  }

  private dropSongRequest(): "dropped" {
    this.songRequest = null;
    return "dropped";
  }

  setLayout(v: SystemLayout): boolean {
    return this.setEnumSetting("layout", v);
  }
  setMidiRouting(v: MidiRouting): boolean {
    if (!this.setEnumSetting("midiRouting", v)) return false;
    // The routing node is placed from this setting at each publish, so publish: otherwise the audio thread keeps
    // routing by the old mode until an unrelated structural edit.
    this.publishGraph(false);
    this.notifySystemsChange();
    return true;
  }
  setAudioRouting(v: AudioRouting): boolean {
    if (!this.setEnumSetting("audioRouting", v)) return false;
    this.publishRouting(); // the graph's output wiring, re-arming the NES tap
    return true;
  }
  setZoom(n: number): boolean {
    if (n < 0 || n > ZOOM_MAX) return false; // out of range → reject
    if (n === this.projectSettings.zoom) return true; // already there: not an edit
    this.projectSettings = { ...this.projectSettings, zoom: n };
    this.markSettingsChanged();
    return true;
  }

  /** Empty project: tear down systems, reset settings/path, mark clean. */
  newProject(): void {
    this.projectRevision++;
    this.systems.clear();
    this.projectSettings = { ...defaultSettings(), sections: defaultSections(this.sections) };
    this.sectionsTaken = this.sections.length;
    this.publishRouting(); // place nothing, at the default routing
    this.path = "";
    this.projectName = "";
    this.dirty = false;
    this.songRequest = null; // whatever was waiting was for a cart that no longer exists
    this.recentPending = false;
    this.notifySystemsChange(); // its observers: there are no systems now
    this.onChangeCb();
  }

  /** Open a ROM as a fresh project: reset to empty, build the ROM as the sole system, then adopt its
   *  `<rom>.rplg` sibling (recents + current path). The "new project from a ROM" op - what the start
   *  menu does from empty, reusable when a project is already open. The caller resolves the ROM-vs-project
   *  branch first (FileSelection.resolveLoad), so `loadRom`'s sibling-project defer never fires here. */
  openRom(romPath: string, opts?: { explicitSav?: string }): void {
    this.newProject();
    this.systems.loadRom(romPath, opts);
    this.adoptRomProject(romPath);
  }

  /** Save a thin `.rplg` (raw JSON, paths rebased relative to its folder). Records it
   *  in recents + as the current project, and marks clean. */
  save(path: string): boolean {
    this.adoptPending();
    // A blank name is omitted.
    const held = this.systems.placeholders();
    const cfg = buildConfig(this.projectSettings, this.systems.systems(), this.projectName, held);
    const json = serializeConfig(cfg, dirname(path), (p) => this.backend.canonicalize(p));
    if (!this.backend.writeFileAtomic(path, enc.encode(json))) return false;
    this.recordProjectRow(path); // the recents label - the cart's identity unless the user named it
    this.path = path;
    this.dirty = false;
    this.onChangeCb();
    return true;
  }

  /** Adopt a freshly-loaded ROM as its sibling project so it lands in recents. On the first open of a
   *  ROM (no `<rom>.rplg` yet — `systems.loadRom` would have deferred to it otherwise), write the thin
   *  sibling via `save`, which records it in recents + adopts it as the current project + marks clean.
   *  A pre-existing sibling (only reachable via a paired-`.sav` load, which bypasses the auto-defer) is
   *  left untouched — just track it in recents + as the current path, keeping `dirty` so a pinned save
   *  override survives to the next save. Mirrors legacy's writeSiblingProject-on-load. */
  adoptRomProject(romPath: string): void {
    if (!romPath) return; // embedded ROMs (mgb) have no on-disk sibling to track
    const path = siblingRplgPath(romPath);
    if (!this.backend.fileExists(path)) {
      this.save(path);
      return;
    }
    this.recordProjectRow(path);
    this.path = path;
    this.onChangeCb();
  }

  /** Export a portable `.rplg` PKZIP: the thin project.json + each live system's
   *  SRAM/savestate gathered from the pump, keyed `systems/{i}/{sram,state}`. TS frames
   *  every entry; native only compresses. Records it in recents + as the current
   *  project, and marks clean. Returns false on a compression / write failure. */
  export(path: string): boolean {
    const archive = this.buildArchive(dirname(path));
    if (!archive || !this.backend.writeFileAtomic(path, archive)) return false;
    this.recordProjectRow(path);
    this.path = path;
    this.dirty = false;
    this.onChangeCb();
    return true;
  }

  /** Export to in-memory PKZIP bytes (the plugin's DPF state chunk) — the same archive `export`
   *  writes, but WITHOUT the recents/currentPath/dirty side-effects a host save has. Paths are left
   *  absolute (`baseDir=""`), so `loadBytes` round-trips them with no rebase. */
  exportBytes(): Uint8Array | null {
    return this.buildArchive("");
  }

  /** The `.rplg` archive itself: the thin project.json plus each live system's savestate and SRAM, keyed
   *  `systems/{i}/{state,sram}`. `baseDir` is the ONE thing the two callers differ by - a file export
   *  rebases asset paths relative to the file's directory, the DPF state chunk leaves them absolute so
   *  `loadBytes` round-trips with no rebase. Everything else was duplicated between them verbatim. */
  private buildArchive(baseDir: string): Uint8Array | null {
    this.adoptPending();
    const held = this.systems.placeholders();
    const cfg = buildConfig(this.projectSettings, this.systems.systems(), this.projectName, held);
    const json = serializeConfig(cfg, baseDir, (p) => this.backend.canonicalize(p));
    const entries: ZipEntry[] = [{ name: PROJECT_JSON, bytes: enc.encode(json) }];
    // Index i is the slot's, as buildConfig writes the systems: a placeholder's entries go back byte for byte under its
    // slot's index, and a removed system renumbers every later one's.
    this.systems.saveOrder().forEach((slot, i) => {
      if ("held" in slot) {
        const keyOf: Record<string, (i: number) => string> = { state: stateKey, sram: sramKey, song: songKey };
        for (const [name, bytes] of slot.held.blobs) {
          const key = keyOf[name];
          if (key) entries.push({ name: key(i), bytes });
        }
        return;
      }
      const sys = slot.live;
      const state = this.backend.readState(sys.id);
      if (state && state.length) entries.push({ name: stateKey(i), bytes: state });
      const sram = this.backend.readSram(sys.id);
      if (sram && sram.length) entries.push({ name: sramKey(i), bytes: sram });
      // Exported inside a reset's boot window (or the half second after it, before the savestate catches
      // up), the savestate holds the blank cart: ship the song beside it, so loading lands it after all.
      const carried = this.systems.exportableWorkingSong(sys.id);
      if (carried) entries.push({ name: songKey(i), bytes: encodeWorkingSong(carried) });
    });
    return this.backend.zip(entries);
  }

  /** Load a project from in-memory PKZIP bytes — the plugin's DPF state chunk (base64 of an `exportBytes`
   *  archive). Always a zip; on-disk files load via `load(path)` instead. `baseDir` rebases relative asset
   *  paths (`""` for the absolute-path DPF chunk). No recents/currentPath side-effects. */
  loadBytes(bytes: Uint8Array, baseDir = ""): LoadOutcome {
    const entries = this.backend.unzip(bytes);
    if (!entries) return { kind: "error" };
    const { config, blobs } = partitionEntries(entries);
    if (!config) return { kind: "error" }; // no project.json → not a RetroPlug archive
    return this.beginLoad(this.parse(dec.decode(config)), "", blobs, baseDir);
  }

  /** Load a project — a thin `.rplg` (raw JSON) or an export `.rplg.zip` (PKZIP). Routing is by
   *  EXTENSION, not content: a `.rplg` is always parsed as JSON (a zip masquerading as `.rplg` errors,
   *  never loads). Refuses a newer schema, and holds a project with missing files for relink. */
  load(path: string): LoadOutcome {
    return isZipProjectPath(path) ? this.loadZip(path) : this.loadThin(path);
  }

  /** Point a missing item at `newPath`, auto-fix its folder-mates, and complete the
   *  load when nothing remains missing. */
  relink(item: MissingFile, newPath: string): LoadOutcome {
    if (!this.pendingLoad) return { kind: "error" };
    const { cfg, path, blobs } = this.pendingLoad;
    const blobKeys = new Set(blobs.keys());
    relinkInConfig(cfg, item, newPath);
    autoFindSiblings(cfg, dirname(newPath), blobKeys, (p) => this.backend.fileExists(p));
    const missing = scanMissingFiles(cfg, blobKeys, (p) => this.backend.fileExists(p));
    if (missing.length) return { kind: "missing", missing };
    this.pendingLoad = null;
    return this.commit(cfg, path, blobs);
  }

  /** Abandon a load that was awaiting relink. */
  cancelLoad(): void {
    this.pendingLoad = null;
  }

  // --- internals ----------------------------------------------------------

  // Thin `.rplg`: raw JSON, no embedded blobs — adopt each system from disk. It MUST be pure JSON: a zip
  // (or any non-JSON) is rejected with an error, never silently coerced to an empty project (parseConfig
  // never throws, so the explicit parseJsonObject guard is what enforces "pure JSON or error").
  private loadThin(path: string): LoadOutcome {
    const bytes = this.backend.readFile(path);
    if (!bytes) return { kind: "error" };
    const text = dec.decode(bytes);
    if (!parseJsonObject(text)) {
      console.error(`.rplg is not pure JSON (a zip? zip projects must use .rplg.zip): ${path}`);
      return { kind: "error" };
    }
    return this.beginLoad(this.parse(text), path, new Map(), dirname(path));
  }

  // Export `.rplg.zip`: PKZIP of project.json + per-system blobs that seed each emulator.
  private loadZip(path: string): LoadOutcome {
    const bytes = this.backend.readFile(path);
    if (!bytes) return { kind: "error" };
    const entries = this.backend.unzip(bytes);
    if (!entries) return { kind: "error" };
    const { config, blobs } = partitionEntries(entries);
    if (!config) return { kind: "error" }; // no project.json → not a RetroPlug archive
    return this.beginLoad(this.parse(dec.decode(config)), path, blobs, dirname(path));
  }

  // Shared load tail: refuse-newer, absolutize, blob-aware missing scan, then pend for
  // relink or commit. `blobs` is empty for a thin load, populated for an export.
  private beginLoad(cfg: ProjectConfig, path: string, blobs: Map<string, Uint8Array>, baseDir: string): LoadOutcome {
    if (checkVersion(parseProjectVersion(cfg.schemaVersion), K_PROJECT) === VersionCheck.Newer)
      return { kind: "incompatible" };
    toAbsolute(cfg, baseDir);
    const blobKeys = new Set(blobs.keys());
    const missing = scanMissingFiles(cfg, blobKeys, (p) => this.backend.fileExists(p));
    if (missing.length) {
      this.pendingLoad = { cfg, path, blobs };
      return { kind: "missing", missing };
    }
    return this.commit(cfg, path, blobs);
  }

  // Rebuild the systems from a resolved config + adopt the settings; mark clean. Each
  // system's SRAM/savestate blobs (export only) seed its emulator via adopt.
  private commit(cfg: ProjectConfig, path: string, blobs: Map<string, Uint8Array>): LoadOutcome {
    this.projectRevision++;
    try {
      // The clear publishes the emptied graph itself, which can throw too, so it is inside the try as well.
      this.systems.clear();
      // Built one by one, placed together: the graph is published once, with the loaded routing.
      this.holdGraph = true;
      // In file order, so each system takes its slot: a parsed one is adopted, a placeholder held with its entries.
      // Keyed by the system's index in the FILE: a system the parse dropped keeps its entries to itself.
      const order = [
        ...cfg.systems.map((system, k) => ({
          index: sourceIndexOf(cfg, k),
          system,
          raw: (cfg.sources?.[k]?.raw ?? (system as unknown)) as Readonly<Record<string, unknown>>,
          held: undefined,
        })),
        ...(cfg.placeholders ?? []).map((held) => ({ index: held.index, system: undefined, raw: held.raw, held })),
      ].sort((a, b) => a.index - b.index);
      for (const { index, system, raw, held } of order) {
        const sram = blobs.get(sramKey(index));
        const state = blobs.get(stateKey(index));
        const songBytes = blobs.get(songKey(index));
        const kept = new Map<string, Uint8Array>();
        if (state) kept.set("state", state);
        if (sram) kept.set("sram", sram);
        if (songBytes) kept.set("song", songBytes);
        if (held) this.systems.addPlaceholder(held.raw, kept, held.needs);
        else this.systems.adoptOrHold(system!, raw, seedOf(sram, state, songBytes), kept);
      }
    } catch (e) {
      // The systems adopted before the throw are built and listed, so place them as the final publish would, with
      // their protocol nodes: a graph left at the clear's would free their cores under the store, and refuse
      // every later edit. (A throw in the clear's own publish lists none, and this places none, as it tried to.)
      // Then tell the structure's observers, which the quiet clear and adopts have not: the UI would keep the
      // previous project's tiles, and the plugin would watch that project's ROMs. A throw placing them is logged here,
      // and an observer's by notifySystemsChange, so the load's own error is the one that propagates.
      this.holdGraph = false;
      // Placed the way the success path places them, drop-and-retry included: a document the engine refuses here
      // would otherwise leave the store listing systems the engine does not run.
      try {
        this.placeLoadedSystems();
      } catch (pe) {
        console.warn(`[project] placing the systems a failed load adopted threw: ${String(pe)}`);
      }
      this.notifySystemsChange();
      throw e;
    } finally {
      this.holdGraph = false;
    }
    this.projectSettings = { ...defaultSettings(), ...cfg.settings };
    this.sectionsTaken = this.parsedWith.get(cfg) ?? this.sections.length;
    try {
      this.placeLoadedSystems(); // place the loaded systems, with the loaded project's routing
      this.systems.writeHeldBatteries(); // a working-song archive's battery, over the restored savestate's own
    } catch (e) {
      // Every system is adopted by now, so the observers hear of them as the rebuild's failure path tells them:
      // once, here, as the success path below is not reached.
      this.notifySystemsChange();
      throw e;
    }
    this.projectName = cfg.name ?? ""; // only a name the user gave the project is stored; blank = unnamed
    this.songRequest = null; // a request parked against the previous cart cannot apply to this one
    this.recentPending = false;
    if (path) this.recordProjectRow(path); // in-memory loads (plugin state chunk) pass "" - no recents entry
    this.path = path;
    this.dirty = false;
    this.notifySystemsChange(); // its observers: the rebuilt systems (the adopt path is quiet)
    this.onChangeCb();
    const missingPacks = this.missingPacks();
    return missingPacks.length
      ? { kind: "loaded", systems: this.systems.systems().length, missingPacks }
      : { kind: "loaded", systems: this.systems.systems().length };
  }

  private setEnumSetting(key: "layout" | "midiRouting" | "audioRouting", value: string): boolean {
    if (!(SETTING_VALUES[key] as readonly string[]).includes(value)) return false; // unknown → reject
    if (this.projectSettings[key] === value) return true; // already there: not an edit
    this.projectSettings = { ...this.projectSettings, [key]: value } as ProjectSettings;
    this.markSettingsChanged();
    return true;
  }

  /** A project with nothing of its own yet: no systems, no file, no name. The start screen's settings rows edit such a
   *  project (Settings > MIDI's picks, Layout, Zoom, the MIDI and audio routings), and a prompt to save one protects
   *  nothing: opening a ROM starts a new project anyway (openRom calls newProject, which resets the settings), and a
   *  close that saved one would write a .rplg holding only settings. The edit itself is kept, so it applies to the audio
   *  and MIDI streams as it lies, and stays with this project when a system is added to it (Load mGB adds one); opening
   *  a ROM resets it with the rest of the settings. A pathless project WITH systems is a project: it is what the close
   *  guard exists for. */
  private isPristine(): boolean {
    return this.systems.slotView().length === 0 && this.path === "" && this.projectName === "";
  }

  /** A settings edit landed: unsaved work in a project, an edit alone in an empty one. The change callback fires either
   *  way, so what shows a setting repaints. */
  private markSettingsChanged(): void {
    if (this.isPristine()) this.onChangeCb();
    else this.markDirty();
  }

  /** Publish the whole graph: the systems as they stand, wired by the current audio-routing mode, with their
   *  script nodes. Called on set / load / reset, every one re-arming the NES tap, as a routing change always has, even
   *  to the mode already set. */
  private publishRouting(): void {
    this.publishGraph(true);
  }

  /** Place the systems a load adopted, once for all of them. A document the engine refuses is published again without
   *  the system the refusal names (an unreadable ROM, a node whose stored settings this build cannot read), with a
   *  note saying which, until a document plans or no system is left: one bad system costs only itself. */
  private placeLoadedSystems(swapped: ReadonlyMap<number, PlaceholderEntry> = new Map()): void {
    for (;;) {
      if (this.publishGraph(true)) return;
      // A system's own node is sys-<id>; its protocol nodes are sys-<id>/<kind> and sys-<id>/<kind>/out, and native
      // reports a node's own failure under that node's id (Planner.cpp), so a refusal naming either belongs to the
      // system. What names no node cannot be charged to one: an unparsable document, a tap that arms a mode or a
      // system outside the slots, two system nodes naming one system, planning out of memory.
      let refusal: GraphError | undefined;
      let id = 0;
      for (const error of this.graph.lastErrors) {
        const match = /^sys-(\d+)(?:\/|$)/.exec(error.nodeId);
        if (!match) continue;
        refusal = error;
        id = Number(match[1]);
        break;
      }
      // A system a re-resolve swapped in is not lost with its document: it goes back as the placeholder it was.
      const held = swapped.get(id);
      const nameOf = (raw: Readonly<Record<string, unknown>>): string =>
        String(raw.romPath || "") || (raw.embeddedRom ? `the embedded ${String(raw.embeddedRom)}` : "a system");
      let dropped: { name: string } | undefined;
      if (held) {
        if (this.systems.discardToPlaceholder(id, held, refusal?.message)) dropped = { name: nameOf(held.raw) };
      } else if (id > 0 && this.reresolving) {
        // A system that ran before this re-resolve is not lost to what a pack brought: the role node the engine
        // refused is left out and the document sent again; a refusal of its own node leaves it as it was.
        if (refusal && this.leaveOutRefusedRole(id, refusal)) continue;
        console.warn(
          `[systems] the engine refused a document naming system ${id} (${refusal?.code}: ${refusal?.message}); ` +
            `the project keeps it`,
        );
        return;
      } else if (id > 0) {
        const gone = this.systems.discard(id);
        if (gone) dropped = { name: gone.romPath || `the embedded ${gone.embeddedRom}` };
      }
      if (!dropped) {
        // A refusal no system explains leaves the store listing systems the engine does not run: say so rather
        // than returning silently, so a user knows why nothing plays.
        if (!refusal) {
          const why = this.graph.lastErrors[0];
          const reason = why ? `${why.code}: ${why.message}` : "no reason given";
          console.warn(
            `[systems] the engine refused the systems a project load placed, naming no system: the project lists ` +
              `${this.systems.systems().length} system(s) the engine does not run (${reason})`,
          );
        }
        return; // nothing left to drop: either no refusal named a system, or the system it named is already gone
      }
      console.warn(
        held
          ? `[systems] ${dropped.name}: the engine refused it, so it is held as a placeholder ` +
              `(${refusal?.code}: ${refusal?.message})`
          : `[systems] ${dropped.name}: the engine refused it, so the project loads without it ` +
              `(${refusal?.code}: ${refusal?.message})`,
      );
    }
  }

  /** Leave out the role of system `id` whose node `error` names (`sys-<id>/<kind>` or its `/out`); false when it names
   *  no role of the system, or the kind is already left out. */
  private leaveOutRefusedRole(id: number, error: GraphError): boolean {
    const e = this.systems.systems().find((s) => s.id === id);
    if (!e) return false;
    for (const r of e.roles) {
      const node = protocolId(id, r.kind);
      if (error.nodeId === node || error.nodeId === `${node}/out`) {
        return this.systems.leaveOut(id, r.kind, error.message);
      }
    }
    return false;
  }

  private markDirty(): void {
    this.dirty = true;
    this.onChangeCb();
  }
}
