// The UI surface's host (docs/modular-graph-phase-f4b-design.md section 3.2): built once, in App.tsx, over the store
// graph, and the way a cart's or a console's UI code reaches the shell. It offers the ten groups a UI has - files, png,
// systems, songs, liveSongs, dialogs, devices, views, project, config - and nothing a UI cannot do: no kits (the UI
// composes no audio driver) and no process (the UI does not own the process).
import type { UiHost } from "@retroplug/ui/contribution";
import type { AppStores } from "../../src/appStores";
import type { ControlPlaneBackend } from "../../src/backend";
import type { SystemsStore } from "../../src/systemsStore";
import type {
  AudioDeviceHost, Call, ConfigHost, DevicesHost, Host, MidiDeviceHost, ProjectHost, SystemInfo, SystemsHost,
  ViewsHost,
} from "@retroplug/core/host";
import { roleConfig } from "@retroplug/core/systemRoles";
import { filesPngHost } from "../../src/hostGroups";
import { resolveSavPath } from "../../src/savPaths";
import { cartNodeId, drivenCartSystem, systemNodeId } from "../../src/graph/buildGraph";
import { listStorages } from "../../src/storages";
import { mutateLiveSav } from "../../src/tracker/liveSav";
import { makeCall } from "../../src/rpcClient";
import { createMidiClient } from "../../src/realBackend";
import { batteryListing } from "../../src/batteryListing";
import { native } from "./nativeHooks";

/** The UI surface's host, and the one definition of it: the ui package declares it (`@retroplug/ui/contribution`), so a
 *  contribution's builder is typed against the host the shell builds and a package, which may never import the shell,
 *  can still name it. This module re-exports the package's type rather than restating the group list. */
export type { UiHost } from "@retroplug/ui/contribution";

/** What the host needs that is not a store: the window the views open in and the song-import picker, both of them App's
 *  React state (the picker is useSongImport's overlay). */
export interface UiHostPeers {
  readonly views: ViewsHost;
  readonly beginImport: (sys: SystemInfo, source: Uint8Array) => void;
  /** Whether the menu is on screen (the shell's own state): what a poll needs to know before repainting for a value only
   *  a row prints. Undefined is "assume it could be". */
  readonly menuOpen?: boolean;
}

/** The host groups an import uses - the file I/O, the PNG codec and the running systems - over a backend and a systems
 *  store. `createUiHost` spreads it into the UI host, and the host-groups test builds it on its own; a surface's whole
 *  host satisfies the import hook either way. */
export function importHost(
  backend: ControlPlaneBackend,
  systems: SystemsStore,
): Host<"files" | "png" | "systems"> {
  return { ...filesPngHost(backend), systems: systemsHost(backend, systems) };
}

export function createUiHost(stores: AppStores, peers: UiHostPeers): UiHost {
  const systems = stores.project.systems;
  // The RPC caller and a MIDI client are built on first use: a UI that never builds an N8 client (every mock-tier test,
  // a DAW host with no device) must not need the native RPC channel to exist to have a host at all. A function rather
  // than a getter, so copying the group (`{ ...host.devices }`) does not resolve it.
  const audio = audioDeviceHost();
  const midi = midiDeviceHost();
  let rpc: Call | undefined;
  const devices: DevicesHost = {
    rpc: (method, ...params) => (rpc ??= makeCall())(method, ...params),
    midi: () => createMidiClient(),
  };
  return {
    ...importHost(stores.backend, systems),
    songs: { list: (bytes) => batteryListing(bytes) },
    liveSongs: {
      mutate: (sys, fn) => mutateLiveSav(stores.backend, systems, sys, fn),
      beginImport: peers.beginImport,
    },
    dialogs: { browse: (opts) => stores.backend.openFileBrowser(opts) },
    devices,
    views: peers.views,
    // Only when the shell says: an absent key means "assume the menu could be up", and a host built without it keeps
    // exactly its groups.
    ...(peers.menuOpen === undefined ? {} : { menuOpen: peers.menuOpen }),
    // The project's own settings, as this UI's packages read and edit them (docs/modular-graph-phase-f5a-design.md
    // section 6.4): the Launchpad's submenu is the client, and nothing about the section - its key's shape, the closed
    // values its `target` may take, what a section stamped newer than this build means - is the shell's business.
    project: {
      section: (key) => stores.project.section(key),
      setSection: (key, patch) => stores.project.setSection(key, patch),
      serviceState: (key) => stores.project.serviceState(key),
      revision: () => stores.project.revision(),
    } satisfies ProjectHost,
    config: {
      section: (key) => stores.userConfig.section(key),
      // "Does the file hold it": a patch that changed nothing counts, a refusal does not (see writeSection).
      setSection: (key, patch) => stores.userConfig.writeSection(key, patch) !== "refused",
    } satisfies ConfigHost,
    // The two device groups exist only where the host binds their hooks (the SDL standalone): a DAW-hosted editor and
    // the UI harness have no audio device or MIDI stream of their own, so their rows are not drawn at all rather than
    // drawn and inert.
    ...(audio ? { audioDevice: audio } : {}),
    ...(midi ? { midiDevice: midi } : {}),
  };
}

/** The audio device, over the standalone's hooks. Each call reads the global as it is NOW (a test installs a fake after
 *  import), and a host with none offers no group. */
function audioDeviceHost(): AudioDeviceHost | undefined {
  if (typeof native.__rp_audioDescribe !== "function") return undefined;
  return {
    describe: () => native.__rp_audioDescribe?.() ?? null,
    backendDrivers: (backend) => native.__rp_audioBackendDrivers?.(backend) ?? [],
    apply: (choice) => native.__rp_audioApply?.(choice) ?? null,
    status: () => native.__rp_audioStatus?.() ?? null,
  };
}

/** The MIDI stream, over the standalone's hooks. A host with no describe hook offers no group. */
function midiDeviceHost(): MidiDeviceHost | undefined {
  if (typeof native.__rp_midiDescribe !== "function") return undefined;
  return {
    describe: () => native.__rp_midiDescribe?.() ?? null,
    // Absent on a host that predates the hook (or has no stream): the service then follows the edges alone.
    state: native.__rp_midiState ? () => native.__rp_midiState?.() ?? null : undefined,
    apply: (selection, mode = "diff") => native.__rp_midiApply?.(selection, mode),
    transport: () => {
      const t = native.__rp_getTransport?.();
      if (!t) return null;
      // The tempo a clock master is driving is the one the row shows; our own comes back when it leaves. A host that
      // cannot say reads the free-run defaults, as the menu always did.
      const bpm = typeof t.bpm === "number" && t.bpm > 0 ? t.bpm : 120;
      return {
        playing: t.playing === true,
        external: t.external === true,
        bpm,
        localBpm: typeof t.localBpm === "number" && t.localBpm > 0 ? t.localBpm : bpm,
      };
    },
    setTransport: (playing) => native.__rp_setTransport?.(playing),
    setClockBpm: (bpm) => native.__rp_setClockBpm?.(bpm),
  };
}

/** The live systems of a project: the view, the battery, the role edits and the nodes the graph places them at. */
function systemsHost(backend: ControlPlaneBackend, systems: SystemsStore): SystemsHost {
  const view = () => systems.view();
  const drivenCart = () => {
    const cart = drivenCartSystem(
      view().map((system) => ({
        system,
        platform: system.platform,
        coreConfig: roleConfig(system.roles, system.core),
      })),
    );
    return cart ? { id: cart.system.id, nodeId: cartNodeId(cart.system.id) } : null;
  };
  return {
    view,
    setRoleConfig: (id, kind, config) => systems.setRoleConfig(id, kind, config),
    reload: (id) => systems.reloadSystem(id),
    readSram: (id) => systems.readSram(id),
    readRam: (id) => systems.readRam(id),
    loadSram: (id, path) => systems.loadSram(id, path),
    savPathOf: (id) => {
      const sys = view().find((s) => s.id === id);
      // A system that went away between the caller reading it and its write has no path, and quietly writing its
      // battery to "" would be a failure reported as a success.
      return sys ? resolveSavPath(sys.romPath, sys.savSuffix, sys.savPath) : null;
    },
    nodeIdOf: (id) => systemNodeId(id),
    drivenCart,
    stageNodeMidi: (nodeId, bytes) => backend.stageNodeMidi(nodeId, bytes),
    capability: (nodeId, op, args, onProgress) => backend.capability(nodeId, op, args, onProgress),
    storages: (id) =>
      listStorages(id, {
        capability: (nodeId, op, args) => backend.capability(nodeId, op, args),
        drivenCart: () => drivenCart(),
      }),
    currentId: (id) => systems.currentId(id),
  };
}
