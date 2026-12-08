// Settings > Packs' actions and the Missing Packs notice's install (docs/downloadable-packs-m4b-design.md section 3):
// each runs one of the shell's pack functions and answers through a notice, so the page and the notice share one
// spelling of every outcome. Also the listing the page draws, cached per pack-status revision: reading it is a
// state.json read, and App builds the start menu (Settings among it) at every render while the project is empty. No
// React: the pure tier drives this with a fake picker and fake hooks.
import type { FileBrowserOpts } from "@retroplug/core/host";
import { basename, dirname } from "../../src/pathUtil";
import { installPack, keepPack, removePack } from "../../src/packs/installPack";
import { loadPackNow } from "../../src/packs/loadPackNow";
import { packListing, type PackListing } from "../../src/packs/packListing";
import { developmentNotice, installNotice, type Notice } from "../../src/packs/packSettings";
import { contributionsVersion } from "../../src/contributions/registry";
import { packStatusRevision } from "../../src/packs/refusals";
import type { UserConfigStore } from "../../src/userConfigStore";
import { snapshot as packIndexSnapshot } from "./packIndex";

export interface PackActionHost {
  /** The host's file or folder picker: the picked path, or null for a cancel. */
  readonly browse: (opts: FileBrowserOpts) => Promise<string | null>;
  readonly notify: (notice: Notice) => void;
  readonly userConfig: Pick<UserConfigStore, "addDevelopmentPack" | "removeDevelopmentPack">;
}

export interface PackActions {
  installFromFile(): Promise<void>;
  addFolder(): Promise<void>;
  remove(id: string): void;
  keep(id: string): void;
  removeFolder(folder: string): void;
}

const NOT_SAVED: Notice = {
  title: "Not Saved",
  body: "config.json would not take the change: a newer RetroPlug wrote it, or it cannot be written.",
};

let cache: { readonly key: string; readonly listing: PackListing } | null = null;
let epoch = 0;
const listeners = new Set<() => void>();

/** The listing Settings > Packs draws: read again once the packs' status moved, a contributions commit landed (a live
 *  load in this module set that sets no pack status, such as the bridge's `__rp_loadPackNow`) or forgetPackListing was
 *  called. */
export function currentPackListing(): PackListing {
  const key = `${packStatusRevision()}:${contributionsVersion()}`;
  if (!cache || cache.key !== key) cache = { key, listing: packListing() };
  return cache.listing;
}

/** Read the listing again at the next ask, and tell subscribers (App re-renders, so the page is rebuilt): the page
 *  opened, or an action finished. Call it from an event handler, never from a render or a menu builder. */
export function forgetPackListing(): void {
  cache = null;
  epoch++;
  for (const l of [...listeners]) l();
}

/** How many times the listing was forgotten: a snapshot for useSyncExternalStore. */
export function packListingEpoch(): number {
  return epoch;
}

/** Call `listener` after every forgetPackListing; returns the unsubscribe. */
export function subscribePackListing(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** A picked folder, or the folder of a picked pack.json (a Windows folder picker opens a file dialog). */
const folderOf = (picked: string): string => (basename(picked) === "pack.json" ? dirname(picked) : picked);

export function packActions(host: PackActionHost): PackActions {
  return {
    async installFromFile() {
      // An install while the store downloads would race it over the same state.
      if (packIndexSnapshot().s.download !== undefined) {
        host.notify(installNotice({ refused: "a download is already running" }));
        return;
      }
      const file = await host.browse({ title: "Install Pack", patterns: ["*.rppack"] });
      if (!file) return;
      const answer = await installPack(file);
      forgetPackListing();
      host.notify(installNotice(answer));
    },
    async addFolder() {
      const picked = await host.browse({ title: "Add Development Pack", patterns: ["pack.json"], directory: true });
      if (!picked) return;
      const folder = folderOf(picked);
      if (host.userConfig.addDevelopmentPack(folder) === "refused") {
        host.notify(NOT_SAVED);
        return;
      }
      const answer = await loadPackNow(folder);
      forgetPackListing();
      host.notify(developmentNotice(folder, answer));
    },
    remove(id) {
      const r = removePack(id);
      if ("refused" in r) host.notify({ title: "Remove Failed", body: r.refused });
    },
    keep(id) {
      const r = keepPack(id);
      if ("refused" in r) host.notify({ title: "Keep Failed", body: r.refused });
    },
    removeFolder(folder) {
      if (host.userConfig.removeDevelopmentPack(folder) === "refused") host.notify(NOT_SAVED);
    },
  };
}
