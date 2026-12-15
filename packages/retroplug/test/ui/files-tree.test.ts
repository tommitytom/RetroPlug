// The Files view's tree (docs/n8-sd-card-dma-design.md section 4.4): built from what the view knows (the storages, the
// one chosen, the folder, its listing, a job's status), every action a handler the view supplies. Pure, so every row
// is checked here; test-ui/files.test.ts drives the real thing.
import { test, expect } from "@retroplug/testing";
import { buildFilesTree, type FilesModel, type FilesHandlers } from "../../ui/views/files/filesTree";

const card = { nodeId: "sys-1", label: "SD Card", free: 2048, hostPath: "/cards/a" };
const real = { nodeId: "cart-1", label: "N8 SD Card", free: null, hostPath: null };

function handlers(log: string[]): FilesHandlers {
  return {
    chooseStorage: (i) => log.push(`storage ${i}`),
    backToStorages: () => log.push("storages"),
    navigate: (d) => log.push(`cd ${d}`),
    addFile: () => log.push("add"),
    mkdir: (name) => (log.push(`mkdir ${name}`), null),
    refresh: () => log.push("refresh"),
    openInFileManager: () => log.push("open"),
    copyOut: (path) => log.push(`copy ${path}`),
    remove: (path) => log.push(`rm ${path}`),
    close: () => log.push("close"),
  };
}
const ids = (m: FilesModel, log: string[] = []) => buildFilesTree(m, handlers(log)).items.map((i) => i.id);

test("while the storages load, and when there are none", () => {
  expect(ids({ storages: null, storage: null, dir: "", entries: null, status: "", busy: false })).toEqual([
    "files-loading",
    "files-close",
  ]);
  expect(ids({ storages: [], storage: null, dir: "", entries: null, status: "", busy: false })).toEqual([
    "files-none",
    "files-close",
  ]);
});

test("two storages start at a row per storage", () => {
  const log: string[] = [];
  const tree = buildFilesTree({ storages: [card, real], storage: null, dir: "", entries: null, status: "",
    busy: false }, handlers(log));
  expect(tree.items.map((i) => i.label)).toEqual(["SD Card", "N8 SD Card", "Close Files"]);
  tree.items[1].onSelect!();
  expect(log).toEqual(["storage 1"]);
});

test("a host folder's root: the actions, the free space, then the listing", () => {
  const log: string[] = [];
  const tree = buildFilesTree({
    storages: [card], storage: 0, dir: "", status: "", busy: false,
    entries: [{ name: "clip.raw", size: 1536, isDir: false }, { name: "nesvj", size: 0, isDir: true }],
  }, handlers(log));
  expect(tree.title).toBe("Files: SD Card: /");
  expect(tree.items.map((i) => i.id)).toEqual([
    "files-add", "files-mkdir", "files-refresh", "files-open", "files-free", "files-close", "files-sep",
    "files-d-nesvj", "files-f-clip.raw",
  ]);
  const byId = (id: string) => tree.items.find((i) => i.id === id)!;
  expect(byId("files-free").label).toBe("Free: 2.0 KB");
  expect(byId("files-f-clip.raw").label).toBe("clip.raw  1.5 KB");
  const file = byId("files-f-clip.raw");
  expect(file.kind).toBe("submenu");
  expect(file.children!.map((c) => c.id)).toEqual(["files-copy-clip.raw", "files-del-clip.raw"]);
  expect(file.children!.map((c) => c.label)).toEqual(["Copy to Computer...", "Delete File"]);
  file.children![0].onSelect!();
  expect(file.children![1].prompt!.confirm).toBe(true);
  expect(file.children![1].prompt!.onConfirm("")).toBe(null);
  byId("files-d-nesvj").onSelect!();
  expect(log).toEqual(["copy clip.raw", "rm clip.raw", "cd nesvj"]);
});

test("a device's card has no Open in File Manager and no free space; a folder below the root can be deleted", () => {
  const log: string[] = [];
  const tree = buildFilesTree({ storages: [real], storage: 0, dir: "nesvj", entries: [], status: "Copying 42%",
    busy: true }, handlers(log));
  const got = tree.items.map((i) => i.id);
  expect(got.includes("files-open")).toBe(false);
  expect(got.includes("files-free")).toBe(false);
  expect(got.includes("files-rmdir")).toBe(true);
  expect(got.includes("files-up")).toBe(true);
  expect(tree.items.find((i) => i.id === "files-status")!.label).toBe("Copying 42%");
  // A job in flight greys every action, so a second one cannot start on the same storage.
  expect(tree.items.find((i) => i.id === "files-add")!.disabled).toBe(true);
  expect(tree.title).toBe("Files: N8 SD Card: /nesvj");
});

test("New Folder refuses an empty name or one with a slash, and makes a plain one", () => {
  const log: string[] = [];
  const tree = buildFilesTree({ storages: [card], storage: 0, dir: "", entries: [], status: "", busy: false },
    handlers(log));
  const mk = tree.items.find((i) => i.id === "files-mkdir")!;
  expect(mk.prompt!.onConfirm("")).toBe("Enter a folder name.");
  expect(mk.prompt!.onConfirm("a/b")).toBe("A folder name has no '/'.");
  expect(mk.prompt!.onConfirm(".")).toBe("A folder name is not '.' or '..'.");
  expect(mk.prompt!.onConfirm(" .. ")).toBe("A folder name is not '.' or '..'.");
  expect(mk.prompt!.onConfirm("a\\b")).toBe("A folder name has no '\\' or ':'.");
  expect(mk.prompt!.onConfirm("c:x")).toBe("A folder name has no '\\' or ':'.");
  expect(log).toEqual([]);
  expect(mk.prompt!.onConfirm(" clips ")).toBe(null);
  expect(log).toEqual(["mkdir clips"]);
});
