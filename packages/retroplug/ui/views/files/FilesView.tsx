// The Files view's body (docs/n8-sd-card-dma-design.md section 4.4): the storages a system presents (an emulated card's
// host folder, a device's real card), browsed and managed through the storage capability. It holds the model
// (filesTree.ts's FilesModel), runs each action as one job and re-lists; the tree is the pure part. Its Menu takes the
// keyboard only while this cell is the focused one (filesState.ts's filesFocus). The place it is at (storage, folder,
// status, a job in flight) lives in filesState.ts per system, so a remount (the in-app file browser takes the window
// while a dialog is up) resumes it; the host is read through a ref, as App builds a new one whenever its menu toggles.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { Box, useFrameDivider, useNativeEvent, type ViewComponentProps } from "@retroplug/ui-react";
import type { StorageEntry, StorageRef } from "../../../src/capability";
import { Menu } from "../../screens/menu/Menu";
import { RELATIVE } from "../../screens/menu/browseTree";
import { openPath } from "../../host/openPath";
import { closeFiles, filesFocus, filesPlaces, placeOf, setPlace, type FilesPlace } from "./filesState";
import { buildFilesTree, type FilesHandlers, type FilesModel } from "./filesTree";

/** Re-list a host folder about once a second (a device's card is never polled: a listing is a USB transfer). */
const POLL_FRAMES = 60;

/** The last path segment, whichever separator a native dialog used. */
const baseName = (path: string): string => path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function FilesView({ host, systemId, width, height }: ViewComponentProps): ReactNode {
  const hostRef = useRef(host);
  hostRef.current = host;
  const [storages, setStorages] = useState<StorageRef[] | null>(null);
  const [entries, setEntries] = useState<StorageEntry[] | null>(null);
  useSyncExternalStore(filesPlaces.subscribe, filesPlaces.get);
  const { storage, dir, status, busy } = placeOf(systemId);

  // What the async work reads at the time it settles, not when it began.
  const live = useRef({ storages, storage, dir, busy, listing: false, listGen: 0, systemGen: 0 });
  live.current.storages = storages;
  live.current.storage = storage;
  live.current.dir = dir;
  live.current.busy = busy;
  // A change made now is seen by the work that runs before the next render.
  const patch = useCallback(
    (p: Partial<FilesPlace>): void => {
      Object.assign(live.current, p);
      setPlace(systemId, p);
    },
    [systemId],
  );

  const focus = useSyncExternalStore(filesFocus.subscribe, filesFocus.get);
  // Not while the instance menu is up: this Menu then claims the keypad in the commit that removes the other one.
  const focused =
    focus !== null && (focus === systemId || host.systems.currentId(focus) === systemId) && !host.menuOpen;

  // The Menu claims the keypad a frame after the cell is focused, not in the commit that focuses it: `Files...` is
  // an Enter that LVGL is still processing (its release is what clicks the row), and a keypad group swapped inside
  // that leaves the indev on the sink group with nothing in it. Only the claim is late: the release is at once
  // (`armed && focused`), so a menu that opens over a focused cell is not handed back to the sink a frame later.
  const [armed, setArmed] = useState(false);
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  useNativeEvent("frame", () => {
    if (focusedRef.current !== armed) setArmed(focusedRef.current);
  });

  const list = useCallback(
    async (silent: boolean): Promise<void> => {
      const l = live.current;
      const s = l.storage === null ? undefined : l.storages?.[l.storage];
      if (!s) return;
      const gen = ++l.listGen;
      const at = l.dir;
      l.listing = true;
      if (!silent) setEntries(null);
      try {
        const got = await hostRef.current.systems.capability(s.nodeId, "storage.list", { name: at });
        if (gen !== live.current.listGen) return;
        setEntries(got);
      } catch (e) {
        if (gen !== live.current.listGen) return;
        setEntries([]);
        setPlace(systemId, { status: messageOf(e) });
      } finally {
        if (gen === live.current.listGen) live.current.listing = false;
      }
    },
    [systemId],
  );

  // The storages: asked on mount, the place kept (a remount resumes it).
  useEffect(() => {
    const gen = ++live.current.systemGen;
    setStorages(null);
    setEntries(null);
    hostRef.current.systems.storages(systemId).then(
      (got) => {
        if (gen !== live.current.systemGen) return;
        setStorages(got);
        const kept = placeOf(systemId).storage;
        if (kept !== null && kept >= got.length) patch({ storage: null, dir: "" });
        if (got.length === 1 && placeOf(systemId).storage === null) patch({ storage: 0 });
      },
      (e: unknown) => {
        if (gen !== live.current.systemGen) return;
        setStorages([]);
        setPlace(systemId, { status: messageOf(e) });
      },
    );
    return () => {
      ++live.current.systemGen;
    };
  }, [systemId, patch]);

  // The folder: listed on a change of storage or folder (the storages arrive before a storage is chosen).
  useEffect(() => {
    if (storage !== null && storages) void list(false);
  }, [storage, dir, storages, list]);

  useFrameDivider(POLL_FRAMES, () => {
    const l = live.current;
    const s = l.storage === null ? undefined : l.storages?.[l.storage];
    if (!s?.hostPath || l.busy || l.listing) return;
    void list(true);
  });

  const handlers = useMemo<FilesHandlers>(() => {
    const chosen = (): StorageRef | undefined => {
      const l = live.current;
      return l.storage === null ? undefined : l.storages?.[l.storage];
    };
    // One job: busy while it runs, its failure in the status, then a re-list.
    const run = async (work: (s: StorageRef) => Promise<void>): Promise<void> => {
      const s = chosen();
      if (!s || live.current.busy) return;
      patch({ busy: true, status: "" });
      try {
        await work(s);
        setPlace(systemId, { status: "" });
      } catch (e) {
        setPlace(systemId, { status: messageOf(e) });
      } finally {
        patch({ busy: false });
      }
      void list(true);
    };
    const progress = (verb: string) => (p: { progress: number; total: number }) => {
      if (p.total > 0) setPlace(systemId, { status: `${verb} ${Math.floor((p.progress * 100) / p.total)}%` });
    };
    return {
      chooseStorage: (i) => {
        patch({ storage: i, dir: "", status: "" });
      },
      backToStorages: () => {
        setEntries(null);
        patch({ storage: null, dir: "", status: "" });
      },
      navigate: (d) => {
        patch({ dir: d, status: "" });
      },
      addFile: () => {
        void run(async (s) => {
          const h = hostRef.current;
          const picked = await h.dialogs.browse({ title: "Add File", patterns: [] });
          if (!picked) return;
          const bytes = h.files.readFile(picked);
          if (!bytes) throw new Error(`Cannot read ${picked}`);
          const name = RELATIVE.join(live.current.dir, baseName(picked));
          await h.systems.capability(s.nodeId, "storage.write", { name, bytes }, progress("Writing"));
        });
      },
      mkdir: (name) => {
        void run(async (s) => {
          await hostRef.current.systems.capability(s.nodeId, "storage.mkdir", {
            name: RELATIVE.join(live.current.dir, name),
          });
        });
        return null;
      },
      refresh: () => void list(false),
      openInFileManager: () => {
        const hostPath = chosen()?.hostPath;
        if (hostPath) openPath(hostPath);
      },
      copyOut: (path, entry) => {
        void run(async (s) => {
          const h = hostRef.current;
          const dest = await h.dialogs.browse({
            title: "Copy to Computer",
            patterns: [],
            saving: true,
            defaultName: entry.name,
          });
          if (!dest) return;
          const bytes = await h.systems.capability(s.nodeId, "storage.read", { name: path }, progress("Copying"));
          if (!h.files.writeFile(dest, bytes)) throw new Error(`Cannot write ${dest}`);
        });
      },
      remove: (path) => {
        const inside = path === live.current.dir;
        void run(async (s) => {
          await hostRef.current.systems.capability(s.nodeId, "storage.delete", { name: path });
          // Out of the deleted folder before the re-list, which would otherwise list it.
          if (inside) patch({ dir: RELATIVE.parent(path) });
        });
      },
      close: () => closeFiles(systemId, (id) => hostRef.current.systems.currentId(id)),
    };
  }, [systemId, list, patch]);

  const model: FilesModel = { storages, storage, dir, entries, status, busy };
  const tree = buildFilesTree(model, handlers);
  return (
    <Box onClick={() => filesFocus.set(systemId)} style={{ width, height }}>
      <Menu
        width={width}
        height={height}
        zoom={Math.max(1, Math.round(width / 160))}
        tree={tree}
        onClose={() => filesFocus.set(null)}
        inputActive={armed && focused}
      />
    </Box>
  );
}
