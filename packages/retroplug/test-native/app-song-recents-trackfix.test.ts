// Song rows in the Recent list for a trackfix project, proven against a REAL fixture core: the twin of
// smsggdj's app-song-recents case, whose proof was the shipped smsggdj v0.45 boot (its multi-second timing is held by
// its pack's boot-timeline test in packages/smsggdj/test/cli). trackfix is the fixture tracker cart, so this needs no
// ROM outside the repo.
//
// trackfix's working song is work RAM, and the cart boots for a window (9600 core frames, about 0.2 s) before that RAM
// is its own. Everything the mock-tier tests model with a "booted" flag is the real latch here: the project row is
// OWED at save time (nothing recorded), paid by the watcher's tick once the cart is up, and a Recent row's song
// request waits on the same latch and then lands - the flow that used to write into the boot and lose the song. The
// stores are the real ones; only the frame tick is driven by hand.
//
// The runner loads consolefix and trackfix for this file (CONSOLE_FIXTURE_FILES). Run with:
// `pnpm test:native app-song-recents-trackfix`.
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { buildAppRegistry } from "../src/appHost";
import { RecentStore } from "../src/recentStore";
import { ProjectStore, type SongSettle } from "../src/projectStore";
import { trackfixSongCatalog } from "../../native/test/packs/console-fixture/tracker/ts/catalog";
import { packSongs, TF_RAM } from "../../native/test/packs/console-fixture/tracker/ts/format";

declare const __TRACKFIX_PACK__: string;
declare const __CONFIG_DIR__: string;

const ROM_SRC = __TRACKFIX_PACK__ + "/roms/trackfix.rpfix";
const TICK_MS = 50;
const SETTLE_LIMIT_MS = 2000;
const LOW = 60;
const HIGH = 72;

test("the project row waits for the boot, a Recent row's song lands after it, and rows stay one per song", () => {
  const be = createRealBackend();
  // A private copy of the cart with its battery beside it, so the project is self-contained and the core boots from
  // the sibling `.sav` exactly as a user's project does.
  const romCopy = `${__CONFIG_DIR__}/tf-recents.rpfix`;
  const savPath = `${__CONFIG_DIR__}/tf-recents.sav`;
  const rplg = `${__CONFIG_DIR__}/tf-recents.rplg`;
  expect(be.writeFile(romCopy, be.readFile(ROM_SRC)!)).toBeTruthy();
  expect(be.writeFile(savPath, packSongs([{ name: "ALFA", note: LOW }, { name: "BETA", note: HIGH }]))).toBeTruthy();

  const audio = createAudioDriver();
  const recent = new RecentStore(be);
  const project = new ProjectStore(be, recent, buildAppRegistry());
  project.systems.setBatteryFlush(false);
  const id = project.systems.addSystem(romCopy);
  expect(typeof id).toBe("number");
  const songs = () => recent.view().map((v) => v.song);
  const ramOf = () => be.readRam(project.systems.primary()!.id)!;
  const nameOf = () => trackfixSongCatalog.workingName(be.readSram(project.systems.primary()!.id)!, ramOf());
  const settleUntilDone = (): SongSettle => {
    let r: SongSettle = "idle";
    for (let t = 0; t < SETTLE_LIMIT_MS; t += TICK_MS) {
      r = project.settleSong();
      if (r !== "waiting") return r;
      audio.renderAudio(TICK_MS);
      project.systems.observeWorkingSongs(); // what the UI runs every frame: it ends a load's landing window
    }
    return r;
  };

  // Saved the instant the core exists: the cart cannot say what it holds, so the row is OWED.
  expect(project.save(rplg)).toBeTruthy();
  expect(songs()).toEqual([]);
  expect(project.syncRecent()).toBeFalsy();

  // The watcher's tick during the boot: still nothing, and no garbage row either.
  for (let t = 0; t < 150; t += 50) {
    audio.renderAudio(50);
    expect(ramOf()[TF_RAM.BOOTED]).toBe(0);
    expect(project.syncRecent()).toBeFalsy();
  }
  expect(songs()).toEqual([]);

  // Up (a trackfix boots blank): the honest songless row, once.
  let up = false;
  for (let t = 0; t < 2000 && !up; t += TICK_MS) {
    audio.renderAudio(TICK_MS);
    up = trackfixSongCatalog.workingSongReady!(ramOf());
  }
  expect(up).toBeTruthy();
  expect(project.syncRecent()).toBeTruthy();
  expect(songs()).toEqual([undefined]);
  expect(recent.view()[0].label).toBe(`tf-recents.sav [tf-recents]`);
  expect(project.syncRecent()).toBeFalsy();

  // A song request on the running cart settles at once and its row supersedes the songless one.
  project.systems.observeWorkingSongs(); // a frame: any previous load's landing window has closed
  project.requestSong({ name: "ALFA", confirmed: false });
  expect(project.settleSong()).toBe("loaded");
  audio.renderAudio(200);
  expect(ramOf()[TF_RAM.NOTE]).toBe(LOW);
  expect(nameOf()).toBe("ALFA");
  expect(songs()).toEqual(["ALFA"]);
  expect(project.syncRecent()).toBeFalsy(); // the watcher agrees with what the settle recorded

  // The Recent-row flow: reopen the project, ask for BETA. The rebuilt core is booting, the request waits on it, and
  // lands - and STAYS - once it is up. No songless row reappears on the way.
  project.newProject();
  expect(project.load(rplg).kind).toBe("loaded");
  expect(songs()).toEqual(["ALFA"]);
  project.requestSong({ name: "BETA", confirmed: false });
  expect(project.settleSong()).toBe("waiting");
  expect(settleUntilDone()).toBe("loaded");
  audio.renderAudio(500); // well past anything the boot could still do to it
  expect(ramOf()[TF_RAM.NOTE]).toBe(HIGH);
  expect(nameOf()).toBe("BETA");
  expect(songs()).toEqual(["BETA", "ALFA"]);
  expect(project.syncRecent()).toBeFalsy(); // the owed row resolves to (path, BETA): already there
  expect(recent.view().every((v) => v.path === be.canonicalize(rplg))).toBeTruthy(); // one project, two rows
  // ...and nothing a font cannot draw.
  expect(recent.view().every((v) => /^[\x20-\x7e]*$/.test(v.song ?? ""))).toBeTruthy();

  // Back to ALFA by its row: moved up, not duplicated; the cart follows.
  project.systems.observeWorkingSongs(); // a frame: any previous load's landing window has closed
  project.requestSong({ name: "ALFA", confirmed: false });
  expect(project.settleSong()).toBe("loaded");
  audio.renderAudio(200);
  expect(ramOf()[TF_RAM.NOTE]).toBe(LOW);
  expect(songs()).toEqual(["ALFA", "BETA"]);
  project.systems.removeSystem(project.systems.primary()!.id);
});
