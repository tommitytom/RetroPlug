// The in-app file browser rendered AS a MenuTree, so it reuses the whole Menu component (keyboard + gamepad
// nav, scrolling, the insertChildBefore workaround): a browser is just a list that rebuilds as you navigate.
// Directories become "navigate" rows (rebuild the tree for the new dir), files become "pick" rows, and a save
// dialog adds a filename prompt at the top. The current directory is React state in App; navigate() advances
// it. Backed by the cross-host listDir RPC (dirs carry a trailing '/'). The listing itself is buildBrowseTree's,
// shared with the Files view.

import type { FileBrowserOpts } from "../../../src/backend";
import { matchesPatterns } from "../../../src/fileBrowser";
import { button, separator, type MenuItem, type MenuTree } from "@retroplug/ui/menu";
import { ABSOLUTE, buildBrowseTree } from "./browseTree";

export interface FileBrowserActions {
  navigate: (dir: string) => void; // enter a directory (App re-renders with the new dir)
  pick: (path: string | null) => void; // settle the browse: an absolute path, or null to cancel
}

export function buildFileBrowserMenu(
  listDir: (dir: string) => string[],
  opts: FileBrowserOpts,
  dir: string,
  h: FileBrowserActions,
): MenuTree {
  const head: MenuItem[] = [];

  // Folder-pick mode: a row that selects the CURRENT directory. Navigate into subdirs, then choose here.
  if (opts.directory) {
    head.push(button("fb-choose-dir", "[Choose this folder]", () => h.pick(dir)));
    head.push(separator("fb-sep-dir"));
  }

  // Save mode: a filename prompt (pre-filled with the suggested default) at the top. Confirming picks the path.
  if (opts.saving) {
    head.push({
      id: "fb-saveas",
      label: `Save as: ${opts.defaultName ?? ""}`,
      kind: "prompt",
      keepOpen: true,
      prompt: {
        title: `Save in ${dir} as:`,
        initial: opts.defaultName ?? "",
        onConfirm: (v: string) => {
          const name = v.trim();
          if (!name) return "Enter a filename.";
          h.pick(ABSOLUTE.join(dir, name));
          return null;
        },
      },
    });
    head.push(separator("fb-sep-save"));
  }

  return buildBrowseTree({
    idPrefix: "fb",
    title: `${opts.title}: ${dir}`,
    dir,
    paths: ABSOLUTE,
    entries: listDir(dir).map((e) => ({ name: e.endsWith("/") ? e.slice(0, -1) : e, isDir: e.endsWith("/") })),
    head,
    onNavigate: h.navigate,
    // A folder picker (opts.directory, e.g. the render Output Dir) navigates subdirectories only: no files.
    fileRow: (e, path) =>
      opts.directory || !matchesPatterns(e.name, opts.patterns)
        ? null
        : button(`fb-f-${e.name}`, e.name, () => h.pick(path)),
    empty: opts.directory ? null : opts.saving ? "(empty)" : "(no matching files)",
  });
}
