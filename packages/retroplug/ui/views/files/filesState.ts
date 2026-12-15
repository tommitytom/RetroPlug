// The Files view's session state (docs/n8-sd-card-dma-design.md section 4.4): the systems it is open beside, by the id
// each had when it was opened (the grid follows each through a rebuild), and the one whose cell has the keyboard. A
// project does not reopen it.
import { createSignal } from "@retroplug/ui/menu";

export const filesOpen = createSignal<readonly number[]>([]);
/** The system id whose Files cell takes the keyboard, or null: while set, App keeps game input and its own key
 *  actions off, and the cell's Menu takes them (Menu's inputActive). */
export const filesFocus = createSignal<number | null>(null);

export function openFiles(id: number): void {
  if (!filesOpen.get().includes(id)) filesOpen.set([...filesOpen.get(), id]);
  filesFocus.set(id);
}

/** What a Files cell keeps of its place, per system, so a remount (the in-app file browser replaces the grid while a
 *  dialog is up) resumes the folder and still shows a running job's progress and result. */
export interface FilesPlace {
  storage: number | null;
  dir: string;
  status: string;
  busy: boolean;
}

export const EMPTY_PLACE: FilesPlace = { storage: null, dir: "", status: "", busy: false };

export const filesPlaces = createSignal<ReadonlyMap<number, FilesPlace>>(new Map());

export function placeOf(id: number): FilesPlace {
  return filesPlaces.get().get(id) ?? EMPTY_PLACE;
}

export function setPlace(id: number, patch: Partial<FilesPlace>): void {
  const next = new Map(filesPlaces.get());
  next.set(id, { ...placeOf(id), ...patch });
  filesPlaces.set(next);
}

/** Close the Files cell beside system `id` (an id it may have been opened under is followed to it). */
export function closeFiles(id: number, currentId: (id: number) => number | null): void {
  const live = (open: number): number => currentId(open) ?? open;
  const places = [...filesPlaces.get()].filter(([key]) => live(key) !== id);
  if (places.length !== filesPlaces.get().size) filesPlaces.set(new Map(places));
  filesOpen.set(filesOpen.get().filter((open) => live(open) !== id));
  const focused = filesFocus.get();
  if (focused !== null && live(focused) === id) filesFocus.set(null);
}

/** Whether the focus names a live system whose cell is open: what App counts as held. A focus that names a gone
 *  system, or one whose cell closed without clearing it (a project dropped on the window), is stale. */
export function filesHeld(currentId: (id: number) => number | null): boolean {
  const focused = filesFocus.get();
  if (focused === null) return false;
  const now = currentId(focused);
  return now !== null && filesOpen.get().some((open) => currentId(open) === now);
}

/** Drop what names a gone system, and a focus that is no longer held. App runs it whenever the systems change. */
export function pruneFiles(currentId: (id: number) => number | null): void {
  const live = filesOpen.get().filter((open) => currentId(open) !== null);
  if (live.length !== filesOpen.get().length) filesOpen.set(live);
  if (filesFocus.get() !== null && !filesHeld(currentId)) filesFocus.set(null);
  const places = [...filesPlaces.get()].filter(([id]) => currentId(id) !== null);
  if (places.length !== filesPlaces.get().size) filesPlaces.set(new Map(places));
  const known = [...storagesKnown.get()].filter(([id]) => currentId(id) !== null);
  if (known.length !== storagesKnown.get().size) storagesKnown.set(new Map(known));
}

/** Which systems have a storage, as the System submenu last asked (`systems.storages`): the `Files...` row shows for
 *  one whose list is non-empty. A menu builds synchronously, so the submenu's onOpen asks and the menu rebuilds when an
 *  answer changes this (App subscribes). Keyed by the id asked for; a rebuilt system is asked again as its submenu
 *  opens. */
export const storagesKnown = createSignal<ReadonlyMap<number, number>>(new Map());

export function noteStorages(id: number, count: number): void {
  if (storagesKnown.get().get(id) === count) return;
  const next = new Map(storagesKnown.get());
  next.set(id, count);
  storagesKnown.set(next);
}

export function hasStorage(id: number): boolean {
  return (storagesKnown.get().get(id) ?? 0) > 0;
}
