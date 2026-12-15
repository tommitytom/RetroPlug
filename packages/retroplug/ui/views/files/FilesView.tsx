// The Files view's body (docs/n8-sd-card-dma-design.md section 4.4): the storages a system presents (an emulated card's
// host folder, a device's real card), browsed and managed through the storage capability. It holds the model
// (filesTree.ts's FilesModel), runs each action as one job and re-lists; the tree is the pure part. Its Menu takes the
// keyboard only while this cell is the focused one (filesState.ts's filesFocus).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { Box, useFrameDivider, type ViewComponentProps } from "@retroplug/ui-react";
import type { StorageEntry, StorageRef } from "../../../src/capability";
import { Menu } from "../../screens/menu/Menu";
import { RELATIVE } from "../../screens/menu/browseTree";
import { openPath } from "../../host/openPath";
import { closeFiles, filesFocus } from "./filesState";
import { buildFilesTree, type FilesHandlers, type FilesModel } from "./filesTree";

/** Re-list a host folder about once a second (a device's card is never polled: a listing is a USB transfer). */
const POLL_FRAMES = 60;

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function FilesView({ host, systemId, width, height }: ViewComponentProps): ReactNode {
  const [storages, setStorages] = useState<StorageRef[] | null>(null);
  const [storage, setStorage] = useState<number | null>(null);
  const [dir, setDir] = useState("");
  const [entries, setEntries] = useState<StorageEntry[] | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  // What the async work reads at the time it settles, not when it began.
  const live = useRef({ storages, storage, dir, busy, listing: false, listGen: 0, systemGen: 0 });
  live.current.storages = storages;
  live.current.storage = storage;
  live.current.dir = dir;
  live.current.busy = busy;

  const focus = useSyncExternalStore(filesFocus.subscribe, filesFocus.get);
  const focused = focus !== null && (focus === systemId || host.systems.currentId(focus) === systemId);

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
        const got = await host.systems.capability(s.nodeId, "storage.list", { name: at });
        if (gen !== live.current.listGen) return;
        setEntries(got);
      } catch (e) {
        if (gen !== live.current.listGen) return;
        setEntries([]);
        setStatus(messageOf(e));
      } finally {
        if (gen === live.current.listGen) live.current.listing = false;
      }
    },
    [host],
  );

  // The storages: asked on mount and whenever the system changes, with the model reset first.
  useEffect(() => {
    const gen = ++live.current.systemGen;
    setStorages(null);
    setStorage(null);
    setDir("");
    setEntries(null);
    setStatus("");
    setBusy(false);
    host.systems.storages(systemId).then(
      (got) => {
        if (gen !== live.current.systemGen) return;
        setStorages(got);
        if (got.length === 1) setStorage(0);
      },
      (e: unknown) => {
        if (gen !== live.current.systemGen) return;
        setStorages([]);
        setStatus(messageOf(e));
      },
    );
    return () => {
      ++live.current.systemGen;
    };
  }, [host, systemId]);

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
      live.current.busy = true;
      setBusy(true);
      setStatus("");
      try {
        await work(s);
        setStatus("");
      } catch (e) {
        setStatus(messageOf(e));
      } finally {
        live.current.busy = false;
        setBusy(false);
      }
      void list(true);
    };
    const progress = (verb: string) => (p: { progress: number; total: number }) => {
      if (p.total > 0) setStatus(`${verb} ${Math.floor((p.progress * 100) / p.total)}%`);
    };
    return {
      chooseStorage: (i) => {
        setStorage(i);
        setDir("");
        setStatus("");
      },
      backToStorages: () => {
        setStorage(null);
        setDir("");
        setEntries(null);
        setStatus("");
      },
      navigate: (d) => {
        setDir(d);
        setStatus("");
      },
      addFile: () => {
        void run(async (s) => {
          const picked = await host.dialogs.browse({ title: "Add File", patterns: [] });
          if (!picked) return;
          const bytes = host.files.readFile(picked);
          if (!bytes) throw new Error(`Cannot read ${picked}`);
          const name = RELATIVE.join(live.current.dir, baseName(picked));
          await host.systems.capability(s.nodeId, "storage.write", { name, bytes }, progress("Writing"));
        });
      },
      mkdir: (name) => {
        void run(async (s) => {
          await host.systems.capability(s.nodeId, "storage.mkdir", { name: RELATIVE.join(live.current.dir, name) });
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
          const dest = await host.dialogs.browse({
            title: "Copy to Computer",
            patterns: [],
            saving: true,
            defaultName: entry.name,
          });
          if (!dest) return;
          const bytes = await host.systems.capability(s.nodeId, "storage.read", { name: path }, progress("Copying"));
          if (!host.files.writeFile(dest, bytes)) throw new Error(`Cannot write ${dest}`);
        });
      },
      remove: (path) => {
        const inside = path === live.current.dir;
        void run(async (s) => {
          await host.systems.capability(s.nodeId, "storage.delete", { name: path });
          if (inside) setDir(RELATIVE.parent(path));
        });
      },
      close: () => closeFiles(systemId, (id) => host.systems.currentId(id)),
    };
  }, [host, systemId, list]);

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
        inputActive={focused}
      />
    </Box>
  );
}
