// The Files view's tree: what it shows of a system's storages as a MenuTree, built on the shared browse builder
// (screens/menu/browseTree.ts). Pure: the view (FilesView.tsx) holds the model and supplies the handlers.
import type { StorageEntry, StorageRef } from "../../../src/capability";
import { button, infoRow, separator, submenu, type MenuItem, type MenuTree } from "@retroplug/ui/menu";
import { buildBrowseTree, RELATIVE } from "../../screens/menu/browseTree";

export interface FilesModel {
  storages: StorageRef[] | null; // null while storages() runs
  storage: number | null; // the one chosen; null shows the choice (two or more)
  dir: string; // card-relative, "" the root
  entries: StorageEntry[] | null; // null while the folder lists
  status: string; // a job's progress, or the last refusal or failure
  busy: boolean; // a job in flight on the chosen storage
}

export interface FilesHandlers {
  chooseStorage(index: number): void;
  backToStorages(): void;
  navigate(dir: string): void;
  addFile(): void;
  /** Make `name` in the current folder; an error text keeps the prompt open. */
  mkdir(name: string): string | null;
  refresh(): void;
  openInFileManager(): void;
  copyOut(path: string, entry: StorageEntry): void;
  remove(path: string): void;
  close(): void;
}

/** A byte count as the rows show it: "512 B", "1.5 KB", "3.2 MB", "1.1 GB". */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    ++u;
  }
  return `${v.toFixed(1)} ${units[u]}`;
}

function confirmRow(id: string, label: string, title: string, run: () => void): MenuItem {
  return {
    id,
    label,
    kind: "prompt",
    keepOpen: true,
    prompt: { title, hint: "Enter to delete  |  Esc to cancel", confirm: true, onConfirm: () => (run(), null) },
  };
}

export function buildFilesTree(m: FilesModel, h: FilesHandlers): MenuTree {
  const close = button("files-close", "Close Files", () => h.close());
  if (m.storages === null) {
    return { title: "Files", items: [infoRow("files-loading", "Looking for storage..."), close] };
  }
  if (m.storages.length === 0) {
    return { title: "Files", items: [infoRow("files-none", "No storage on this system"), close] };
  }
  if (m.storage === null) {
    const rows = m.storages.map((s, i) => button(`files-storage-${i}`, s.label, () => h.chooseStorage(i)));
    return { title: "Files", items: [...rows, close] };
  }
  const s = m.storages[m.storage];
  const disabled = m.busy;
  const head: MenuItem[] = [
    { ...button("files-add", "Add File...", () => h.addFile()), disabled },
    {
      id: "files-mkdir",
      label: "New Folder...",
      kind: "prompt",
      keepOpen: true,
      disabled,
      prompt: {
        title: "New folder name:",
        onConfirm: (v: string) => {
          const name = v.trim();
          if (!name) return "Enter a folder name.";
          if (name.includes("/")) return "A folder name has no '/'.";
          if (name === "." || name === "..") return "A folder name is not '.' or '..'.";
          if (name.includes("\\") || name.includes(":")) return "A folder name has no '\\' or ':'.";
          return h.mkdir(name);
        },
      },
    },
    { ...button("files-refresh", "Refresh", () => h.refresh()), disabled },
  ];
  if (s.hostPath) head.push(button("files-open", "Open in File Manager", () => h.openInFileManager()));
  if (s.free !== null) head.push(infoRow("files-free", `Free: ${formatBytes(s.free)}`));
  if (m.status) head.push(infoRow("files-status", m.status));
  if (!RELATIVE.isRoot(m.dir)) {
    head.push({ ...confirmRow("files-rmdir", "Delete This Folder", `Delete the folder ${m.dir}?`, () =>
      h.remove(m.dir)), disabled });
  }
  if (m.storages.length > 1) head.push(button("files-storages", "Other Storage...", () => h.backToStorages()));
  head.push(close, separator("files-sep"));
  if (m.entries === null) head.push(infoRow("files-listing", "Listing..."));
  const tree = buildBrowseTree({
    idPrefix: "files",
    title: `Files: ${s.label}: /${m.dir}`,
    dir: m.dir,
    paths: RELATIVE,
    entries: m.entries ?? [],
    head,
    onNavigate: (d) => h.navigate(d),
    fileRow: (e, path) =>
      submenu(`files-f-${e.name}`, `${e.name}  ${formatBytes(e.size ?? 0)}`, [
        {
          ...button(`files-copy-${e.name}`, "Copy to Computer...", () => h.copyOut(path, e as StorageEntry)),
          disabled,
        },
        { ...confirmRow(`files-del-${e.name}`, "Delete File", `Delete ${e.name}?`, () => h.remove(path)), disabled },
      ]),
    empty: m.entries === null ? null : "(empty)",
  });
  return tree;
}
