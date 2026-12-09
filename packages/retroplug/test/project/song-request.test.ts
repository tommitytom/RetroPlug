// The song REQUEST: one mechanism for the two places a song load starts - a Recent row (by name) and a
// Songs-menu row (by index) - parked in the ProjectStore and settled when the cart can take it.
//
// Both used to do the load themselves, immediately. On a console whose working song is work RAM (trackfix, the
// fixture tracker, as smsggdj's) "immediately" after a project load is before the cart has booted: the write landed,
// the cart's own boot ran a moment later, and the song was gone - while the caller believed it had loaded. A Recent
// load only ever worked because the discard prompt in front of it cost the user a couple of seconds. Here the request
// waits on the cart's own readiness latch, is guarded at APPLY time (when the working song is real), and records its
// Recent row itself.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { RecentStore } from "../../src/recentStore";
import { ProjectStore, type SongSettle } from "../../src/projectStore";
import { buildAppRegistry } from "../../src/appHost";
import { lsdjSongCatalog } from "@retroplug/lsdj/lsdjSongCatalog";
import { savFrom, loadSongToWorking, type SavInput } from "@retroplug/lsdj";
import { lsdjRom, gbRomBattery } from "../systems/fixtures";
import { packSongs, trackfixRam, trackfixRom } from "../_trackfix";

const ALFA = { name: "ALFA", note: 60 };
const BETA = { name: "BETA", note: 62 };
const twoSongs = (): Uint8Array => packSongs([ALFA, BETA]);
const NOTE = 15; // the working song's note byte in the fixture's RAM
const NAME = 11;

/** A trackfix project, saved (so rows have a path to be recorded against), whose cart holds `ram` - or,
 *  with no `ram`, publishes no work RAM at all (the mock's default), which reads as "still booting". */
function tfProject(ram?: Parameters<typeof trackfixRam>[0], sav: Uint8Array = twoSongs()) {
  const be = new MockBackend("/cfg");
  const recent = new RecentStore(be);
  const project = new ProjectStore(be, recent, buildAppRegistry());
  be.seed("/roms/trackfix.rpfix", trackfixRom("TRAKFIX1"));
  const id = project.systems.addSystem("/roms/trackfix.rpfix")!;
  be.setSram(id, sav);
  if (ram) be.setRam(id, trackfixRam({ booted: true, ...ram }));
  expect(project.save("/proj/tf.rplg")).toBeTruthy();
  const ramNow = () => be.readRam(id)!;
  return {
    be, recent, project, id,
    boot: (opts: Parameters<typeof trackfixRam>[0] = {}) => be.setRam(id, trackfixRam({ booted: true, ...opts })),
    writes: () => be.log.filter((m) => m === "writeRam").length,
    /** The working song's note: what the cart would play. */
    note: () => ramNow()[NOTE],
    name: () => String.fromCharCode(...ramNow().subarray(NAME, NAME + 4)).replace(/\0+$/, "").trim(),
    songs: () => recent.view().map((v) => v.song),
  };
}

const kind = (s: SongSettle): string => (typeof s === "string" ? s : s.kind);

test("a request made before the cart has booted waits, and loads on the first tick the cart is up", () => {
  const p = tfProject({ booted: false }); // work RAM published, but the boot's, not the cart's
  p.project.requestSong({ name: "BETA", confirmed: false });
  expect(p.project.hasSongRequest()).toBe(true);

  // Tick after tick: waiting, and not a byte written into a cart that would erase it.
  for (let i = 0; i < 5; i++) expect(p.project.settleSong()).toBe("waiting");
  expect(p.writes()).toBe(0);
  expect(p.project.hasSongRequest()).toBe(true);
  expect(p.songs()).toEqual([]); // the project's own row is owed too (see recent-tracker) - nothing yet

  p.boot(); // the latch is set: the blank song is now the cart's
  expect(p.project.settleSong()).toBe("loaded");
  expect(p.note()).toBe(BETA.note); // BETA, in work RAM
  expect(p.name()).toBe("BETA");
  expect(p.project.hasSongRequest()).toBe(false);
  expect(p.songs()).toEqual(["BETA"]); // the row is recorded by the settle, by name, at once
  expect(p.project.settleSong()).toBe("idle"); // nothing parked any more
});

test("no work RAM published at all is 'still booting', not 'ready' - the safe polarity for a write", () => {
  const p = tfProject(); // the mock publishes nothing until a test sets RAM: exactly a core with no snapshot
  p.project.requestSong({ name: "ALFA", confirmed: false });
  expect(p.project.settleSong()).toBe("waiting");
  expect(p.writes()).toBe(0);
  p.boot();
  expect(p.project.settleSong()).toBe("loaded");
  expect(p.note()).toBe(ALFA.note);
});

test("a Recent row's request is guarded when it APPLIES: discard asks once, and the answer decides", () => {
  // A running cart with real unsaved work: BETA loaded, then edited (the cart's own flag set, and the
  // song matching no slot). The guard has to run here - against this - and not at the moment the project
  // loaded, when the cart held nothing.
  const p = tfProject({ note: 70, name: "BETA", edited: true });

  p.project.requestSong({ name: "ALFA", confirmed: false });
  const asked = p.project.settleSong();
  expect(kind(asked)).toBe("discard");
  expect(asked).toEqual({ kind: "discard", song: "ALFA", working: "BETA" });
  // Asked ONCE: while the prompt is up, every further tick is a plain wait, and nothing is written.
  expect(p.project.settleSong()).toBe("waiting");
  expect(p.project.settleSong()).toBe("waiting");
  expect(p.writes()).toBe(0);

  // "Keep current song": the request is withdrawn, the edit survives.
  p.project.cancelSong();
  expect(p.project.settleSong()).toBe("idle");
  expect(p.note()).toBe(70);
  expect(p.songs()).toEqual(["BETA"]); // the save recorded the cart's song; nothing since

  // "Discard & load": agreeing is what lets the next settle apply it.
  p.project.requestSong({ name: "ALFA", confirmed: false });
  expect(kind(p.project.settleSong())).toBe("discard");
  p.project.confirmSong();
  expect(p.project.settleSong()).toBe("loaded");
  expect(p.note()).toBe(ALFA.note);
  expect(p.name()).toBe("ALFA");
  expect(p.songs()).toEqual(["ALFA", "BETA"]);
});

test("a Songs-menu request arrives confirmed (the menu guarded its own row) and loads the exact slot", () => {
  const p = tfProject({ note: 70, name: "BETA", edited: true }); // dirty - a name request WOULD ask
  p.project.requestSong({ index: 0, confirmed: true });
  expect(p.project.settleSong()).toBe("loaded"); // no prompt: the menu's loadGuard already had the answer
  expect(p.note()).toBe(ALFA.note);
  expect(p.songs()[0]).toBe("ALFA");

  // By INDEX is exact under duplicate names, where a name can only mean the first.
  const dup = packSongs([{ name: "DUP", note: 60 }, { name: "DUP", note: 62 }]);
  const d = tfProject({}, dup);
  d.project.requestSong({ index: 1, confirmed: true });
  expect(d.project.settleSong()).toBe("loaded");
  expect(d.note()).toBe(62);
  // A load is "landing" until the next frame sees its writes in work RAM (requests wait that out); the app
  // runs the watcher every frame, so do the same between requests here.
  d.project.systems.observeWorkingSongs();
  // ...whereas by NAME a "DUP" is already the working song, whichever DUP it is: the rows are
  // indistinguishable in the list too, and a name request does not pretend to tell them apart.
  d.project.requestSong({ name: "DUP", confirmed: true });
  expect(d.project.settleSong()).toBe("loaded");
  expect(d.note()).toBe(62); // untouched
  d.project.systems.observeWorkingSongs();
  d.project.requestSong({ index: 0, confirmed: true });
  expect(d.project.settleSong()).toBe("loaded");
  expect(d.note()).toBe(60); // the index says exactly which
});

test("re-picking the working song by name is a no-op that still records the row; by index it reloads", () => {
  // A Recent row for the song already loaded must not throw the user's edits away - the row means "open
  // this song", and it is open. A menu row for it is the documented way to reload the slot's copy.
  const p = tfProject({ note: 70, name: "BETA", edited: true });
  p.project.requestSong({ name: "BETA", confirmed: false });
  expect(p.project.settleSong()).toBe("loaded");
  expect(p.writes()).toBe(0); // nothing written
  expect(p.note()).toBe(70); // the edit is kept
  expect(p.songs()).toEqual(["BETA"]); // the row moved up (it was already the front row)

  p.project.requestSong({ index: 1, confirmed: true });
  expect(p.project.settleSong()).toBe("loaded");
  expect(p.writes() > 0).toBe(true);
  expect(p.note()).toBe(BETA.note); // the slot's copy, edit gone - as asked
});

test("a song that is gone, or a cart with no song catalog, drops the request", () => {
  const p = tfProject({});
  p.project.requestSong({ name: "NOSUCH", confirmed: false }); // renamed / deleted since the row was recorded
  expect(p.project.settleSong()).toBe("dropped");
  expect(p.project.hasSongRequest()).toBe(false);
  p.project.requestSong({ index: 7, confirmed: true });
  expect(p.project.settleSong()).toBe("dropped");
  expect(p.writes()).toBe(0);

  // A plain battery cart has no catalog: nothing could ever be loaded into it by name.
  const be = new MockBackend("/cfg");
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  be.seed("/roms/game.gb", gbRomBattery());
  project.systems.addSystem("/roms/game.gb");
  project.requestSong({ name: "ANY", confirmed: false });
  expect(project.settleSong()).toBe("dropped");

  // And with no cart at all, or nothing requested, there is nothing to settle.
  const empty = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  expect(empty.settleSong()).toBe("idle");
  empty.requestSong({ name: "ANY", confirmed: false });
  expect(empty.settleSong()).toBe("dropped");
});

test("a cart that never boots spends the budget, and the request is dropped - never applied late", () => {
  // A request that waits forever is a write that lands in some later, unrelated session of the same
  // tile. ~15 s of ticks is the budget a cart's boot is given.
  const p = tfProject({ booted: false });
  p.project.requestSong({ name: "ALFA", confirmed: false });
  let waited = 0;
  let last: SongSettle = "idle";
  for (let i = 0; i < 2000 && (last = p.project.settleSong()) === "waiting"; i++) waited++;
  expect(last).toBe("dropped");
  expect(waited).toBe(900);
  expect(p.writes()).toBe(0);
  p.boot(); // the cart comes up later: nothing is waiting for it
  expect(p.project.settleSong()).toBe("idle");
  expect(p.note()).toBe(0); // still the blank song
});

test("a new request replaces a parked one, and a new or reloaded project clears it", () => {
  const p = tfProject({ booted: false });
  p.project.requestSong({ name: "ALFA", confirmed: false });
  p.project.requestSong({ name: "BETA", confirmed: false }); // changed their mind
  p.boot();
  expect(p.project.settleSong()).toBe("loaded");
  expect(p.note()).toBe(BETA.note);

  // Parked against this cart, then the project is replaced: the request cannot mean anything to the
  // next cart, so it is gone rather than applied to it.
  p.boot({ booted: false });
  p.project.requestSong({ name: "ALFA", confirmed: false });
  expect(p.project.settleSong()).toBe("waiting");
  p.project.newProject();
  expect(p.project.hasSongRequest()).toBe(false);
  expect(p.project.settleSong()).toBe("idle");

  const q = tfProject({ booted: false });
  q.project.requestSong({ name: "ALFA", confirmed: false });
  expect(q.project.load("/proj/tf.rplg").kind).toBe("loaded");
  expect(q.project.hasSongRequest()).toBe(false);
});

test("LSDj settles synchronously - its working song is the battery, ready from the first frame", () => {
  // The other consoles must keep their immediacy: a Songs-menu Load on LSDj cold-boots right there, and a
  // Recent row's song is loaded before the menu has even closed. Nothing waits when nothing has to.
  const SONG = { formatVersion: 22, rows: [{ chains: [0] }], chains: [{ phrases: [0] }], phrases: [{ notes: [1], instruments: [0] }], instruments: [{ type: "pulse" as const }] };
  const sav = loadSongToWorking(
    savFrom({ activeProjectIndex: 0, projects: [{ name: "GRUB", version: 0, song: SONG }, { name: "INTRO", version: 0, song: SONG }] } as SavInput),
    0,
  )!;
  const be = new MockBackend("/cfg");
  const recent = new RecentStore(be);
  const project = new ProjectStore(be, recent, buildAppRegistry());
  be.seed("/roms/lsdj.gb", lsdjRom("LSDJ-V9.4.2"));
  const id = project.systems.addSystem("/roms/lsdj.gb")!;
  be.setSram(id, sav);
  expect(project.save("/proj/lsdj.rplg")).toBeTruthy();
  expect(recent.view().map((v) => v.song)).toEqual(["GRUB"]); // recorded at once: no readiness to wait for

  const builds = be.bootedIds.length;
  project.requestSong({ name: "INTRO", confirmed: false });
  expect(project.settleSong()).toBe("loaded"); // this very call
  expect(be.bootedIds.length).toBe(builds + 1); // the cold-boot spine: one rebuild from the written .sav
  expect(lsdjSongCatalog.workingName(be.readFile("/roms/lsdj.sav")!)).toBe("INTRO");
  expect(recent.view().map((v) => v.song)).toEqual(["INTRO", "GRUB"]);
});
