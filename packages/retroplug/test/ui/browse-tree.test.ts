// buildBrowseTree: the listing the in-app file picker and the Files view share (docs/n8-sd-card-dma-design.md section
// 4.4): folders first, then files, each by name ignoring case; ".." up from below the root; a folder navigates; each
// caller decides a file's row and what heads the list.
import { test, expect } from "@retroplug/testing";
import { ABSOLUTE, RELATIVE, buildBrowseTree, type BrowseEntry } from "../../ui/screens/menu/browseTree";

const entries: BrowseEntry[] = [
  { name: "b.raw", isDir: false, size: 2 },
  { name: "Zed", isDir: true },
  { name: "A.raw", isDir: false, size: 1 },
  { name: "alpha", isDir: true },
];

test("folders first, then files, each by name ignoring case; '..' below the root", () => {
  let went = "";
  const tree = buildBrowseTree({
    idPrefix: "t",
    title: "T",
    dir: "clips",
    paths: RELATIVE,
    entries,
    onNavigate: (d) => (went = d),
    fileRow: (e, path) => ({ id: `t-f-${e.name}`, label: e.name, kind: "action", onSelect: () => (went = path) }),
    empty: "(empty)",
  });
  expect(tree.items.map((i) => i.id)).toEqual(["t-up", "t-d-alpha", "t-d-Zed", "t-f-A.raw", "t-f-b.raw"]);
  tree.items[0].onSelect!();
  expect(went).toBe("");
  tree.items[1].onSelect!();
  expect(went).toBe("clips/alpha");
  tree.items[3].onSelect!();
  expect(went).toBe("clips/A.raw");
});

test("the root has no '..', a filtered-out file has no row, and an empty list says so", () => {
  const tree = buildBrowseTree({
    idPrefix: "t", title: "T", dir: "", paths: RELATIVE, entries,
    onNavigate: () => {}, fileRow: () => null, empty: "(empty)",
  });
  expect(tree.items.map((i) => i.id)).toEqual(["t-d-alpha", "t-d-Zed"]);
  const none = buildBrowseTree({
    idPrefix: "t", title: "T", dir: "", paths: RELATIVE, entries: [],
    onNavigate: () => {}, fileRow: () => null, empty: "(empty)",
  });
  expect(none.items.map((i) => i.label)).toEqual(["(empty)"]);
});

test("the absolute paths the file picker uses join and climb as before", () => {
  expect(ABSOLUTE.join("/", "a")).toBe("/a");
  expect(ABSOLUTE.join("/roms/", "sub/")).toBe("/roms/sub");
  expect(ABSOLUTE.parent("/roms/sub")).toBe("/roms");
  expect(ABSOLUTE.parent("/roms")).toBe("/");
  expect(ABSOLUTE.isRoot("/")).toBe(true);
  expect(RELATIVE.join("", "a")).toBe("a");
  expect(RELATIVE.join("a", "b")).toBe("a/b");
  expect(RELATIVE.parent("a/b")).toBe("a");
  expect(RELATIVE.parent("a")).toBe("");
  expect(RELATIVE.isRoot("")).toBe(true);
});
