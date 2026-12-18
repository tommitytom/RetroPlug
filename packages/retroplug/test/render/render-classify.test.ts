// Two edges the design changes deliberately (docs/modular-graph-phase-f4a-design.md section 6): a render classifies its
// ROM by its CONTENT, and the end-of-song detection follows the ROM's cart rather than the battery beside it. Both are
// proved here in-process, over mocks: the audio is nothing, the decisions are everything.
//
// E1: `platformOf` read the extension alone, so a Game Boy ROM named `.bin` was an unknown console and `--split
// channels` was refused with "got other". The registry's content rule makes it a Game Boy, so the split is accepted and
// the stems take the descriptor's names.
//
// E2: the LSDj probe was chosen when the SIBLING BATTERY was a 128 KiB LSDj image, so an LSDj ROM with no battery
// rendered a fixed length and a non-LSDj Game Boy beside one was polled. The probe now follows the ROM's roles, and the
// output's default name follows the same cart.
import "../_trackfix";
import "../_stubNes";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { buildAppRegistry } from "../../src/appHost";
import {
  renderSongs,
  runRenderJob,
  validateRenderOpts,
  type RenderAudioDriver,
  type RenderContext,
  type RenderOpts,
} from "../../src/render";
import { gbRom, lsdjRom } from "../systems/fixtures";
import { packSongs, trackfixIntegration, trackfixRom, trackfixSongCatalog } from "../_trackfix";
import { savBytes as lsdjSav } from "@retroplug/lsdj/testFixtures";
import { definePackage } from "@retroplug/core/definePackage";
import { trackerIntegrations } from "../../src/trackerRegistry";
import { consoleOfPlatform, registeredPlatforms } from "../../src/consoles";
import { APP_BUILDERS } from "../../src/packs/loadPacks";
import { commitContributions } from "../../src/contributions/registry";

// Two test-local trackers on the fixture console whose render seeds the chosen song into the SRAM the system boots
// from, and whose seed cannot promote any song (seedSong answers null): `seedfix` says why in its own words
// (seedRefusal), `seedfix-plain` leaves the sentence to the render. Each lists trackfix's songs, so a song flag
// resolves a slot before the seed is asked. A ROM titled SEEDFXA is the first's, SEEDFXB the second's.
const SEED_REFUSAL = (index: number): string => `seedfix: song ${index} cannot be promoted`;
function commitSeedfix(id: string, label: string, title: string, refusal?: (index: number) => string): void {
  commitContributions(
    APP_BUILDERS.app!(
      id,
      definePackage({
        roles: [{ kind: id, category: "feature", schema: { parse: () => ({}) } }],
        romProviders: [
          (rom) => {
            const named = String.fromCharCode(...rom.header.subarray(8, 8 + title.length));
            return rom.platform === "fixture" && named === title ? [{ kind: id, config: {} }] : [];
          },
        ],
        trackerIntegrations: [
          {
            ...trackfixIntegration,
            id,
            label,
            markerRole: id,
            songs: { ...trackfixSongCatalog, markerRole: id },
            batteryListing: undefined,
            render: {
              listSongs: (sav) => trackfixSongCatalog.list(sav),
              seedSong: () => null,
              ...(refusal ? { seedRefusal: refusal } : {}),
            },
          },
        ],
      }),
    ),
  );
}
commitSeedfix("seedfix", "Seedfix", "SEEDFXA", SEED_REFUSAL);
commitSeedfix("seedfix-plain", "Seedfix Plain", "SEEDFXB");

const SR = 44100;
const NR52 = 0x80;

/** Silence in every shape a render asks for. `streams` is the split's stream count, as the descriptor names it. */
function silentAudio(streams = 1): RenderAudioDriver {
  const frames = (ms: number): Float32Array => new Float32Array(Math.round((ms * SR) / 1000) * 2);
  return {
    renderAudio: (ms) => frames(ms),
    renderAudioPerChannel: (_id, ms) => Array.from({ length: streams }, () => frames(ms)),
    sampleRate: () => SR,
    setSampleRate: () => true,
    setBpm: () => true,
    setTransport: () => true,
    pressButton: () => true,
  };
}

/** A backend whose NR52 answers what `playing()` says: an LSDj cart whose APU the poll sees switch off after a while. */
class Nr52Backend extends MockBackend {
  private reads = 0;
  constructor(
    root: string,
    private readonly onReads: number,
  ) {
    super(root);
  }
  override readCpu(id: number, addr: number): number | null {
    if (addr !== 0xff26 || !super.readCpu(id, addr)) return 0;
    this.reads++;
    return this.reads <= this.onReads ? NR52 : 0;
  }
}

/** A context over `backend` with the mock's project store, which needs only the four calls buildSystem makes. */
function ctxOf(backend: MockBackend, audio: RenderAudioDriver): RenderContext {
  return {
    backend,
    audio,
    registry: buildAppRegistry(),
    project: {
      graph: { setPerfDefaults: () => true },
      systems: { addSystem: () => 1, view: () => [{ id: 1 }], adopt: () => {}, loadState: () => 1 },
    } as unknown as RenderContext["project"],
  };
}

const opts = (over: Partial<RenderOpts> & { rom: string }): RenderOpts => ({
  out: "/out/song.wav",
  maxDurationMs: 5000,
  split: "mix",
  transport: false,
  start: true,
  listSongs: false,
  ...over,
});

/** What `fn` throws, as its message (the refusals are held to their whole sentence). */
function messageOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  throw new Error("expected a throw");
}

// The sentences name what the registries hold, so they are rebuilt here from the registries, as
// hosts/battery-listing.test.ts builds its refusal: a cart added to or removed from the products changes the sentence
// without changing this test. Each list is held to name what this file registers and the shell's own LSDj.

/** The trackers whose render can play a saved song, by label, in product order. */
function songCarts(): string {
  const labels = trackerIntegrations()
    .filter((t) => t.render?.seedSong !== undefined || t.render?.loadSong !== undefined)
    .map((t) => t.label);
  for (const label of ["LSDj", "Trackfix", "Seedfix", "Seedfix Plain"]) {
    expect(labels.includes(label), label).toBe(true);
  }
  return labels.join(", ");
}

/** The consoles whose descriptor declares `split`, by label, in product order. */
function splitConsoles(split: "pins" | "channels"): string {
  const labels = registeredPlatforms()
    .filter((p) => consoleOfPlatform(p.id)?.splits?.[split] !== undefined)
    .map((p) => p.label);
  const want = split === "pins" ? ["Fixture Console"] : ["Game Boy", "Fixture Console"];
  for (const label of want) expect(labels.includes(label), `${split}: ${label}`).toBe(true);
  if (split === "pins") expect(labels.includes("Game Boy"), "pins: no Game Boy").toBe(false);
  return labels.join(" or ");
}

test("E1: a Game Boy ROM under a .bin extension renders its channels, because the content decides", () => {
  const backend = new MockBackend("/config");
  backend.seed("/roms/cart.bin", gbRom());
  const ctx = ctxOf(backend, silentAudio(4));
  const result = runRenderJob(ctx, opts({ rom: "/roms/cart.bin", split: "channels", durationMs: 50 }), {
    log: () => {},
    warn: () => {},
  });
  // The descriptor's channel split: one file per stream, under its own name.
  expect(result.outputs.map((p) => p.slice(p.lastIndexOf("_"), -".wav".length))).toEqual([
    "_pulse1",
    "_pulse2",
    "_wave",
    "_noise",
  ]);
  for (const path of result.outputs) expect(backend.fileExists(path)).toBe(true);
});

test("E2: an LSDj ROM with no battery auto-detects its length, because the ROM names the cart", () => {
  // No sav is seeded at all: the old rule needed a 128 KiB LSDj image beside the ROM to choose the probe.
  const backend = new Nr52Backend("/config", 3);
  backend.seed("/roms/lsdj.gb", lsdjRom());
  const result = runRenderJob(ctxOf(backend, silentAudio()), opts({ rom: "/roms/lsdj.gb" }), {
    log: () => {},
    warn: () => {},
  });
  // The auto-detect path ran: it reports a length, and the APU going off ended it well under the cap.
  expect(result.lengthMs !== undefined).toBe(true);
  expect(result.hff).toBe(true);
  expect(result.lengthMs! < 5000).toBe(true);
});

test("E2: a Game Boy ROM that is not LSDj runs the full cap, even beside an LSDj battery", () => {
  // The backend answers NR52 on, then off: the poll the OLD rule chose here (a 128 KiB LSDj image beside the ROM) would
  // have ended this render a few hundred ms in. No duration is pinned, so a render with no probe runs to maxDurationMs.
  const backend = new Nr52Backend("/config", 3);
  backend.seed("/roms/song.gb", gbRom()); // a Game Boy cart whose title is not LSDj's
  backend.seed("/roms/song.sav", lsdjSav("lsdj499")); // ... next to one, which the old rule polled
  const progress: number[] = [];
  const result = runRenderJob(ctxOf(backend, silentAudio()), opts({ rom: "/roms/song.gb", out: undefined }), {
    log: () => {},
    warn: () => {},
    onRendered: (ms) => progress.push(ms),
  });
  // A fixed render of the whole cap: no detected length, no HFF, and the last progress report is the cap itself.
  expect(result.lengthMs).toBe(undefined);
  expect(result.hff).toBe(undefined);
  expect(progress[progress.length - 1]).toBe(5000);
  // Its name is the ROM's, because the battery's song is no cart of this ROM's (the naming follows the same rule as the
  // probe).
  expect(result.outputs).toEqual(["/roms/song.wav"]);
});

test("E2: the same ROM's default file name comes from its own cart's battery", () => {
  // A real LSDj cart WITH its own battery: content and battery agree, so the working song names the file (the old
  // behaviour, unchanged).
  const backend = new MockBackend("/config");
  backend.seed("/roms/lsdj.gb", lsdjRom());
  backend.seed("/roms/lsdj.sav", lsdjSav("lsdj499"));
  const ctx = ctxOf(backend, silentAudio());
  const result = runRenderJob(ctx, opts({ rom: "/roms/lsdj.gb", out: undefined, durationMs: 50 }), {
    log: () => {},
    warn: () => {},
  });
  expect(result.outputs.length).toBe(1);
  expect(result.outputs).toEqual(["/roms/SNDTESTx.wav"]); // named after its working song, not the ROM
});

test("a song the cart lists no slot for refuses the render before the boot, naming the songs it has", () => {
  // trackfix lists the slots its battery holds, so a slot index past them is refused from the cart's own list - before
  // anything boots - and the sentence names the songs a miss could have meant (the battery's own working song is not a
  // fallback: the song a render plays is the one it was asked for, never another).
  const backend = new MockBackend("/config");
  backend.seed("/roms/cart.rpfix", trackfixRom("TRAKFIX1"));
  backend.seed("/roms/cart.sav", packSongs([{ name: "PING", note: 69 }]));
  let boots = 0;
  const ctx = ctxOf(backend, silentAudio());
  ctx.project.systems.adopt = () => { boots++; return 1; };
  ctx.project.systems.addSystem = () => { boots++; return 1; };
  const quiet = { log: () => {}, warn: () => {} };
  expect(messageOf(() => runRenderJob(ctx, opts({ rom: "/roms/cart.rpfix", songIndex: 1, durationMs: 50 }), quiet)))
    .toBe("render: slot 1 is empty; songs: 0: PING");
  expect(messageOf(() => runRenderJob(ctx, opts({ rom: "/roms/cart.rpfix", song: "NOPE", durationMs: 50 }), quiet)))
    .toBe('render: no song named "NOPE"; songs: 0: PING');
  expect(boots).toBe(0); // refused before anything booted
});

test("a song the cart cannot promote refuses the render before the boot, in the cart's words", () => {
  // The seed answers null for a slot the cart's own list holds: dropping the null would boot the battery's own working
  // song and name the file after another (the silent-wrong-song bug this guards). With seedRefusal the sentence is the
  // cart's; without it, the render's own, naming the cart and the battery.
  for (const [title, words] of [
    ["SEEDFXA", SEED_REFUSAL(0)],
    ["SEEDFXB", "render: could not seed song 0 (Seedfix Plain) from /roms/cart.sav"],
  ] as const) {
    const backend = new MockBackend("/config");
    backend.seed("/roms/cart.rpfix", trackfixRom(`${title}1`));
    backend.seed("/roms/cart.sav", packSongs([{ name: "PING", note: 69 }]));
    let boots = 0;
    const ctx = ctxOf(backend, silentAudio());
    ctx.project.systems.adopt = () => { boots++; return 1; };
    ctx.project.systems.addSystem = () => { boots++; return 1; };
    expect(
      messageOf(() =>
        runRenderJob(ctx, opts({ rom: "/roms/cart.rpfix", songIndex: 0, durationMs: 50 }), {
          log: () => {},
          warn: () => {},
        }),
      ),
    ).toBe(words);
    expect(boots, title).toBe(0); // refused before anything booted
  }
});

test("LSDj's --song matches a cart's 8-character name from a longer request", () => {
  // LSDj stores a project name in 8 characters, so `--song` was always compared truncated to that: a request longer
  // than the name matches it rather than missing. The length is the cart's own data on its render hooks.
  const backend = new MockBackend("/config");
  backend.seed("/roms/lsdj.gb", lsdjRom());
  backend.seed("/roms/lsdj.sav", lsdjSav("lsdj499")); // its one project is SNDTESTx
  const result = runRenderJob(
    ctxOf(backend, silentAudio()),
    opts({ rom: "/roms/lsdj.gb", song: "SNDTESTxyz", out: undefined, durationMs: 50 }),
    { log: () => {}, warn: () => {} },
  );
  expect(result.outputs).toEqual(["/roms/SNDTESTx.wav"]);
});

test("E4: --song on a ROM whose cart has no song hooks is refused, naming what this ROM lacks", () => {
  // A Game Boy ROM whose title names no tracker (mGB, a homebrew cart) beside an LSDj battery: the render classifies
  // through the ROM's roles, so the flag is refused even though the battery is one a song cart could list (edge E4's
  // generic-ROM case).
  const backend = new MockBackend("/config");
  backend.seed("/roms/song.gb", gbRom());
  backend.seed("/roms/song.sav", lsdjSav("lsdj499"));
  let boots = 0;
  const ctx = ctxOf(backend, silentAudio());
  ctx.project.systems.adopt = () => { boots++; return 1; };
  ctx.project.systems.addSystem = () => { boots++; return 1; };
  const quiet = { log: () => {}, warn: () => {} };
  expect(messageOf(() => runRenderJob(ctx, opts({ rom: "/roms/song.gb", songIndex: 0, durationMs: 50 }), quiet))).toBe(
    `render: --song/--song-index is a feature of ${songCarts()} ` +
      "(this ROM runs no tracker: its console is Game Boy)",
  );
  expect(boots).toBe(0); // refused before anything booted
});

test("E4: --list-songs on the same ROM is refused the same way", () => {
  // The sentence names why: the ROM runs no tracker, not that its console has none (a Game Boy's carts do).
  const backend = new MockBackend("/config");
  backend.seed("/roms/song.gb", gbRom());
  backend.seed("/roms/song.sav", lsdjSav("lsdj499"));
  expect(messageOf(() => renderSongs(ctxOf(backend, silentAudio()), opts({ rom: "/roms/song.gb" })))).toBe(
    `render: --list-songs is a feature of ${songCarts()} (this ROM runs no tracker: its console is Game Boy)`,
  );
});

test("E8: a ROM that cannot be read refuses the song flags, saying the file could not be read", () => {
  // A missing ROM classifies by its extension (E1), so it reads as a Game Boy whose header derives no roles and no song
  // flag has a cart to reach. The old code read only the battery, so --list-songs listed the sibling sav's songs; the
  // render classifies through the ROM's roles now, and the sentence names the read rather than a console that runs no
  // tracker, which is not the reason.
  const backend = new MockBackend("/config");
  backend.seed("/roms/missing.sav", lsdjSav("lsdj499"));
  const ctx = ctxOf(backend, silentAudio());
  expect(messageOf(() => renderSongs(ctx, opts({ rom: "/roms/missing.gb" })))).toBe(
    `render: --list-songs is a feature of ${songCarts()} (this ROM could not be read)`,
  );
  expect(
    messageOf(() =>
      runRenderJob(ctx, opts({ rom: "/roms/missing.gb", songIndex: 0, durationMs: 50 }), {
        log: () => {},
        warn: () => {},
      }),
    ),
  ).toBe(`render: --song/--song-index is a feature of ${songCarts()} (this ROM could not be read)`);
});

test("LSDj's song flags read the battery through the codec, so a malformed image is refused in its words", () => {
  // A full-size image with no 'jk' magic: the render has always decoded the battery it lists, so both flags refuse it
  // with the codec's sentence rather than answering "no songs" from a header scan.
  const backend = new MockBackend("/config");
  backend.seed("/roms/lsdj.gb", lsdjRom());
  backend.seed("/roms/lsdj.sav", new Uint8Array(0x20000));
  const ctx = ctxOf(backend, silentAudio());
  expect(() => renderSongs(ctx, opts({ rom: "/roms/lsdj.gb" }))).toThrow("missing 'jk' SRAM init magic");
  expect(() =>
    runRenderJob(ctx, opts({ rom: "/roms/lsdj.gb", songIndex: 0, durationMs: 50 }), { log: () => {}, warn: () => {} }),
  ).toThrow("missing 'jk' SRAM init magic");
});

test("the --split refusals are rebuilt from the descriptors, so today's consoles print the old words", () => {
  // The sentence names the consoles that DECLARE the split (the fixture console for pins; a Game Boy and the fixture
  // console for channels), so it is the platform switch's text with nothing shell-side spelling a console. The stub
  // NES is a registered console that declares no split at all, so both refusals name it, and its mix is accepted.
  const pins = splitConsoles("pins");
  const channels = splitConsoles("channels");
  expect(consoleOfPlatform("nes")?.splits).toBe(undefined);
  expect(messageOf(() => validateRenderOpts(opts({ rom: "/roms/cart.gb", split: "pins" }), "gb"))).toBe(
    `render: --split pins is ${pins}-only (got gb)`,
  );
  expect(messageOf(() => validateRenderOpts(opts({ rom: "/roms/cart.nes", split: "channels" }), "nes"))).toBe(
    `render: --split channels needs a ${channels} ROM (got nes)`,
  );
  expect(messageOf(() => validateRenderOpts(opts({ rom: "/roms/cart.nes", split: "pins" }), "nes"))).toBe(
    `render: --split pins is ${pins}-only (got nes)`,
  );
  validateRenderOpts(opts({ rom: "/roms/cart.nes", split: "mix" }), "nes");
  expect(messageOf(() => validateRenderOpts(opts({ rom: "/roms/cart.bin", split: "channels" }), "unknown"))).toBe(
    `render: --split channels needs a ${channels} ROM (got other)`,
  );
  // A file nothing classifies prints the word the render's own union gave it, as it always has: this refusal did not
  // change when classification moved to the registry.
  expect(messageOf(() => validateRenderOpts(opts({ rom: "/roms/cart.bin", split: "pins" }), "unknown"))).toBe(
    `render: --split pins is ${pins}-only (got other)`,
  );
});

test("a render whose snapshot is gone refuses before it boots, when its spec says its inputs must exist", () => {
  // A UI render's snapshot is the render's whole starting state, and it is a file the sweep judges by age alone
  // (renderSnapshotSweep.ts): a wall clock that jumped, or an instance held past the bound, can leave a live job's
  // snapshot gone. Booting from one that is missing would render the ROM's blank start under the user's name, so a
  // spec that says its inputs must exist (RenderOpts.inputsMustExist, which startSystemRender sets) refuses, naming the
  // file, before it builds a system. A spec that does not say so is the CLI's, whose `--sav <path>` may legitimately
  // name a file it is about to make, and nothing in that road changed.
  const backend = new MockBackend("/config");
  backend.seed("/roms/cart.gb", gbRom());
  let builds = 0;
  const ctx = ctxOf(backend, silentAudio());
  const tracking = {
    ...ctx,
    project: {
      graph: { setPerfDefaults: () => true },
      systems: {
        addSystem: () => (builds++, 1),
        view: () => [{ id: 1 }],
        adopt: () => {},
        loadState: () => 1,
      },
    } as unknown as RenderContext["project"],
  };
  const quiet = { log: () => {}, warn: () => {} };
  const snapshot = "/config/.render-src-k1.sav";
  expect(() =>
    runRenderJob(tracking, opts({ rom: "/roms/cart.gb", sav: snapshot, inputsMustExist: true }), quiet),
  ).toThrow(`render: ${snapshot} is gone: the snapshot this render was submitted with no longer exists`);
  expect(builds).toBe(0); // refused before anything booted
  // A savestate a UI render wrote is the same: it is one of the files the sweep may take.
  const state = "/config/.render-src-k1.ss0";
  expect(() =>
    runRenderJob(tracking, opts({ rom: "/roms/cart.gb", state, inputsMustExist: true }), quiet),
  ).toThrow(`render: ${state} is gone: the snapshot this render was submitted with no longer exists`);
  expect(builds).toBe(0);
  // Without the flag, a path that names no file is the CLI's business, and the render goes ahead.
  runRenderJob(tracking, opts({ rom: "/roms/cart.gb", sav: snapshot, durationMs: 50 }), quiet);
  expect(builds).toBe(1);
});
