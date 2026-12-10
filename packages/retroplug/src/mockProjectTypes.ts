// The shapes of the SDK's mock projects (docs/downloadable-packs-part6c1-plan.md): a store graph over an in-memory
// backend that runs no core, and the shell's tracker-host verbs bound to it, for a test that models a tracker cart
// (writes its work RAM and battery itself) against the host. The SDK's mockProjects hands them to a session, the host
// (testing/mockHost.ts) builds them; cli/sdk-types.d.ts declares the same shapes for consumers, and
// cli/sdkSurfaceCheck.ts holds the declaration to these one-way. Only what a tracker-host fuzz uses is here.
import type { ControlPlaneBackend } from "./backend";
import type { ProjectStore } from "./projectStore";
import type { SystemsStore } from "./systemsStore";
import type { LiveSavTarget, WorkingSongSave } from "./tracker/liveSav";
import type { UnsavedItem } from "./unsavedChanges";

/** What the mock recorded of a system it built: the savestate and battery it was seeded with. */
export interface MockBootView {
  readonly stateBytes?: Uint8Array;
  readonly sramBytes?: Uint8Array;
}

/** The backend: the control plane's file, memory and graph calls (a test may wrap any of them), and the mock's own
 *  seeding of files and of each system's work RAM and battery. */
export type MockBackendView = Pick<
  ControlPlaneBackend,
  "readFile" | "readRam" | "readSram" | "writeRam" | "writeSram" | "setGraph" | "readState" | "unzip"
> & {
  seed(path: string, contents: string | Uint8Array): void;
  setRam(id: number, bytes: Uint8Array): void;
  setSram(id: number, bytes: Uint8Array): void;
  bootOf(system: number): MockBootView | undefined;
};

/** The systems store's members a tracker-host model drives. */
export type MockSystemsStore = Pick<
  SystemsStore,
  | "addSystem" | "currentId" | "hasCarries" | "isRestoringSong" | "loadSram" | "loadState" | "newSramAs"
  | "observeWorkingSongs" | "pendingCarry" | "primary" | "reloadSystem" | "reset" | "saveState" | "setFocus"
  | "setRoleConfig" | "settleCarries" | "swapRom" | "systems" | "workingSongImage"
>;

/** The project store's members a tracker-host model drives, with its systems store. */
export type MockProjectStore = Pick<
  ProjectStore,
  "save" | "exportBytes" | "loadBytes" | "requestSong" | "settleSong" | "confirmSong" | "cancelSong" | "hasSongRequest"
> & { readonly systems: MockSystemsStore };

/** One mock project: its backend, its stores, and the tracker host's verbs bound to them (the shell's
 *  src/tracker/liveSav.ts and src/unsavedChanges.ts). */
export interface MockProject {
  readonly backend: MockBackendView;
  readonly project: MockProjectStore;
  saveWorkingSong(sys: LiveSavTarget): Promise<WorkingSongSave>;
  mutateLiveSav(sys: LiveSavTarget, fn: (sav: Uint8Array) => Uint8Array | null): boolean;
  savEditWouldDiscard(sys: LiveSavTarget): boolean;
  songLoadWouldDiscard(sys: LiveSavTarget): boolean;
  unsavedChanges(): UnsavedItem[];
  hasUnsavedChanges(): boolean;
}

/** A session's mock projects: each `create()` a fresh backend and store graph, over the packs this context loaded. */
export interface MockProjects {
  create(): MockProject;
}
