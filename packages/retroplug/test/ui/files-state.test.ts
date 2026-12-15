// The Files view's session state: open and close per system across a rebuild, a stale focus pruned, the storage cache.
import { test, expect } from "@retroplug/testing";
import {
  closeFiles, EMPTY_PLACE, filesFocus, filesHeld, filesOpen, filesPlaces, hasStorage, noteStorages, openFiles, placeOf,
  pruneFiles, setPlace, storagesKnown,
} from "../../ui/views/files/filesState";

const reset = () => {
  filesOpen.set([]);
  filesFocus.set(null);
  storagesKnown.set(new Map());
};

test("open focuses; a rebuild is followed; close drops the cell and its focus", () => {
  reset();
  openFiles(3);
  expect(filesOpen.get()).toEqual([3]);
  expect(filesFocus.get()).toBe(3);
  const rebuilt = (id: number) => (id === 3 ? 7 : id); // system 3 was rebuilt as 7
  expect(filesHeld(rebuilt)).toBe(true);
  closeFiles(7, rebuilt);
  expect(filesOpen.get()).toEqual([]);
  expect(filesFocus.get()).toBe(null);
});

test("a focus whose system is gone, or whose cell closed, is pruned", () => {
  reset();
  openFiles(3);
  const gone = (_id: number) => null;
  expect(filesHeld(gone)).toBe(false);
  pruneFiles(gone);
  expect(filesOpen.get()).toEqual([]);
  expect(filesFocus.get()).toBe(null);
  filesFocus.set(4); // a focus with no open cell
  pruneFiles((id) => id);
  expect(filesFocus.get()).toBe(null);
});

test("a cell's place is kept per system, dropped on close, and pruned with the cache for a gone system", () => {
  reset();
  filesPlaces.set(new Map());
  setPlace(3, { storage: 0, dir: "nesvj", busy: true });
  expect(placeOf(3)).toEqual({ storage: 0, dir: "nesvj", status: "", busy: true });
  expect(placeOf(4)).toEqual(EMPTY_PLACE);
  noteStorages(3, 1);
  noteStorages(5, 1);
  setPlace(5, { dir: "x" });
  pruneFiles((id) => (id === 3 ? 3 : null)); // system 5 is gone
  expect(filesPlaces.get().has(5)).toBe(false);
  expect(filesPlaces.get().has(3)).toBe(true);
  expect(storagesKnown.get().has(5)).toBe(false);
  closeFiles(3, (id) => id);
  expect(filesPlaces.get().has(3)).toBe(false);
});

test("the storage cache says which systems offer Files", () => {
  reset();
  expect(hasStorage(1)).toBe(false);
  noteStorages(1, 2);
  noteStorages(2, 0);
  expect(hasStorage(1)).toBe(true);
  expect(hasStorage(2)).toBe(false);
});
