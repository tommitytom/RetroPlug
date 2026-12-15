// The listing of one folder as a MenuTree: what the in-app file picker (fileBrowserMenu.ts) and the Files side view
// (views/files) share. Folders first, then files, each by name ignoring case; ".." goes up from below the root; a
// folder's row navigates; each caller says what a file's row is (a pick, a submenu of actions, or none, for a file
// its patterns leave out) and what heads the list (the picker's "[Choose this folder]", Files' actions).
import { button, infoRow, type MenuItem, type MenuTree } from "@retroplug/ui/menu";

export interface BrowseEntry {
  name: string;
  isDir: boolean;
  size?: number;
}

/** How a caller's paths join and climb: absolute host paths ("/" the root) or a storage's relative ones ("" the
 *  root). */
export interface PathKit {
  join(dir: string, name: string): string;
  parent(dir: string): string;
  isRoot(dir: string): boolean;
}

export const ABSOLUTE: PathKit = {
  join: (dir, name) => {
    const clean = name.endsWith("/") ? name.slice(0, -1) : name;
    return dir === "/" ? "/" + clean : dir.replace(/\/+$/, "") + "/" + clean;
  },
  parent: (dir) => {
    const norm = dir.replace(/\/+$/, "");
    const i = norm.lastIndexOf("/");
    return i <= 0 ? "/" : norm.slice(0, i);
  },
  isRoot: (dir) => dir === "/",
};

export const RELATIVE: PathKit = {
  join: (dir, name) => (dir ? `${dir}/${name}` : name),
  parent: (dir) => {
    const i = dir.lastIndexOf("/");
    return i < 0 ? "" : dir.slice(0, i);
  },
  isRoot: (dir) => dir === "",
};

export interface BrowseTreeSpec {
  /** The ids' prefix: "fb" for the picker (its ids are pinned by its tests), "files" for the Files view. */
  idPrefix: string;
  title: string;
  dir: string;
  paths: PathKit;
  entries: readonly BrowseEntry[];
  /** Rows above the listing. */
  head?: MenuItem[];
  onNavigate(dir: string): void;
  /** A file's row, or null to leave the file out. */
  fileRow(entry: BrowseEntry, path: string): MenuItem | null;
  /** The row when nothing is listed; null for none. */
  empty: string | null;
}

/** Folders first, then files, each by name ignoring case (ties by the exact name, so the order is total). */
export function sortEntries(entries: readonly BrowseEntry[]): BrowseEntry[] {
  const key = (e: BrowseEntry) => e.name.toLowerCase();
  const order = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
  return [...entries].sort((a, b) =>
    a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : order(key(a), key(b)) || order(a.name, b.name),
  );
}

export function buildBrowseTree(spec: BrowseTreeSpec): MenuTree {
  const p = spec.idPrefix;
  const items: MenuItem[] = [...(spec.head ?? [])];
  if (!spec.paths.isRoot(spec.dir)) {
    items.push(button(`${p}-up`, "..", () => spec.onNavigate(spec.paths.parent(spec.dir))));
  }
  let listed = 0;
  for (const e of sortEntries(spec.entries)) {
    const path = spec.paths.join(spec.dir, e.name);
    if (e.isDir) {
      items.push(button(`${p}-d-${e.name}`, `${e.name}/`, () => spec.onNavigate(path)));
      ++listed;
      continue;
    }
    const row = spec.fileRow(e, path);
    if (row) {
      items.push(row);
      ++listed;
    }
  }
  if (listed === 0 && spec.empty !== null) items.push(infoRow(`${p}-empty`, spec.empty));
  return { title: spec.title, items };
}
