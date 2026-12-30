// The Songs menu's yes/no prompts (Replace, Delete, and the Move and Add that ask only when the cart's restart would
// lose the working song), on trackfix: what each asks, and what answering yes does to the battery.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores } from "../../src/appStores";
import { buildInstanceMenu } from "../../ui/screens/menu/menuDefs";
import type { MenuItem } from "@retroplug/ui/menu";
import { commitTrackfixUi, encodeSongFile, packSongs, trackfixRam, trackfixRom, trackfixSongCatalog } from "../_trackfix";
import { menuCtx } from "./_menuCtx";

commitTrackfixUi();

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const findItem = (items: MenuItem[], id: string) => items.find((i) => i.id === id);
const submenuChildren = (items: MenuItem[], id: string): MenuItem[] => {
  const sm = items.find((i) => i.id === id);
  return sm && sm.kind === "submenu" ? sm.children ?? [] : [];
};

const WARNING = " NEW has unsaved changes and the cart will restart - they will be lost.";

// A trackfix cart with two saved songs; `dirty` puts an unsaved working song in its RAM.
function cart(dirty: boolean) {
  const be = new MockBackend("/cfg");
  const stores = composeAppStores({ backend: be });
  be.seed("/roms/t.rpfix", trackfixRom("TRAKFIX1"));
  const id = stores.project.systems.addSystem("/roms/t.rpfix")!;
  be.setSram(id, packSongs([{ name: "ONE", note: 60 }, { name: "TWO", note: 62 }]));
  if (dirty) be.setRam(id, trackfixRam({ booted: true, edited: true, name: "NEW", note: 70 }));
  be.seed("/in/three.tfsong", encodeSongFile({ name: "TRE", note: 64 }));
  const songs = (): MenuItem[] => {
    const system = stores.project.systems.view()[0];
    const inst = buildInstanceMenu({ ...menuCtx(stores), system }).items;
    return submenuChildren(submenuChildren(inst, "inst-trackfix"), "trackfix-songs");
  };
  const row = (index: number, verb: string) =>
    findItem(submenuChildren(songs(), `trackfix-song-${index}`), `trackfix-song-${index}-${verb}`)!;
  // The names in the battery the last rebuild was handed.
  const names = () => trackfixSongCatalog.list(be.lastBoot()!.sram!.bytes).map((s) => s.name);
  return { be, songs, row, names };
}

const asked = (item: MenuItem) => ({
  kind: item.kind,
  label: item.label,
  keepOpen: item.keepOpen,
  confirm: item.prompt?.confirm,
  title: item.prompt?.title,
  hint: item.prompt?.hint,
});
const prompt = (label: string, title: string, hint: string) => ({
  kind: "prompt",
  label,
  keepOpen: true,
  confirm: true,
  title,
  hint,
});
const PICK_HINT = "Enter to pick a file  |  Esc to cancel";

for (const dirty of [false, true]) {
  const warning = dirty ? WARNING : "";
  const state = dirty ? "unsaved working song" : "clean working song";

  test(`Replace asks, then replaces the slot with the picked song (${state})`, async () => {
    const { be, row, names } = cart(dirty);
    const item = row(1, "replace");
    expect(asked(item)).toEqual(prompt("Replace...", `Replace saved song "TWO"?${warning}`, PICK_HINT));
    be.queueBrowse("/in/three.tfsong");
    expect(be.fileBrowserCalls.length).toBe(0); // nothing is browsed before the answer
    expect(item.prompt!.onConfirm("")).toBe(null);
    await flush();
    expect(names()).toEqual(["ONE", "TRE"]);
  });

  test(`Delete asks, then deletes the song (${state})`, () => {
    const { row, names } = cart(dirty);
    const item = row(0, "delete");
    expect(asked(item)).toEqual(prompt("Delete", `Delete song "ONE"?${warning}`, "Enter to delete  |  Esc to cancel"));
    expect(item.prompt!.onConfirm("")).toBe(null);
    expect(names()).toEqual(["TWO"]);
  });
}

for (const [verb, index, label] of [["up", 1, "Move Up"], ["down", 0, "Move Down"]] as const) {
  test(`${label} asks over an unsaved working song, then moves the song`, () => {
    const { row, names } = cart(true);
    const item = row(index, verb);
    expect(asked(item)).toEqual(prompt(label, `${label}?${WARNING}`, "Enter to continue  |  Esc to cancel"));
    expect(item.prompt!.onConfirm("")).toBe(null);
    expect(names()).toEqual(["TWO", "ONE"]);
  });
}

test("Add asks over an unsaved working song, then appends the picked song", async () => {
  const { be, songs, names } = cart(true);
  const item = findItem(songs(), "trackfix-song-add")!;
  expect(asked(item)).toEqual(prompt("Add...", `Add a song?${WARNING}`, PICK_HINT));
  be.queueBrowse("/in/three.tfsong");
  expect(be.fileBrowserCalls.length).toBe(0);
  expect(item.prompt!.onConfirm("")).toBe(null);
  await flush();
  expect(names()).toEqual(["ONE", "TWO", "TRE"]);
});
