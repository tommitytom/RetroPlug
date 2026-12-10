// The CLI's mock host (rp:mock): a host of the cli shared-module set, registered in the set's table, which the SDK's
// mockProjects imports by name (docs/downloadable-packs-part6c1-plan.md). Each project is a MockBackend (no core: the
// test writes each system's work RAM and battery) under a ProjectStore built over the registries this context holds,
// the packs the session loaded included, and the tracker host's verbs bound to the two.
import { MockBackend } from "./mockBackend";
import { ProjectStore } from "../src/projectStore";
import { RecentStore } from "../src/recentStore";
import { buildAppRegistry } from "../src/appHost";
import { mutateLiveSav, saveWorkingSong, savEditWouldDiscard, songLoadWouldDiscard } from "../src/tracker/liveSav";
import { hasUnsavedChanges, unsavedChanges } from "../src/unsavedChanges";
import type { Session } from "../src/bootSession";
import type { MockProject, MockProjects } from "../src/mockProjectTypes";

/** A session's mock projects. The session is asked for so its packs have loaded before a project's registry is
 *  built. */
export async function openMockProjects(_session: Session): Promise<MockProjects> {
  return {
    create(): MockProject {
      const backend = new MockBackend("/cfg");
      const project = new ProjectStore(backend, new RecentStore(backend), buildAppRegistry());
      const systems = project.systems;
      return {
        backend,
        project,
        saveWorkingSong: (sys) => saveWorkingSong(backend, systems, sys),
        mutateLiveSav: (sys, fn) => mutateLiveSav(backend, systems, sys, fn),
        savEditWouldDiscard: (sys) => savEditWouldDiscard(systems, sys),
        songLoadWouldDiscard: (sys) => songLoadWouldDiscard(systems, sys),
        unsavedChanges: () => unsavedChanges(backend, project),
        hasUnsavedChanges: () => hasUnsavedChanges(backend, project),
      };
    },
  };
}
