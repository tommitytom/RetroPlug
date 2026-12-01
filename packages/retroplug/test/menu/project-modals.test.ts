// Where the cursor OPENS in each project overlay. Menu puts it on the first enabled row, so that row is
// what a stray Enter - or the second half of the double-tap that raised the prompt - runs. It must never
// be the one that throws work away: making the song-discard prompt's message line read-only once moved
// the opening cursor onto "Discard & load", one keypress from losing the working song.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { RecentStore } from "../../src/recentStore";
import { ProjectStore } from "../../src/projectStore";
import type { AppStores } from "../../src/appStores";
import {
  buildProjectModal,
  NoticeQueue,
  offerNotice,
  type PendingModal,
  type ProjectModalHandlers,
} from "../../ui/app/projectModals";
import type { MenuItem, MenuTree } from "@retroplug/ui/menu";
import { gbRomBattery } from "../systems/fixtures";

function setup() {
  const be = new MockBackend("/cfg");
  const project = new ProjectStore(be, new RecentStore(be));
  const stores = { backend: be, project } as unknown as AppStores;
  const calls: string[] = [];
  const h: ProjectModalHandlers = {
    handleOutcome: () => calls.push("outcome"),
    onClose: () => calls.push("close"),
    proceedSong: () => calls.push("proceedSong"),
    saveSongThen: () => calls.push("saveSongThen"),
    saveThen: () => calls.push("saveThen"),
    installFromFile: () => calls.push("installFromFile"),
  };
  return { be, project, stores, calls, h };
}

/** The row Menu's focusTarget opens on: the first that is neither a separator nor disabled. */
const openingRow = (tree: MenuTree): MenuItem => tree.items.find((i) => i.kind !== "separator" && !i.disabled)!;

test("song discard opens on Keep current song; Enter there keeps the song", () => {
  const { stores, calls, h } = setup();
  const tree = buildProjectModal({ kind: "songDiscard", song: "NEW", working: "OLD" }, stores, h);
  const first = openingRow(tree);
  expect(first.id).toBe("song-discard-cancel");
  first.onSelect!();
  expect(calls).toEqual(["close"]);
  // The destructive choice is still offered, just not under the cursor.
  expect(tree.items.some((i) => i.id === "song-discard-go" && !i.disabled)).toBeTruthy();
});

test("the unsaved-changes confirm opens on Save, after the read-only list of what is unsaved", () => {
  const { be, project, stores, h } = setup();
  be.seed("/roms/a.gb", gbRomBattery());
  project.systems.addSystem("/roms/a.gb"); // dirty: an unsaved project + a new battery
  const tree = buildProjectModal({ kind: "confirm", proceed: () => {} }, stores, h);
  expect(tree.items[0].disabled).toBe(true); // the "Project: ..." readout leads
  expect(openingRow(tree).id).toBe("discard-save");
});

test("a notice opens on OK, not on its body", () => {
  const { stores, calls, h } = setup();
  const tree = buildProjectModal({ kind: "notice", title: "Load Failed", body: "The project file couldn't be read." }, stores, h);
  const first = openingRow(tree);
  expect(first.id).toBe("notice-ok");
  first.onSelect!();
  expect(calls).toEqual(["close"]);
});

test("relink opens on the first Locate, with Cancel last", () => {
  const { stores, h } = setup();
  const tree = buildProjectModal({ kind: "relink", missing: [{ systemIndex: 0, itemKind: "rom", path: "/gone/a.gb" }] }, stores, h);
  expect(openingRow(tree).id).toBe("relink-0");
  expect(tree.items[tree.items.length - 1].id).toBe("relink-cancel");
});

test("an unsaved-song replace opens on Save song first, after the read-only line saying why", () => {
  const { stores, calls, h } = setup();
  const tree = buildProjectModal({ kind: "songReplace", id: 1, proceed: () => calls.push("proceed") }, stores, h);
  expect(tree.items[0].disabled).toBe(true);
  const first = openingRow(tree);
  expect(first.id).toBe("song-replace-save");
  first.onSelect!();
  expect(calls).toEqual(["saveSongThen"]);
});

test("the missing-packs notice lists the packs, says they are kept, and opens on OK", () => {
  const { stores, calls, h } = setup();
  const tree = buildProjectModal(
    { kind: "missingPacks", packs: [{ id: "mpx", name: "MPX", status: "missing", systems: 1, roles: 0 }] },
    stores,
    h,
  );
  expect(tree.title).toBe("Missing Packs");
  expect(tree.items.map((i) => i.label)).toEqual(
    ["MPX: 1 system", "Kept and saved unchanged", "OK", "Install from File..."],
  );
  const first = openingRow(tree);
  expect(first.id).toBe("missing-packs-ok");
  first.onSelect!();
  expect(calls).toEqual(["close"]);
  tree.items.find((i) => i.id === "missing-packs-install")!.onSelect!();
  expect(calls).toEqual(["close", "installFromFile"]);
});

test("a notice waits behind a song-discard prompt and is raised when it clears, once", () => {
  const packs = [{ id: "mpx", name: "MPX", status: "missing" as const, systems: 1, roles: 0 }];
  const q = new NoticeQueue();
  q.queue(packs);
  q.covered(); // nothing showing yet: the notice stays waiting
  expect(q.take()).toBe(packs); // shown
  q.covered(); // a prompt raised over it sends it back to wait
  expect(q.take()).toBe(packs); // the prompt cleared
  q.dismissed();
  expect(q.take()).toBe(null); // not raised twice
  q.queue(packs);
  q.queue(null); // a later load with nothing missing drops it
  expect(q.take()).toBe(null);
});

test("a notice holds behind a modal with cleanup and shows over a notice, a missing-packs notice or nothing", () => {
  const n = { title: "T", body: "B" };
  const shown = { kind: "notice", title: "T", body: "B" };
  const relink: PendingModal = { kind: "relink", missing: [] };
  expect(offerNotice(relink, n)).toEqual({ pending: relink, held: true });
  expect(offerNotice({ kind: "songDiscard", song: "s", working: "w" }, n).held).toBe(true);
  expect(offerNotice({ kind: "confirm", proceed: () => {} }, n).held).toBe(true);
  expect(offerNotice(null, n)).toEqual({ pending: shown, held: false });
  expect(offerNotice({ kind: "notice", title: "x", body: "y" }, n)).toEqual({ pending: shown, held: false });
  expect(offerNotice({ kind: "missingPacks", packs: [] }, n)).toEqual({ pending: shown, held: false });
});
