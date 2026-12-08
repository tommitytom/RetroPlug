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
    installChoice: (key) => calls.push(`install:${key}`),
    pickProvider: (key, platform, id) => calls.push(`pick:${key}:${platform}:${id}`),
    lookUp: () => calls.push("lookUp"),
    installMissing: (i) => calls.push(`installMissing:${i}`),
    lookUpMissing: () => calls.push("lookUpMissing"),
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

// ---- the pack offer ----

const member = (id: string) => ({ id, name: `N ${id}`, version: "1.0.0", license: "MIT", source: `https://s/${id}` });
const offerOf = (over: Partial<Extract<PendingModal, { kind: "packOffer" }>> = {}): PendingModal => ({
  kind: "packOffer",
  title: "Install a Pack",
  lead: ["No installed pack opens a.rom."],
  providers: {},
  choices: [
    { key: "c0", label: "Two 1.0.0", answer: { members: [member("a"), member("b")] } },
    { key: "c1", label: "Pick", answer: { choice: { platform: "gb", packs: ["p1", "p2"] } } },
    { key: "c2", label: "No", answer: { refused: "nope" } },
  ],
  ...over,
});
const find = (items: MenuItem[], id: string): MenuItem => items.find((i) => i.id === id)!;

test("the offer: Cancel first, the lead, a set's six rows and Install 2 Packs", () => {
  const { stores, calls, h } = setup();
  const tree = buildProjectModal(offerOf(), stores, h);
  expect(tree.items[0].id).toBe("offer-cancel");
  expect(openingRow(tree).id).toBe("offer-cancel");
  expect(find(tree.items, "offer-lead-0").label).toBe("No installed pack opens a.rom.");
  const set = find(tree.items, "offer-c0").children!;
  expect(set.slice(0, 6).map((i) => i.label)).toEqual([
    "N a 1.0.0",
    "License: MIT",
    "Source: https://s/a",
    "N b 1.0.0",
    "License: MIT",
    "Source: https://s/b",
  ]);
  const install = find(set, "offer-c0-install");
  expect(install.label).toBe("Install 2 Packs");
  install.onSelect!();
  expect(calls).toEqual(["install:c0"]);
});

test("the offer: a single member says Install; a choice lists providers; a refusal its reason", () => {
  const { stores, calls, h } = setup();
  const one = offerOf({ choices: [{ key: "x", label: "One", answer: { members: [member("a")] } }] });
  const kids = find(buildProjectModal(one, stores, h).items, "offer-x").children!;
  expect(find(kids, "offer-x-install").label).toBe("Install");
  const tree = buildProjectModal(offerOf(), stores, h);
  const pick = find(tree.items, "offer-c1").children!;
  expect(pick[0].label).toBe("gb is provided by more than one pack:");
  pick[2].onSelect!();
  expect(calls).toEqual(["pick:c1:gb:p2"]);
  expect(find(find(tree.items, "offer-c2").children!, "offer-c2-refused").label).toBe("Cannot install: nope");
});

test("the offer: Look Up Online... only with lookUp; Install disabled and a progress row while busy", () => {
  const { stores, h } = setup();
  expect(buildProjectModal(offerOf(), stores, h).items.some((i) => i.id === "offer-lookup")).toBe(false);
  const dl = { ids: ["a", "b"], id: "a", name: "N a", version: "1.0.0", percent: 42, member: 1, of: 2 };
  const busy = buildProjectModal(
    offerOf({ lookUp: async () => ({ lead: [], choices: [] }) }),
    stores,
    { ...h, download: dl },
  );
  expect(find(busy.items, "offer-lookup").disabled).toBe(true);
  expect(find(busy.items, "offer-progress").label).toBe("Downloading N a (1 of 2) 42%");
  expect(find(find(busy.items, "offer-c0").children!, "offer-c0-install").disabled).toBe(true);
  const idle = buildProjectModal(offerOf({ lookUp: async () => ({ lead: [], choices: [] }) }), stores, h);
  expect(find(idle.items, "offer-lookup").disabled).toBeFalsy();
  expect(idle.items.some((i) => i.id === "offer-progress")).toBe(false);
});

test("a notice replaces its own pack offer, and its then runs from OK only", () => {
  const { stores, calls, h } = setup();
  const token = {};
  const r = offerNotice(offerOf({ token }), { title: "T", body: "B", then: () => calls.push("then") }, token);
  expect(r.held).toBe(false);
  expect(r.pending.kind).toBe("notice");
  expect(offerNotice(offerOf({ token }), { title: "T", body: "B" }, token).pending).toEqual({
    kind: "notice",
    title: "T",
    body: "B",
  });
  const tree = buildProjectModal(r.pending, stores, h);
  expect(calls).toEqual([]);
  find(tree.items, "notice-ok").onSelect!();
  expect(calls).toEqual(["close", "then"]);
});

test("a different offer on screen holds a notice; so does a plain notice with no token", () => {
  const n = { title: "T", body: "B" };
  const other = offerOf({ token: {} });
  expect(offerNotice(other, n, {})).toEqual({ pending: other, held: true });
  expect(offerNotice(other, n)).toEqual({ pending: other, held: true });
  expect(offerNotice(offerOf(), n, {}).held).toBe(true);
});

test("the offer: an answer with no members shows an installed-already row, no Install", () => {
  const { stores, h } = setup();
  const only = offerOf({
    choices: [{ key: "x", label: "One", answer: { members: [], installedAsked: { id: "p", version: "1.2.0" } } }],
  });
  const kids = find(buildProjectModal(only, stores, h).items, "offer-x").children!;
  expect(kids.map((i) => i.label)).toEqual(["p 1.2.0 is installed already; it loads at the next launch."]);
});

test("Missing Packs: a failed check shows its reason", () => {
  const { stores, h } = setup();
  const checkError = "Could not check the index: no network";
  const p: PendingModal = { kind: "missingPacks", packs: [], offers: [undefined], checkError };
  expect(find(buildProjectModal(p, stores, h).items, "missing-packs-check-error").label).toBe(
    "Could not check the index: no network",
  );
  const quiet = buildProjectModal({ ...p, checkError: undefined }, stores, h);
  expect(quiet.items.some((i) => i.id === "missing-packs-check-error")).toBe(false);
});

test("the offer: a Checking... row while the index is fetched; refusal and provider text lose control characters", () => {
  const { stores, h } = setup();
  const o = offerOf({
    choices: [
      { key: "r", label: "R", answer: { refused: "a\u001bb" } },
      { key: "p", label: "P", answer: { choice: { platform: "gb", packs: ["x\u001by"] } } },
    ],
  });
  const tree = buildProjectModal(o, stores, { ...h, checking: true });
  expect(find(tree.items, "offer-checking").label).toBe("Checking...");
  expect(find(find(tree.items, "offer-r").children!, "offer-r-refused").label).toBe("Cannot install: a b");
  expect(find(find(tree.items, "offer-p").children!, "offer-p-pick-x\u001by").label).toBe("x y");
});

const gone: PendingModal = {
  kind: "missingPacks",
  packs: [
    { id: "cf", name: "Console fixture", status: "missing", systems: 1, roles: 0 },
    { id: "zz", name: "Other", status: "missing", systems: 1, roles: 0 },
  ],
};
const members = [{ id: "cf", name: "Console fixture", version: "1.0.0", license: "MIT", source: "s" }];

test("Missing Packs: an Install row per offered pack, after OK and before Install from File...", () => {
  const { stores, calls, h } = setup();
  const pending = { ...gone, offers: [{ members }, undefined] } as PendingModal;
  const tree = buildProjectModal(pending, stores, h);
  const ids = tree.items.map((i) => i.id).filter((id) => id !== "missing-packs-kept" && !/^missing-pack-\d/.test(id));
  expect(ids).toEqual(["missing-packs-ok", "missing-pack-install-0", "missing-packs-install"]);
  const row = find(tree.items, "missing-pack-install-0");
  expect(row.label).toBe("Install Console fixture...");
  row.onSelect!();
  expect(calls).toEqual(["installMissing:0"]);
});

test("Missing Packs: Look Up Online... only once the index answered with nothing; none before it answers", () => {
  const { stores, calls, h } = setup();
  const before = buildProjectModal(gone, stores, h);
  expect(before.items.some((i) => i.id === "missing-packs-lookup")).toBe(false);
  const none = buildProjectModal({ ...gone, offers: [undefined, undefined] } as PendingModal, stores, h);
  expect(none.items.some((i) => i.id.startsWith("missing-pack-install-"))).toBe(false);
  find(none.items, "missing-packs-lookup").onSelect!();
  expect(calls).toEqual(["lookUpMissing"]);
  const some = buildProjectModal({ ...gone, offers: [{ members }, undefined] } as PendingModal, stores, h);
  expect(some.items.some((i) => i.id === "missing-packs-lookup")).toBe(false);
});
