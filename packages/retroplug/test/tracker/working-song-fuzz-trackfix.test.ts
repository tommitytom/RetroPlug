// A randomized model of the trackfix cart (the fixture tracker cart: a battery of four 5-byte slots, a working song
// of one note and a 4-character name in work RAM, a boot latch), driven against everything on the host that touches
// its working song: the per-frame slot watcher, Save into the live battery, the carries across reset / reload /
// layout rebuild / Swap ROM, the Songs-menu rows that cold-boot the cart, Load SRAM / Load State / New SRAM, song
// requests (by index from the menu, by name from Recent), project export and import, and two instances side by side.
//
// This is smsggdj's working-song fuzz frame over a model of trackfix; that fuzz stays whole as its pack's own
// (packages/smsggdj/test/cli/working-song-fuzz.test.ts). Its model of a FILES LOAD unpacking over several blocks and
// its CONT / echo bookkeeping are that cart's behaviour and have no trackfix form; its playback drift and its battery
// routines do: the groove bit and the busy byte, in the second run.
// trackfix writes a slot in one block, so the cart's multi-block routines here are only the delay before it clears its
// edited flag after a save or a load, and (second run) the busy byte's few blocks up. The model keeps its OWN
// ground truth - which song the user has, whether it is unsaved, which battery row it came from - and after every
// step checks the host against it:
//
//   1. no silent loss - unsaved work in no slot is reported, and every host op that destroyed it asked first
//   2. no clobber - a host Save overwrites only the row the song came from (or a copy, or the blank song)
//   3. a Save that says "saved" really is in the battery, and the cart's flag clears
//   4. reset / reload / layout rebuild / Swap ROM give the song back exactly, still unsaved if it was
//   5. an action aimed at one instance never touches the other's battery or working song
//   6. nothing throws, and nothing waits forever while the cart is up
//
// The fixed seeds below run in `pnpm test`. FUZZ_ITER=<n> runs n random sequences instead, shrinks every
// distinct violation to a minimal sequence and prints it (FUZZ_SEED, FUZZ_LEN, FUZZ_STALL and FUZZ_MS tune
// it; FUZZ_EXTRA=1 adds the drift and cbusy ops to the long run's weights; FUZZ_KNOWN=1 steps around the bugs already
// found, FUZZ_STRICT_FLAG=1 fails on a saved song the cart still calls UNSAVED). FUZZ_REPLAY=<json> traces one
// sequence; FUZZ_SCAN=<n> reports which of the first n permanent seeds pass (and FUZZ_PERM=<seed>,<stall> traces one);
// with FUZZ_EXTRA=1 those two use the second run's seed base and weights.
import "../_trackfix";
import { test } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { RecentStore } from "../../src/recentStore";
import { ProjectStore } from "../../src/projectStore";
import { buildAppRegistry } from "../../src/appHost";
import { hasUnsavedChanges, unsavedChanges } from "../../src/unsavedChanges";
import { saveWorkingSong, savEditWouldDiscard, songLoadWouldDiscard, mutateLiveSav } from "../../src/tracker/liveSav";
import type { WorkingSongImage } from "@retroplug/tracker/songCatalog";
import { decodeWorkingSong } from "@retroplug/tracker/workingSongBlob";
import {
  decodeSlots,
  decodeSongFile,
  encodeSongFile,
  isBusy,
  packSongs,
  trackfixRam,
  trackfixRom,
  trackfixSongCatalog as tf,
  withBusy,
  writeSlot,
  type TfSlot,
} from "../_trackfix";

/** What the model needs of a core a document built: the system whose slot it took, and the seeds it booted from. */
interface BuiltCore {
  replaceId?: number;
  stateBytes?: Uint8Array;
  sramBytes?: Uint8Array;
}

// saveWorkingSong polls on the UI timer, which nothing pumps here: its first, synchronous look decides.
(globalThis as any).__rp_timersPumped = false;

// The host's clock is the model's: carries and exports key windows on Date.now, and a fuzzer that ran in
// real time would cross them at random. The real one stays for the wall-clock bounds.
const realNow = Date.now.bind(Date);
let vclock = 1_000_000;
Date.now = () => vclock;

const CART = 32; // the battery's bytes
const NAMES = ["", "A", "B"];
const MAXDIR = 4; // four slots
const NOTE = 15;
const EDITED = 10;
const GATE = 1;
const ROMS = ["/roms/trackfix.rpfix", "/roms/trackfix-b.rpfix"];
const TITLES = ["TRAKFIX1", "TRAKFIX2"];
const SAVS = ["/roms/trackfix.sav", "/roms/trackfix-2.sav"];

// --- songs, as the model sees them ---------------------------------------------------------------------

interface Song {
  tag: number; // the note's pattern, 1 to 3 (note 60 + tag - 1); 0 is the boot's blank song
  name: string;
  groove?: boolean; // bit 7 of the note byte: what the cart's playback rewrites (the second run's drift op)
}
interface Truth extends Song {
  edited: boolean; // the user has unsaved work in it
}
const BLANK: Song = { tag: 0, name: "" };
const key = (s: Song): string => `${s.tag}${s.name || "_"}${s.groove ? "~" : ""}`;
const same = (a: Song, b: Song): boolean => key(a) === key(b);
const contentOf = (s: Song): Song => ({ tag: s.tag, name: s.name, ...(s.groove ? { groove: true } : {}) });
const noteOf = (tag: number): number => (tag ? 59 + tag : 0);
const tagOfNote = (note: number): number => (note ? note - 59 : 0);
const slotOf = (s: Song): TfSlot => ({
  name: s.name,
  note: noteOf(s.tag),
  ...(s.groove ? { groove: true as const } : {}),
});
const songOfSlot = (s: TfSlot): Song => ({
  tag: tagOfNote(s.note),
  name: s.name,
  ...(s.groove ? { groove: true } : {}),
});
const songOfImage = (img: WorkingSongImage): Song => {
  let name = "";
  for (let i = 0; i < 4 && img.name[i] !== 0; i++) name += String.fromCharCode(img.name[i]);
  return {
    tag: tagOfNote(img.block[0] & 0x7f),
    name: name.replace(/ +$/, ""),
    ...((img.block[0] & 0x80) !== 0 ? { groove: true } : {}),
  };
};

// --- work RAM and the battery ---------------------------------------------------------------------------

interface Ram {
  song: Song;
  edited: boolean;
  booted: boolean;
  playing: boolean; // the play gate: the cart's play toggle, which writes no song and no battery
}
function encodeRam(r: Ram): Uint8Array {
  const ram = trackfixRam({
    booted: r.booted,
    edited: r.edited,
    name: r.song.name,
    note: noteOf(r.song.tag),
    groove: r.song.groove,
  });
  ram[GATE] = r.playing ? 1 : 0;
  return ram;
}
function decodeRam(ram: Uint8Array): Ram {
  let name = "";
  for (let i = 0; i < 4 && ram[11 + i] !== 0; i++) name += String.fromCharCode(ram[11 + i]);
  return {
    song: {
      tag: tagOfNote(ram[NOTE] & 0x7f),
      name: name.replace(/ +$/, ""),
      ...((ram[NOTE] & 0x80) !== 0 ? { groove: true } : {}),
    },
    edited: ram[EDITED] !== 0,
    booted: ram[9] === 1,
    playing: ram[GATE] !== 0,
  };
}
/** The cart a boot leaves: the blank song, unedited, the latch up. */
function bootRam(): Uint8Array {
  return encodeRam({ song: BLANK, edited: false, booted: true, playing: false });
}

interface Dir {
  songs: Song[];
}
function decodeDir(sram: Uint8Array): Dir {
  return { songs: decodeSlots(sram).flatMap((s) => (s ? [songOfSlot(s)] : [])) };
}
/** A battery holding `songs` (dense, at most four), keeping the host's tracked-slot byte of `base` when it has one. */
function encodeDir(songs: Song[], base?: Uint8Array): Uint8Array {
  const tracked = base && base.length === CART && base[25] < 4 ? base[25] : null;
  return packSongs(songs.map(slotOf), tracked, base);
}

// --- the PRNG -------------------------------------------------------------------------------------------

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- steps ----------------------------------------------------------------------------------------------

const WEIGHTS: [string, number][] = [
  // the cart's own screens
  ["edit", 6], ["name", 2], ["undo", 2], ["play", 2],
  ["csave", 4], ["cload", 4], ["cnew", 1], ["cclear", 1], ["crename", 1],
  // time passing: an audio block, a UI frame, or the user waiting for the cart to finish
  ["block", 10], ["frame", 10], ["settle", 2],
  // the host
  ["hsave", 4], ["hload", 3], ["hname", 2], ["hdel", 1], ["hmove", 1], ["hadd", 1], ["hrepl", 1],
  ["hlsram", 1], ["hlstate", 1], ["hsstate", 1], ["hnsram", 1], ["hreset", 2], ["hreload", 1], ["hlayout", 1],
  ["hswap", 1], ["export", 2], ["focus", 2], ["prompt", 1],
];
// The second run's weights: the same ops, plus the cart's playback rewriting the groove and its battery routine.
// Drift is weighted high: one that matters needs two of them around an in-cart save, and at 2 or 6 a 300-sequence long
// run never built one with isPlaybackDrift dead (at 12 it did; the pinned sequences below hold it in every run).
const WEIGHTS_EXTRA: [string, number][] = [...WEIGHTS, ["drift", 12], ["cbusy", 1]];
interface Step {
  k: string;
  i: number; // which instance
  a: number;
  b: number;
  c: number;
}
function gen(r: () => number, n: number, weights: [string, number][] = WEIGHTS): Step[] {
  const total = weights.reduce((t, [, w]) => t + w, 0);
  const out: Step[] = [];
  for (let s = 0; s < n; s++) {
    let x = r() * total;
    let k = weights[0][0];
    for (const [kind, w] of weights) {
      if ((x -= w) < 0) {
        k = kind;
        break;
      }
    }
    const n1 = Math.floor(r() * 1000);
    const n2 = Math.floor(r() * 1000);
    const n3 = Math.floor(r() * 1000);
    out.push({ k, i: Math.floor(r() * 2), a: n1, b: n2, c: n3 });
  }
  return out;
}

class Violation extends Error {
  constructor(
    public inv: string,
    msg: string,
  ) {
    super(`${inv}: ${msg}`);
  }
}
class ModelError extends Error {}

// --- the world -------------------------------------------------------------------------------------------

/** One cart's micro-op: what the cart does on one audio block of a routine that spans several. `abort` is
 *  the bookkeeping when the core dies with it still pending. */
interface Op {
  label: string;
  run: () => void;
  abort?: () => void;
}
/** A published savestate: the machine at one moment, plus what the model knew then. */
interface Snap {
  ram: Uint8Array;
  sram: Uint8Array;
  uids: number[];
  origin: number | null;
  originContent: Song | null;
  lineage: number[];
  truth: Truth | null; // null: published inside a boot window, holding the blank cart
  lostWork: boolean; // the user's unsaved song was in a carry, not in this savestate
  booting: number;
}
interface Inst {
  k: number;
  id: number;
  rom: string;
  uids: number[]; // one per battery row, aligned with the packed directory
  origin: number | null; // the row the working song was loaded from or last saved into
  originContent: Song | null;
  // Every row this song was loaded from or saved into since it last became a different song: its own
  // earlier versions, which a Save writing back over loses nothing the user did not replace themselves.
  lineage: number[];
  truth: Truth;
  booting: number; // audio blocks until the cart's boot latch goes up
  ops: Op[];
  published: Snap | null;
  lastPublish: number;
  restoredFrom: Snap | null;
  // a host load not yet landed
  revert: { truth: Truth; origin: number | null; originContent: Song | null; lineage: number[] } | null;
  restoring: number;
  waiting: number;
}
interface Req {
  index?: number;
  name?: string;
  systemId?: number;
  confirmed: boolean; // the user agreed to lose unsaved work (the request itself may say more)
  from: number; // the instance it was aimed at
}

/** Findings that are not invariant breaks, counted for the report. */
type Notes = Record<string, number>;

class World {
  be = new MockBackend("/cfg");
  project = new ProjectStore(this.be, new RecentStore(this.be), buildAppRegistry());
  systems = this.project.systems;
  insts: Inst[] = [];
  queue: [number, number, Uint8Array][] = []; // host writeRam, waiting for the audio thread
  ramWrites: number[] = [];
  sramVer = new Map<number, number>();
  dirCache = new Map<string, Dir>();
  registry: Snap[] = [];
  states: string[] = [];
  savFiles: string[] = [];
  songFiles: string[] = [];
  importQueue: number[] = [];
  req: Req | null = null;
  uidN = 0;
  fileN = 0;
  r: () => number;
  trace?: string[];
  notes: Notes;
  stall: number;

  constructor(seed: number, notes: Notes, stall: number, trace?: string[]) {
    this.r = rng(seed);
    this.notes = notes;
    this.stall = stall;
    this.trace = trace;
    vclock = 1_000_000;
    const be = this.be;
    // The audio thread: host writeRam lands only when a block runs (see block()).
    be.writeRam = (id, off, bytes) => {
      this.queue.push([id, off, bytes.slice()]);
      this.ramWrites.push(id);
      return true;
    };
    const realSetSram = be.setSram.bind(be);
    be.setSram = (id, bytes) => {
      realSetSram(id, bytes);
      this.sramVer.set(id, (this.sramVer.get(id) ?? 0) + 1);
    };
    // SRAM writes are never deferred: the mock applies the compare-and-swap synchronously.
    const realWriteSram = be.writeSram.bind(be);
    be.writeSram = (id, off, bytes, expect) => {
      const ok = realWriteSram(id, off, bytes, expect);
      this.sramVer.set(id, (this.sramVer.get(id) ?? 0) + 1);
      return ok;
    };
    // A core is built for each system a published document places that the last one did not; one that takes the
    // slot of a system the document drops replaces it (an in-place rebuild, swap or replace keeps the slot).
    const realSetGraph = be.setGraph.bind(be);
    let liveSlots: number[] = [];
    be.setGraph = (request) => {
      const result = realSetGraph(request);
      if (!result.ok) return result;
      const before = liveSlots;
      liveSlots = [...request.slots];
      request.slots.forEach((id, i) => {
        if (before.includes(id)) return;
        const prev = before[i];
        const boot = be.bootOf(id);
        this.onConstruct(
          {
            replaceId: prev !== undefined && !request.slots.includes(prev) ? prev : undefined,
            stateBytes: boot?.stateBytes,
            sramBytes: boot?.sramBytes,
          },
          id,
        );
      });
      return result;
    };
    // A savestate is the snapshot the core last PUBLISHED (every 0.5 s), frozen when it is read.
    be.readState = (id) => {
      const inst = this.insts.find((x) => x.id === id);
      if (!inst?.published) return null;
      this.registry.push({ ...inst.published, ram: inst.published.ram.slice(), sram: inst.published.sram.slice() });
      const n = this.registry.length - 1;
      return Uint8Array.of(0x46, 0x5a, n & 0xff, n >> 8);
    };
  }

  log(s: string): void {
    this.trace?.push(s);
  }
  note(k: string): void {
    this.notes[k] = (this.notes[k] ?? 0) + 1;
  }
  pick<T>(xs: T[], n: number): T {
    return xs[n % xs.length];
  }

  // --- setup ----------------------------------------------------------------------------------------------

  setup(a: number): void {
    const r0 = rng(a * 7 + 13);
    ROMS.forEach((rom, i) => this.be.seed(rom, trackfixRom(TITLES[i])));
    const randomDir = (): Dir => {
      const n = 1 + Math.floor(r0() * 3);
      const songs: Song[] = [];
      for (let s = 0; s < n; s++) songs.push({ tag: 1 + Math.floor(r0() * 3), name: NAMES[Math.floor(r0() * 3)] });
      return { songs };
    };
    for (let k = 0; k < 2; k++) {
      const id = this.systems.addSystem(ROMS[0])!;
      const d = randomDir();
      const sram = encodeDir(d.songs);
      this.be.setSram(id, sram);
      this.be.seed(SAVS[k], sram);
      const loaded = r0() < 0.7;
      const song = loaded ? d.songs[0] : BLANK;
      const uids = d.songs.map(() => ++this.uidN);
      const inst: Inst = {
        k,
        id,
        rom: ROMS[0],
        uids,
        origin: loaded ? uids[0] : null,
        lineage: loaded ? [uids[0]] : [],
        originContent: loaded ? { ...song } : null,
        truth: { ...song, edited: false },
        booting: 0,
        ops: [],
        published: null,
        lastPublish: vclock,
        restoredFrom: null,
        revert: null,
        restoring: 0,
        waiting: 0,
      };
      this.be.setRam(id, encodeRam({ song, edited: false, booted: true, playing: false }));
      this.insts.push(inst);
      this.publish(inst);
    }
    // Files the host rows can pick: three batteries for Load SRAM, three songs for Add / Replace.
    for (let f = 0; f < 3; f++) {
      const d = randomDir();
      const p = `/savs/f${f}.sav`;
      this.be.seed(p, encodeDir(d.songs));
      this.savFiles.push(p);
      const s = `/songs/${NAMES[f] || "S"}${f}.tfsong`;
      this.be.seed(s, encodeSongFile({ name: NAMES[f], note: noteOf(1 + f) }));
      this.songFiles.push(s);
    }
    this.project.save("/proj/p.rplg");
  }

  // --- the model's view ------------------------------------------------------------------------------------

  dir(inst: Inst): Dir {
    const k = `${inst.id}:${this.sramVer.get(inst.id) ?? 0}`;
    let d = this.dirCache.get(k);
    if (!d) {
      d = decodeDir(this.be.readSram(inst.id)!);
      if (this.dirCache.size > 64) this.dirCache.clear();
      this.dirCache.set(k, d);
    }
    return d;
  }
  ram(inst: Inst): Ram {
    return decodeRam(this.be.readRam(inst.id)!);
  }
  setRam(inst: Inst, f: (r: Ram) => void): void {
    const r = this.ram(inst);
    f(r);
    this.be.setRam(inst.id, encodeRam(r));
  }
  sys(inst: Inst) {
    const s = this.systems.systems().find((e) => e.id === inst.id);
    if (!s) throw new ModelError(`instance ${inst.k} (id ${inst.id}) is not in the store`);
    return s;
  }
  queued(inst: Inst): boolean {
    return this.queue.some((q) => q[0] === inst.id);
  }
  inBattery(d: Dir, s: Song): boolean {
    return d.songs.some((x) => same(x, s));
  }
  /** Unsaved work: edited, and the song is in no slot. The boot's blank song is no work, saved or not. */
  atRisk(inst: Inst): boolean {
    const t = inst.truth;
    if (!t.edited) return false;
    return !same(t, BLANK) && !this.inBattery(this.dir(inst), t);
  }
  quiescent(inst: Inst): boolean {
    return inst.booting === 0 && inst.ops.length === 0 && !this.queued(inst) && !this.systems.isRestoringSong(inst.id);
  }
  desc(inst: Inst): string {
    const t = inst.truth;
    const rm = this.be.readRam(inst.id) ? this.ram(inst) : null;
    const carry = this.systems.pendingCarry(inst.id);
    return (
      `[${inst.k}] truth=${key(t)}${t.edited ? "*" : ""} ` +
      `ram=${rm ? key(rm.song) + (rm.edited ? "*" : "") + (rm.booted ? "" : "(boot)") : "-"}` +
      `${carry ? " carry=" + key(songOfImage(carry)) + (carry.edited ? "*" : "") : ""} ` +
      `dir=${this.dir(inst).songs.map(key).join(",")}` +
      ` origin=${inst.uids.indexOf(inst.origin ?? -1)} slot=${this.sys(inst).workingSlot?.index ?? "-"}` +
      `${inst.ops.length ? " ops=" + inst.ops.map((o) => o.label).join("/") : ""}`
    );
  }

  // --- the core ------------------------------------------------------------------------------------------

  publish(inst: Inst): void {
    // Inside a boot window the savestate holds the booting cart, not the user's song (which is in a carry).
    const rm = inst.booting > 0 ? null : decodeRam(this.be.readRam(inst.id)!);
    const boot = !rm || !rm.booted || (this.systems.isRestoringSong(inst.id) && !same(rm.song, inst.truth));
    inst.published = {
      ram: this.be.readRam(inst.id)!,
      sram: this.be.readSram(inst.id)!,
      uids: [...inst.uids],
      origin: inst.origin,
      originContent: inst.originContent,
      lineage: [...inst.lineage],
      truth: boot ? null : { ...inst.truth },
      lostWork: boot && this.atRisk(inst),
      booting: inst.booting,
    };
    inst.lastPublish = vclock;
  }

  /** A core was built for one of the instances: the old one's pending routines die with it, and the new
   *  one starts from its seed - a savestate, or a battery and a boot. */
  onConstruct(spec: BuiltCore, id: number): void {
    const inst =
      spec.replaceId !== undefined
        ? this.insts.find((x) => x.id === spec.replaceId)
        : this.importQueue.length
          ? this.insts[this.importQueue.shift()!]
          : undefined;
    if (!inst) return; // the initial addSystem: setup seeds it
    this.abortOps(inst);
    this.queue = this.queue.filter((q) => q[0] !== inst.id); // native drops writes for a dead core
    inst.id = id;
    inst.restoredFrom = null;
    inst.restoring = 0;
    inst.waiting = 0;
    if (spec.stateBytes) {
      const snap = this.registry[spec.stateBytes[2] | (spec.stateBytes[3] << 8)];
      if (!snap) throw new ModelError("savestate not in the registry");
      this.be.setSram(id, snap.sram.slice());
      this.be.setRam(id, snap.ram.slice());
      inst.booting = snap.booting;
      inst.restoredFrom = snap;
      inst.published = { ...snap };
      inst.lastPublish = vclock;
      return;
    } else {
      const s = new Uint8Array(CART);
      if (spec.sramBytes) s.set(spec.sramBytes.subarray(0, CART));
      this.be.setSram(id, s);
      this.be.setRam(id, trackfixRam({ booted: false }));
      inst.booting = 1 + Math.floor(this.r() * 3);
    }
    this.publish(inst);
  }

  /** The core died: routines still running never finish, and what work RAM held is what there is. */
  abortOps(inst: Inst): void {
    const pendingLoad = inst.revert && this.queued(inst);
    if (!inst.ops.length && !pendingLoad) return;
    for (const op of inst.ops) op.abort?.();
    if (inst.ops.length) {
      const rm = this.ram(inst);
      if (rm.booted) inst.truth = { ...rm.song, edited: rm.edited };
      this.log(`    (aborted ${inst.ops.map((o) => o.label).join("/")})`);
      this.note("abort-mid-routine");
    }
    // A host load whose writes never reached the core is still the song: the host stands the LOADED song
    // in for the cart's until they land (SystemsStore.expectSong), so a reboot carries it and the user's
    // confirmed Load is what they get back. (The truth already says so; nothing to revert.)
    if (pendingLoad) this.note("abort-host-load");
    inst.ops = [];
    inst.revert = null;
  }

  /** One audio block: host writes land, then every cart runs one step of whatever it is doing. */
  block(): void {
    vclock += 3;
    const live = new Set(this.insts.map((x) => x.id));
    for (const [id, off, bytes] of this.queue.splice(0)) {
      if (!live.has(id)) continue;
      const ram = this.be.readRam(id)!;
      if (off + bytes.length <= ram.length) {
        ram.set(bytes, off);
        this.be.setRam(id, ram);
      }
    }
    for (const inst of this.insts) {
      inst.revert = null;
      if (inst.booting > 0) {
        if (--inst.booting === 0) this.be.setRam(inst.id, bootRam());
      } else if (inst.ops.length) inst.ops.shift()!.run();
      if (vclock - inst.lastPublish >= 500 && inst.ops.length === 0) this.publish(inst);
    }
  }

  /** One UI frame, in the order the app runs it (useProjectModals). */
  frame(): void {
    vclock += 16;
    if (this.project.hasSongRequest()) this.settleRequest("frame");
    if (this.systems.hasCarries()) this.systems.settleCarries();
    this.systems.observeWorkingSongs();
    for (const inst of this.insts) {
      if (inst.booting === 0 && this.systems.isRestoringSong(inst.id)) {
        if (++inst.restoring > 400)
          throw new Violation("INV6-wedged",
            `instance ${inst.k} still restoring after ${inst.restoring} frames with its cart up`);
      } else inst.restoring = 0;
    }
  }

  /** The user waits for this cart to finish what it is doing (and to boot) before pressing anything - and a
   *  parked song request settles in the frames that pass meanwhile. */
  settleCart(inst: Inst): void {
    const busy = (): boolean =>
      inst.booting > 0 ||
      inst.ops.length > 0 ||
      this.queued(inst) ||
      this.systems.isRestoringSong(inst.id) ||
      this.project.hasSongRequest();
    for (let n = 0; busy(); n++) {
      if (n > 600) throw new Violation("INV6-wedged", `instance ${inst.k} never settled: ${this.desc(inst)}`);
      this.block();
      this.frame();
    }
    this.frame();
    this.block();
    vclock += 200; // a human between keypresses
  }

  hostTurn(s: Step): void {
    if (this.stall && s.c % this.stall === 0) {
      this.log("    (audio stalled)");
      return;
    }
    this.block();
  }

  // --- the parked song request -------------------------------------------------------------------------------

  settleRequest(where: string): void {
    const req = this.req;
    const before = this.ramWrites.length;
    const r = this.project.settleSong();
    const wrote = this.ramWrites.slice(before);
    if (r === "waiting") {
      const tgt = req ? this.requestTarget(req) : undefined;
      if (tgt && tgt.booting === 0 && !this.systems.isRestoringSong(tgt.id) && ++tgt.waiting > 400)
        throw new Violation("INV6-request-wedged", `a song request waited ${tgt.waiting} frames on a cart that is up`);
      return;
    }
    if (typeof r === "object") {
      // The discard prompt. Agree or decline at random.
      if (this.r() < 0.5) {
        this.project.confirmSong();
        if (req) req.confirmed = true;
        this.log(`    ${where}: settle asked to discard - confirmed`);
      } else {
        this.project.cancelSong();
        this.req = null;
        this.log(`    ${where}: settle asked to discard - cancelled`);
      }
      return;
    }
    this.req = null;
    if (!req || r !== "loaded" || !wrote.length) {
      this.log(`    ${where}: settle -> ${r}${r === "loaded" ? " (no-op)" : ""}`);
      return;
    }
    const inst = this.insts.find((x) => x.id === wrote[0]);
    if (!inst || wrote.some((id) => id !== wrote[0]))
      throw new Violation("INV5-isolation", `a song request wrote into ${wrote.join(",")}`);
    const want = this.requestTarget(req);
    if (want !== inst)
      throw new Violation("INV5-isolation",
        `a song request aimed at instance ${want?.k} loaded into instance ${inst.k}`);
    if (want.k !== req.from) this.note("name-request-followed-focus");
    if (this.atRisk(inst) && !req.confirmed)
      throw new Violation(
        "INV1-unguarded",
        `${where}: a song request loaded over unsaved ${key(inst.truth)} without asking`,
      );
    const d = this.dir(inst);
    const row = req.index !== undefined ? req.index : d.songs.findIndex((s) => s.name === req.name);
    const song = d.songs[row];
    if (!song) throw new ModelError(`loaded row ${row} is not in the battery`);
    inst.revert = { truth: inst.truth, origin: inst.origin, originContent: inst.originContent, lineage: inst.lineage };
    inst.truth = { ...song, edited: false };
    inst.origin = inst.uids[row];
    inst.originContent = { ...song };
    inst.lineage = [inst.uids[row]];
    this.log(`    ${where}: settle loaded row ${row} ${key(song)} into [${inst.k}]`);
  }
  requestTarget(req: Req): Inst | undefined {
    const id = req.systemId !== undefined ? this.systems.currentId(req.systemId) : this.systems.primary()?.id;
    return this.insts.find((x) => x.id === id);
  }

  // --- host Save ---------------------------------------------------------------------------------------------

  async hostSave(inst: Inst, why: string): Promise<string> {
    const pre = this.dir(inst).songs.map((s, i) => ({ ...s, uid: inst.uids[i] }));
    const img = this.systems.workingSongImage(inst.id);
    const saving = img ? songOfImage(img) : null;
    const risk = this.atRisk(inst);
    const t = inst.truth;
    // The cart mid-way through a battery routine: Save waits for it, and with no timer pumped here it refuses at once.
    const busyBefore = isBusy(this.be.readSram(inst.id)!);
    const sramBefore = this.be.readSram(inst.id)!.slice();
    const r = await saveWorkingSong(this.be, this.systems, this.sys(inst));
    const out = `${why} -> ${JSON.stringify(r)}`;
    if (busyBefore) {
      if (r.kind !== "refused" || r.reason !== "busy")
        throw new Violation("INV3-busy", `Save answered ${JSON.stringify(r)} while the cart was in a battery routine`);
      const after = this.be.readSram(inst.id)!;
      if (after.length !== sramBefore.length || after.some((v, i) => v !== sramBefore[i]))
        throw new Violation("INV3-busy", "Save wrote the battery while the cart was in a battery routine");
      return out;
    }
    const isTruth = !!saving && same(saving, t);
    if (r.kind === "clean") {
      if (risk && isTruth)
        throw new Violation("INV3-clean", `Save said clean, but ${key(t)} is unsaved and in no slot`);
      return out;
    }
    if (r.kind !== "saved") return out;
    if (!saving) throw new ModelError("saved with no image");
    const post = this.dir(inst).songs;
    if (!isTruth) this.note("save-of-non-truth");
    if (r.replaced) {
      if (post.length !== pre.length)
        throw new Violation("INV2-shape", `a write-back changed the song count ${pre.length} -> ${post.length}`);
      for (let i = 0; i < pre.length; i++) if (i !== r.index && !same(pre[i], post[i]))
        throw new Violation("INV2-other", `a write-back to ${r.index} changed slot ${i}`);
      const victim = pre[r.index];
      const ok =
        victim.uid === inst.origin ||
        inst.lineage.includes(victim.uid) ||
        // An identical twin of what the user loaded: the song's own previous version, wherever it sits.
        (!!inst.originContent && same(victim, inst.originContent)) ||
        same(victim, saving) ||
        post.some((p, i) => i !== r.index && same(p, victim)) ||
        // The empty default song: nothing in it to lose.
        victim.tag === BLANK.tag;
      if (!ok)
        throw new Violation(
          "INV2-clobber",
          `Save wrote ${key(saving)} over slot ${r.index} ${key(victim)}, which is not where the song came from ` +
            `(origin slot ${inst.uids.indexOf(inst.origin ?? -1)}) and exists nowhere else`,
        );
      if (!same(post[r.index], saving))
        throw new Violation("INV3-content", `slot ${r.index} holds ${key(post[r.index])}, not ${key(saving)}`);
      if (!same(victim, saving)) inst.uids[r.index] = ++this.uidN;
    } else {
      if (post.length !== pre.length + 1)
        throw new Violation("INV2-shape", `an append changed the song count ${pre.length} -> ${post.length}`);
      for (let i = 0; i < pre.length; i++) if (!same(pre[i], post[i]))
        throw new Violation("INV2-other", `an append changed slot ${i}`);
      if (!same(post[pre.length], saving))
        throw new Violation("INV3-content", `the appended slot holds ${key(post[pre.length])}, not ${key(saving)}`);
      inst.uids.push(++this.uidN);
    }
    if (isTruth) {
      inst.truth = { ...t, edited: false };
      inst.origin = inst.uids[r.index];
      inst.originContent = contentOf(t);
      inst.lineage.push(inst.origin);
      if (this.atRisk(inst)) throw new Violation("INV3-content", `after Save the song is still unsaved`);
    }
    return out;
  }

  // --- the guard every destructive host row asks ------------------------------------------------------------

  /** True when the op should go ahead: nothing was at risk, or the guard asked and the user agreed. */
  guarded(inst: Inst, what: string, guard: boolean, s: Step): boolean {
    if (this.atRisk(inst) && !guard)
      throw new Violation("INV1-unguarded", `${what} would destroy unsaved ${key(inst.truth)} and did not ask`);
    if (guard && (s.c >> 4) % 2 === 0) {
      this.log(`    ${what}: guard asked - declined`);
      return false;
    }
    return true;
  }

  /** A cold boot from the host (a Songs-menu row, Load SRAM, New SRAM): the working song is the blank one
   *  the cart boots into, and nothing tracks it. */
  coldBooted(inst: Inst, uids: number[]): void {
    inst.truth = { ...BLANK, edited: false };
    inst.origin = null;
    inst.originContent = null;
    inst.lineage = [];
    inst.uids = uids;
    this.publish(inst);
  }

  /** Reset, reload, layout rebuild, Swap ROM: the song is carried across the reboot. */
  rebooted(inst: Inst): void {
    // A song byte-identical to a saved one lands clean (an edited one is carried clean), and the watcher
    // then tracks that slot - by design: nothing tells an identical twin from the original. The model
    // follows it, as if the user had loaded the twin.
    const at = this.dir(inst).songs.findIndex((x) => same(x, inst.truth));
    if (at >= 0) {
      if (inst.truth.edited) this.note("carried-identical-as-clean");
      inst.truth = { ...inst.truth, edited: false };
      const held = inst.origin === null ? -1 : inst.uids.indexOf(inst.origin);
      if (held < 0 || !same(this.dir(inst).songs[held], inst.truth)) {
        inst.origin = inst.uids[at];
        inst.originContent = contentOf(inst.truth);
        inst.lineage.push(inst.origin);
      }
    }
  }

  // --- run one step ------------------------------------------------------------------------------------------

  async step(s: Step): Promise<string> {
    const inst = this.insts[s.i];
    const host = s.k.startsWith("h");
    // Between two UI-thread actions the audio thread normally runs; `stall` leaves it stopped.
    if (host && s.k !== "hsstate") this.hostTurn(s);
    // Known bug: a reboot inside an in-cart LOAD, before its flag clears. FUZZ_KNOWN lets the load finish.
    // And a reboot before a stalled host load lands (FUZZ_KNOWN runs the block).
    if (KNOWN && ["hreset", "hreload", "hlayout", "hswap"].includes(s.k)) {
      for (let n = 0; (inst.ops.length || this.queued(inst)) && n < 20; n++) this.block();
    }
    // A Recent row is aimed at the primary instance, whichever that is; every other row at its own.
    const aimed = s.k === "hname" ? (this.insts.find((x) => x.id === this.systems.primary()?.id) ?? inst) : inst;
    const bystander = this.insts[1 - aimed.k];
    const before = host ? this.isolationSnapshot(bystander) : null;
    const d = await this.doStep(s, inst);
    if (before) this.isolationCheck(bystander, before, d);
    return d;
  }

  isolationSnapshot(o: Inst) {
    return {
      id: o.id,
      sram: this.be.readSram(o.id)!,
      ram: this.be.readRam(o.id)!,
      queued: this.queue.filter((q) => q[0] === o.id).length,
      slot: JSON.stringify(this.systems.systems().find((e) => e.id === o.id)?.workingSlot ?? null),
      carry: JSON.stringify(this.systems.pendingCarry(o.id)?.edited ?? null),
    };
  }
  isolationCheck(o: Inst, b: ReturnType<World["isolationSnapshot"]>, what: string): void {
    const eq = (x: Uint8Array, y: Uint8Array) => x.length === y.length && x.every((v, i) => v === y[i]);
    const a = this.isolationSnapshot(o);
    const diff =
      a.id !== b.id ? "its core"
      : !eq(a.sram, b.sram) ? "its battery"
      : !eq(a.ram, b.ram) ? "its work RAM"
      : a.queued !== b.queued ? "its queued writes"
      : a.slot !== b.slot ? "its tracked slot"
      : a.carry !== b.carry ? "its carry"
      : "";
    if (diff)
      throw new Violation("INV5-isolation", `${what} (aimed at the other instance) changed instance ${o.k}'s ${diff}`);
  }

  async doStep(s: Step, inst: Inst): Promise<string> {
    const { be, systems } = this;
    switch (s.k) {
      // --- the cart's own screens ---
      case "edit":
      case "name":
      case "undo": {
        this.settleCart(inst);
        const t = inst.truth;
        let next: Song = contentOf(t);
        if (s.k === "edit") next = { ...next, tag: 1 + (s.a % 3), groove: false };
        else if (s.k === "name") {
          // A name with no song is nothing the cart keeps: the blank song has no name.
          if (t.tag === 0) return "name (no song)";
          next = { ...next, name: this.pick(NAMES, s.a) };
        } else {
          if (!inst.originContent) return "undo (nothing loaded)";
          next = { ...inst.originContent };
        }
        this.setRam(inst, (r) => {
          r.song = next;
          r.edited = true;
        });
        inst.truth = { ...next, edited: true };
        return `${s.k} [${inst.k}] -> ${key(next)}`;
      }
      case "play": {
        // The cart's play toggle: the gate flips, and nothing of the song or the battery moves (the core writes none
        // of it), so the host must neither prompt nor re-track for it.
        this.settleCart(inst);
        this.setRam(inst, (r) => (r.playing = !r.playing));
        return `play [${inst.k}]`;
      }
      case "drift": {
        // The cart's playback rewriting the song's groove (bit 7 of trackfix's note byte): only while it plays, and
        // never setting the edited flag, so unsaved work stays as it was and the song is the one it was.
        this.settleCart(inst);
        const t = inst.truth;
        if (t.tag === 0) return "drift (no song)"; // the blank song has no groove to rewrite
        const next: Song = { ...contentOf(t), groove: !t.groove };
        this.setRam(inst, (r) => {
          r.song = next;
          r.playing = true;
        });
        inst.truth = { ...next, edited: t.edited };
        return `drift [${inst.k}] -> ${key(next)}`;
      }
      case "cbusy": {
        // The cart in a battery routine of its own (smsggdj's FILES SAVE frees the old copy before it writes the new
        // one): trackfix's busy byte is up for a few blocks, then down, and no other battery byte moves. A host Save in
        // that window must refuse (`busy`) and write nothing (hostSave checks it).
        this.settleCart(inst);
        const sram = be.readSram(inst.id)!;
        if (!isBusy(withBusy(sram, true))) return "cbusy (no directory)"; // a battery with no magic has no routine
        be.setSram(inst.id, withBusy(sram, true));
        const ops: Op[] = [];
        for (let n = 1 + (s.a % 4); n > 0; n--) ops.push({ label: "busy", run: () => {} });
        ops.push({
          label: "done",
          run: () => {
            const now = be.readSram(inst.id);
            if (now) be.setSram(inst.id, withBusy(now, false));
          },
        });
        inst.ops = ops;
        return `cbusy [${inst.k}] for ${ops.length - 1} blocks`;
      }
      case "csave": {
        this.settleCart(inst);
        const d = this.dir(inst);
        const rm = this.ram(inst);
        if (rm.song.tag === 0) return "csave (no song)"; // a blank song is no slot
        const room = d.songs.length < MAXDIR;
        const r = s.a % (d.songs.length + (room ? 1 : 0));
        const appending = r === d.songs.length;
        // The save takes the row's (inline-edited) name into the song before it saves.
        const name = !appending && s.b % 3 ? d.songs[r].name : this.pick(NAMES, s.b >> 2);
        const saved: Song = { ...rm.song, name };
        this.setRam(inst, (x) => (x.song = { ...x.song, name }));
        const uid = ++this.uidN;
        // One block writes the slot; the edited flag clears a few blocks later, once the cart is done.
        const songs = d.songs.slice();
        if (appending) {
          songs.push(saved);
          inst.uids.push(uid);
        } else {
          songs[r] = saved;
          inst.uids[r] = uid;
        }
        be.setSram(inst.id, encodeDir(songs, be.readSram(inst.id)!));
        const ops: Op[] = [];
        for (let n = (s.c >> 1) % 4; n > 0; n--) ops.push({ label: "busy", run: () => {} });
        ops.push({ label: "flag", run: () => this.setRam(inst, (x) => (x.edited = false)) });
        inst.ops = ops;
        inst.truth = { ...saved, edited: false };
        inst.origin = uid;
        inst.originContent = { ...saved };
        inst.lineage.push(uid);
        const target = appending ? " (append)" : ` over ${key(d.songs[r])}`;
        return `csave [${inst.k}] row ${r}${target} as ${key(saved)} ops=${ops.map((o) => o.label).join("/")}`;
      }
      case "cload": {
        this.settleCart(inst);
        const d = this.dir(inst);
        if (!d.songs.length) return "cload (no songs)";
        const r = s.a % d.songs.length;
        const src = d.songs[r];
        const mode = s.c % 2;
        const clear = (): void => this.setRam(inst, (x) => (x.edited = false));
        const ops: Op[] = [];
        // The cart writes the song it loads, then clears the flag - at once, or a few blocks later.
        this.setRam(inst, (x) => (x.song = { ...src }));
        if (mode === 0) clear();
        else {
          for (let n = (s.c >> 2) % 4; n > 0; n--) ops.push({ label: "busy", run: () => {} });
          ops.push({ label: "flag", run: clear });
        }
        inst.ops = ops;
        inst.truth = { ...src, edited: false };
        inst.origin = inst.uids[r];
        inst.originContent = { ...src };
        inst.lineage = [inst.uids[r]];
        return `cload [${inst.k}] row ${r} ${key(src)} mode ${mode}`;
      }
      case "cnew": {
        this.settleCart(inst);
        this.setRam(inst, (x) => {
          x.song = { ...BLANK };
          x.edited = false;
        });
        inst.truth = { ...BLANK, edited: false };
        inst.origin = null;
        inst.originContent = null;
        inst.lineage = [];
        return `cnew [${inst.k}]`;
      }
      case "cclear":
      case "crename": {
        this.settleCart(inst);
        const d = this.dir(inst);
        if (!d.songs.length) return `${s.k} (no songs)`;
        const r = s.a % d.songs.length;
        const songs = d.songs.slice();
        if (s.k === "cclear") {
          songs.splice(r, 1);
          if (inst.uids[r] === inst.origin) inst.origin = null;
          inst.uids.splice(r, 1);
        } else songs[r] = { ...songs[r], name: this.pick(NAMES, s.b) };
        be.setSram(inst.id, encodeDir(songs, be.readSram(inst.id)!));
        return `${s.k} [${inst.k}] row ${r}${s.k === "crename" ? ` -> "${songs[r].name}"` : ""}`;
      }

      // --- time ---
      case "block":
        this.block();
        return "block";
      case "frame":
        this.frame();
        return "frame";
      case "settle":
        for (const x of this.insts) this.settleCart(x);
        return "settle";

      // --- the host ---
      case "hsave": {
        return this.hostSave(inst, `hsave [${inst.k}]`);
      }
      case "hload": {
        const d = this.dir(inst);
        if (!d.songs.length) return "hload (no songs)";
        // No one drives the Songs menu inside the cart's own routine (milliseconds).
        if (inst.ops.length) return "hload (cart busy)";
        const idx = s.a % d.songs.length;
        const discards = songLoadWouldDiscard(systems, this.sys(inst));
        if (this.atRisk(inst) && !discards)
          throw new Violation("INV1-unguarded",
            `the Songs menu's Load would destroy unsaved ${key(inst.truth)} and did not ask`);
        let note = "";
        if (discards) {
          const choice = s.b % 3;
          if (choice === 0) return `hload [${inst.k}] row ${idx}: guard asked - declined`;
          if (choice === 2) {
            note = " " + (await this.hostSave(inst, "save-first"));
            // The menu loads after anything but a refusal.
            if (note.includes('"refused"')) return `hload [${inst.k}] row ${idx}:${note}, nothing loaded`;
          }
        }
        // `confirmed` here is the MODEL's: the user agreed to lose something. The request itself always
        // arrives confirmed, because the menu guarded it.
        this.req = { index: idx, systemId: inst.id, confirmed: discards, from: inst.k };
        this.project.requestSong({ index: idx, confirmed: true, systemId: inst.id });
        this.settleRequest("inline");
        return `hload [${inst.k}] row ${idx}${discards ? (s.b % 3 === 1 ? " (discard)" : " (save first)") : ""}${note}`;
      }
      case "hname": {
        const d = this.dir(inst);
        if (this.insts.some((x) => x.ops.length)) return "hname (cart busy)";
        const name = d.songs.length && s.a % 4 ? d.songs[s.a % d.songs.length].name : this.pick(NAMES, s.a);
        const primary = this.insts.find((x) => x.id === systems.primary()?.id);
        this.req = { name, confirmed: false, from: primary?.k ?? -1 };
        this.project.requestSong({ name, confirmed: false });
        this.settleRequest("inline");
        return `hname "${name}" (primary [${primary?.k}])`;
      }
      case "hdel":
      case "hmove":
      case "hadd":
      case "hrepl": {
        const d = this.dir(inst);
        const sys = this.sys(inst);
        const n = d.songs.length;
        let fn: (sav: Uint8Array) => Uint8Array | null;
        const songs = d.songs.slice();
        const uids = inst.uids.slice();
        let what: string = s.k;
        if (s.k === "hdel" || s.k === "hrepl" || s.k === "hmove") {
          if (!n) return `${s.k} (no songs)`;
        }
        const idx = n ? s.a % n : 0;
        if (s.k === "hdel") {
          fn = (sav) => tf.delete(sav, idx);
          songs.splice(idx, 1);
          uids.splice(idx, 1);
          what = `delete row ${idx}`;
        } else if (s.k === "hmove") {
          const to = s.b % 2 ? idx + 1 : idx - 1;
          if (to < 0 || to >= n) return "hmove (edge)";
          fn = (sav) => tf.reorder!(sav, idx, to);
          [songs[idx], songs[to]] = [songs[to], songs[idx]];
          [uids[idx], uids[to]] = [uids[to], uids[idx]];
          what = `move row ${idx} -> ${to}`;
        } else {
          // The Songs menu's Add and Replace read a .tfsong the user picked.
          const path = this.pick(this.songFiles, s.b);
          const slot = decodeSongFile(be.readFile(path)!)!;
          if (s.k === "hadd") {
            if (n >= MAXDIR) return "hadd (full)";
            fn = (sav) => packSongs([...decodeSlots(sav).flatMap((x) => (x ? [x] : [])), slot], null, sav);
            songs.push(songOfSlot(slot));
            uids.push(++this.uidN);
            what = `add ${key(songOfSlot(slot))}`;
          } else {
            fn = (sav) => writeSlot(sav, idx, slot);
            songs[idx] = songOfSlot(slot);
            uids[idx] = ++this.uidN;
            what = `replace row ${idx}`;
          }
        }
        if (!this.guarded(inst, `Songs menu ${what}`, savEditWouldDiscard(systems, sys), s)) return `${what}: declined`;
        const oldId = inst.id;
        if (!mutateLiveSav(be, systems, sys, fn)) {
          if (inst.id !== oldId) throw new ModelError("a refused edit rebooted the cart");
          return `${what}: refused`;
        }
        const got = this.dir(inst).songs;
        if (got.map(key).join(",") !== songs.map(key).join(","))
          throw new ModelError(`${what}: battery ${got.map(key).join(",")}, model ${songs.map(key).join(",")}`);
        this.coldBooted(inst, uids);
        return `${what} [${inst.k}] (cold boot)`;
      }
      case "hlsram":
      case "hnsram": {
        const sys = this.sys(inst);
        const what = s.k === "hlsram" ? "Load SRAM" : "New SRAM";
        if (!this.guarded(inst, what, savEditWouldDiscard(systems, sys), s)) return `${what}: declined`;
        if (s.k === "hlsram") {
          const p = this.pick(this.savFiles, s.a);
          if (systems.loadSram(inst.id, p) === null) throw new ModelError("loadSram failed");
          this.coldBooted(inst, this.dir(inst).songs.map(() => ++this.uidN));
          return `Load SRAM ${p} [${inst.k}]`;
        }
        const p = `/savs/new${this.fileN++}.sav`;
        if (systems.newSramAs(inst.id, p) === null) throw new ModelError("newSramAs failed");
        this.savFiles.push(p);
        this.coldBooted(inst, []);
        return `New SRAM [${inst.k}]`;
      }
      case "hsstate": {
        const p = `/states/s${this.fileN++}.ss0`;
        if (systems.saveState(inst.id, p)) this.states.push(p);
        return `Save State [${inst.k}] -> ${p}`;
      }
      case "hlstate": {
        if (!this.states.length) return "Load State (no states)";
        if (KNOWN && this.project.hasSongRequest()) return "Load State (skipped: known bug, a request survives it)";
        const p = this.pick(this.states, s.a);
        const guard = savEditWouldDiscard(systems, this.sys(inst));
        if (!this.guarded(inst, "Load State", guard, s)) return "Load State: declined";
        if (systems.loadState(inst.id, p) === null) throw new ModelError("loadState failed");
        this.restored(inst, inst.restoredFrom!, null);
        return `Load State ${p} [${inst.k}]`;
      }
      case "hreset":
      case "hreload":
      case "hlayout":
      case "hswap": {
        let what: string = s.k;
        if (s.k === "hreset") systems.reset(inst.id);
        else if (s.k === "hreload") systems.reloadSystem(inst.id);
        else if (s.k === "hlayout") {
          const role = this.sys(inst).roles.find((r) => r.kind === "consolefix");
          const cfg = role?.config as { layout?: string } | undefined;
          // A construct-time edit, which rebuilds the core as a reset does (it stands for the FM toggle).
          if (!systems.setRoleConfig(inst.id, "consolefix", { layout: cfg?.layout === "split" ? "mix" : "split" }))
            throw new ModelError("layout rebuild failed");
          what = "layout rebuild";
        } else {
          inst.rom = inst.rom === ROMS[0] ? ROMS[1] : ROMS[0];
          if (systems.swapRom(inst.id, inst.rom) === null) throw new ModelError("swapRom failed");
          what = `swap ROM -> ${inst.rom}`;
        }
        this.rebooted(inst);
        return `${what} [${inst.k}]`;
      }
      case "export":
        return this.exportImport(s);
      case "focus":
        systems.setFocus(inst.id);
        return `focus [${inst.k}]`;
      case "prompt": {
        // The close prompt: its gate (asked of every instance here, rather than after every step - it is the
        // costliest check, and implied by the per-instance guard the step checks do ask), and its rows.
        if (this.insts.some((x) => this.atRisk(x)) && !hasUnsavedChanges(be, this.project))
          throw new Violation("INV1-gate", "an instance has unsaved work, and hasUnsavedChanges is false");
        const items = unsavedChanges(be, this.project);
        for (const x of this.insts) {
          const listed = items.some((i) => i.kind === "song" && i.id === x.id);
          if (listed !== savEditWouldDiscard(systems, this.sys(x)))
            throw new Violation("INV1-prompt", `the close prompt and the guard disagree about instance ${x.k}`);
        }
        return `prompt (${items.map((i) => i.kind).join(",")})`;
      }
    }
    throw new ModelError(`unknown step ${s.k}`);
  }

  /** The model after a core came back from a savestate (Load State, or a project import). `blob` is the
   *  working song the export shipped beside it, which lands over the savestate's. */
  restored(
    inst: Inst,
    snap: Snap,
    blob: {
      song: Song;
      live: Truth;
      liveUids: number[];
      liveDir: Dir;
      liveOrigin: number | null;
      liveOriginContent: Song | null;
      liveLineage: number[];
    } | null,
  ): void {
    inst.uids = [...snap.uids];
    let d = decodeDir(snap.sram);
    if (blob) {
      // With a song blob the archive is ONE moment: the live song and the live battery (written over the
      // savestate's lagging one) - so the reopened cart is exactly the one that was saved.
      inst.uids = [...blob.liveUids];
      d = blob.liveDir;
      inst.truth = { ...blob.song, edited: blob.live.edited };
      inst.origin = blob.liveOrigin !== null && inst.uids.includes(blob.liveOrigin) ? blob.liveOrigin : null;
      inst.originContent = inst.origin !== null ? blob.liveOriginContent : null;
      // The row it came from may postdate the savestate; an identical row in it is the same song.
      const twin = d.songs.findIndex((x) => same(x, blob.song));
      if (inst.origin === null && twin >= 0) {
        inst.origin = inst.uids[twin];
        inst.originContent = { ...blob.song };
      }
      const own = inst.origin !== null ? [inst.origin] : [];
      inst.lineage = [...blob.liveLineage.filter((u) => inst.uids.includes(u)), ...own];
      return;
    }
    if (snap.lostWork) this.note("savestate-taken-in-boot-window");
    if (snap.truth) inst.truth = { ...snap.truth };
    else inst.truth = { ...BLANK, edited: false };
    inst.origin = snap.origin !== null && inst.uids.includes(snap.origin) ? snap.origin : null;
    inst.originContent = inst.origin !== null ? snap.originContent : null;
    inst.lineage = snap.lineage.filter((u) => inst.uids.includes(u));
    // A clean song identical to a saved one is tracked to it (the watcher cannot tell it from a load).
    const twin = d.songs.findIndex((x) => same(x, inst.truth));
    if (!inst.truth.edited && twin >= 0 && !(inst.originContent && same(inst.originContent, inst.truth))) {
      inst.origin = inst.uids[twin];
      inst.originContent = contentOf(inst.truth);
      inst.lineage.push(inst.origin);
    }
  }

  /** A DAW saving its session and reopening it: exportBytes, then loadBytes of the same bytes. */
  exportImport(s: Step): string {
    // A session save takes longer than a cart routine: let those finish (audio only, no UI).
    this.hostTurn(s);
    for (let n = 0; this.insts.some((x) => x.ops.length) && n < 20; n++) this.block();
    if (KNOWN && this.queue.length) this.block(); // known: a host load not yet landed (stalled audio)
    for (const x of this.insts) {
      // A host load still queued is shipped as the song (see abortOps): the truth stands.
      if (x.revert && this.queued(x)) this.note("export-before-host-load-landed");
    }
    if (KNOWN) for (const x of this.insts) this.publish(x);
    const live = this.insts.map((x) => ({
      truth: { ...x.truth },
      uids: [...x.uids],
      dir: this.dir(x),
      origin: x.origin,
      originContent: x.originContent,
      lineage: [...x.lineage],
      risk: this.atRisk(x),
    }));
    const zip = this.project.exportBytes();
    if (!zip) throw new ModelError("export failed");
    const entries = this.be.unzip(zip)!;
    this.importQueue = this.insts.map((x) => x.k);
    const out = this.project.loadBytes(zip);
    if (out.kind !== "loaded") throw new ModelError(`loadBytes: ${out.kind}`);
    this.req = null;
    const notes: string[] = [];
    for (const inst of this.insts) {
      const blobBytes = entries.find((e) => e.name === `systems/${inst.k}/song`)?.bytes;
      const img = blobBytes ? decodeWorkingSong(blobBytes) : null;
      const lv = live[inst.k];
      if (img) {
        const song = songOfImage(img);
        if (!same(song, lv.truth))
          throw new Violation("INV1-export",
            `the export shipped ${key(song)} for instance ${inst.k}, whose song is ${key(lv.truth)}`);
        this.restored(inst, inst.restoredFrom!, {
          song,
          live: lv.truth,
          liveUids: lv.uids,
          liveDir: lv.dir,
          liveOrigin: lv.origin,
          liveOriginContent: lv.originContent,
          liveLineage: lv.lineage,
        });
        notes.push(`[${inst.k}] song blob ${key(song)}${img.edited ? "*" : ""}`);
      } else {
        this.restored(inst, inst.restoredFrom!, null);
        if (lv.risk && !same(inst.truth, lv.truth)) this.note("export-lost-to-savestate-lag");
        notes.push(`[${inst.k}] savestate`);
      }
    }
    return `export/import (${notes.join("; ")})`;
  }

  // --- the invariants, after every step ---------------------------------------------------------------------

  check(where: string): void {
    for (const inst of this.insts) {
      const risk = this.atRisk(inst);
      const sys = this.sys(inst);
      if (risk) {
        if (!savEditWouldDiscard(this.systems, sys))
          throw new Violation(
            "INV1-silent",
            `${where}: instance ${inst.k}'s ${key(inst.truth)} is unsaved, and nothing says so`,
          );
      }
      if (inst.ops.length || this.queued(inst)) continue;
      const img = this.systems.workingSongImage(inst.id);
      if (!img) {
        if (risk)
          throw new Violation("INV1-lost",
            `${where}: instance ${inst.k}'s unsaved ${key(inst.truth)} is nowhere - not in RAM, not carried`);
        continue;
      }
      const song = songOfImage(img);
      if (!same(song, inst.truth))
        throw new Violation(
          "INV4-content",
          `${where}: instance ${inst.k} holds ${key(song)}, the user's song is ${key(inst.truth)}`,
        );
      if (!this.quiescent(inst)) continue;
      const rm = this.ram(inst);
      if (risk && !rm.edited)
        throw new Violation("INV4-flag", `${where}: instance ${inst.k}'s unsaved song reads clean on the cart`);
      if (!inst.truth.edited && rm.edited) {
        this.note("flag-stuck-unsaved");
        if (STRICT_FLAG)
          throw new Violation("FLAG-stuck", `${where}: instance ${inst.k} says UNSAVED for a saved song`);
      }
    }
  }
}

let STRICT_FLAG = false;
// FUZZ_KNOWN=1 steps around the bugs already found, to look for others (see the report at the bottom).
let KNOWN = false;

// --- running sequences ----------------------------------------------------------------------------------------

interface Outcome {
  inv: string | null;
  msg: string;
  steps: number;
}

async function run(steps: Step[], notes: Notes, stall: number, trace?: string[]): Promise<Outcome> {
  const w = new World(steps.length ? steps[0].a * 31 + steps[0].b : 1, notes, stall, trace);
  let n = 0;
  try {
    w.setup(steps.length ? steps[0].a : 1);
    trace?.push(`init: ${w.insts.map((x) => w.desc(x)).join("  ")}`);
    for (; n < steps.length; n++) {
      const d = await w.step(steps[n]);
      if (trace) trace.push(`${n}: ${d}  | ${w.insts.map((x) => w.desc(x)).join("  ")}`);
      w.check(`step ${n} (${steps[n].k})`);
    }
    for (const inst of w.insts) w.systems.removeSystem(inst.id);
    return { inv: null, msg: "", steps: n };
  } catch (e) {
    if (e instanceof Violation) return { inv: e.inv, msg: e.message, steps: n };
    if (e instanceof ModelError) return { inv: "MODEL", msg: e.message, steps: n };
    return { inv: "CRASH", msg: String((e as Error)?.stack ?? e).slice(0, 400), steps: n };
  }
}

async function shrink(steps: Step[], inv: string, stall: number): Promise<Step[]> {
  let cur = steps;
  const fails = async (cand: Step[]) => (await run(cand, {}, stall)).inv === inv;
  for (let changed = true; changed; ) {
    changed = false;
    for (let chunk = Math.max(1, cur.length >> 1); chunk >= 1; chunk >>= 1) {
      for (let i = 1; i + chunk <= cur.length; ) {
        const cand = [...cur.slice(0, i), ...cur.slice(i + chunk)];
        if (await fails(cand)) {
          cur = cand;
          changed = true;
        } else i++;
      }
    }
  }
  return cur;
}

const env = (globalThis as { tjs?: { env?: Record<string, string> } }).tjs?.env ?? {};
const ITER = Number(env.FUZZ_ITER ?? 0) || (env.FUZZ_REPLAY || env.FUZZ_SCAN || env.FUZZ_PERM ? 1 : 0);

// --- the permanent, bounded run ---------------------------------------------------------------------------------

// Fixed seeds, each run twice - audio running, and with the audio thread stalled before one host action in
// five - for 60 steps: deterministic. A seed that finds a real bug stays here commented out, with what it found,
// until the bug is fixed.
const SEEDS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const LEN = 60;
const STALLS = [0, 5];

if (!ITER) {
  test("the working song survives a randomized cart and host, across two instances", async () => {
    const notes: Notes = {};
    const started = realNow();
    let steps = 0;
    for (const seed of SEEDS) {
      for (const stall of STALLS) {
        const seq = gen(rng(seed + stall * 7777), LEN);
        const out = await run(seq, notes, stall);
        steps += out.steps;
        if (out.inv) {
          const trace: string[] = [];
          await run(seq, {}, stall, trace);
          throw new Error(`seed ${seed} stall ${stall}: ${out.msg}\n${trace.slice(-25).join("\n")}`);
        }
      }
    }
    console.log(`# ${steps} steps clean in ${realNow() - started} ms; notes ${JSON.stringify(notes)}`);
  });
}

// The same frame with playback drift and the cart's own battery routine among its ops (smsggdj's model had both): its
// own weights, so the run above keeps its sequences, and its own seed offset.
const EXTRA_SEED = 0x5d1f7;

// Sequences the long run shrank with a hook removed, held in every run: playback drift onto an older version's twin
// after an in-cart save (isPlaybackDrift), and a host Save inside the cart's battery routine (isBatteryBusy).
const PINNED_EXTRA: Step[][] = [
  [
    { k: "cnew", i: 0, a: 990, b: 723, c: 517 },
    { k: "drift", i: 1, a: 142, b: 947, c: 987 },
    { k: "csave", i: 1, a: 154, b: 869, c: 120 },
    { k: "drift", i: 1, a: 656, b: 325, c: 244 },
    { k: "edit", i: 1, a: 911, b: 705, c: 144 },
    { k: "hsave", i: 1, a: 500, b: 197, c: 525 },
  ],
  [
    { k: "cbusy", i: 0, a: 375, b: 365, c: 370 },
    { k: "hsave", i: 0, a: 492, b: 217, c: 180 },
  ],
];

if (!ITER) {
  test("the working song survives playback drift and the cart's battery routine, across two instances", async () => {
    const notes: Notes = {};
    const started = realNow();
    let steps = 0;
    for (const [n, seq] of PINNED_EXTRA.entries()) {
      const out = await run(seq, notes, 0);
      steps += out.steps;
      if (out.inv) {
        const trace: string[] = [];
        await run(seq, {}, 0, trace);
        throw new Error(`pinned sequence ${n}: ${out.msg}\n${trace.slice(-25).join("\n")}`);
      }
    }
    for (const seed of SEEDS) {
      for (const stall of STALLS) {
        const seq = gen(rng(seed + stall * 7777 + EXTRA_SEED), LEN, WEIGHTS_EXTRA);
        const out = await run(seq, notes, stall);
        steps += out.steps;
        if (out.inv) {
          const trace: string[] = [];
          await run(seq, {}, stall, trace);
          throw new Error(`extra seed ${seed} stall ${stall}: ${out.msg}\n${trace.slice(-25).join("\n")}`);
        }
      }
    }
    console.log(`# ${steps} steps clean (drift, busy) in ${realNow() - started} ms; notes ${JSON.stringify(notes)}`);
  });
}

// --- the long run ------------------------------------------------------------------------------------------------

if (ITER) {
  test("long fuzz: trackfix working-song invariants", async () => {
    const seed0 = Number(env.FUZZ_SEED ?? 1);
    const len = Number(env.FUZZ_LEN ?? 120);
    const stall = Number(env.FUZZ_STALL ?? 0);
    const budget = Number(env.FUZZ_MS ?? 800_000);
    const extra = env.FUZZ_EXTRA === "1";
    const weights = extra ? WEIGHTS_EXTRA : WEIGHTS;
    STRICT_FLAG = env.FUZZ_STRICT_FLAG === "1";
    KNOWN = env.FUZZ_KNOWN === "1";
    if (env.FUZZ_SCAN) {
      // Which permanent-run seeds pass: for choosing SEEDS.
      const ok: number[] = [];
      for (let i = 0; i < Number(env.FUZZ_SCAN); i++) {
        const fails: string[] = [];
        for (const st of STALLS) {
          const out = await run(gen(rng(i + st * 7777 + (extra ? EXTRA_SEED : 0)), LEN, weights), {}, st);
          if (out.inv) fails.push(`stall ${st}: ${out.msg.slice(0, 120)}`);
        }
        if (fails.length) console.log(`# seed ${i} FAILS ${fails.join(" | ")}`);
        else ok.push(i);
      }
      console.log(`# passing: ${JSON.stringify(ok)}`);
      return;
    }
    if (env.FUZZ_PERM) {
      const [sd, st] = env.FUZZ_PERM.split(",").map(Number);
      const trace: string[] = [];
      const out = await run(gen(rng(sd + st * 7777 + (extra ? EXTRA_SEED : 0)), LEN, weights), {}, st, trace);
      for (const t of trace.slice(-14)) console.log(`#   ${t}`);
      console.log(`#   !! ${out.inv ? out.msg : "clean"}`);
      return;
    }
    if (env.FUZZ_REPLAY) {
      const trace: string[] = [];
      const out = await run(JSON.parse(env.FUZZ_REPLAY) as Step[], {}, stall, trace);
      for (const t of trace) console.log(`#   ${t}`);
      console.log(`#   !! ${out.inv ? out.msg : "clean"}`);
      return;
    }
    const notes: Notes = {};
    const found = new Map<string, { seed: number; steps: Step[]; count: number }>();
    const started = realNow();
    let steps = 0;
    let clean = 0;
    let it = 0;
    for (; it < ITER && realNow() - started < budget; it++) {
      const seed = seed0 * 1_000_003 + it;
      const seq = gen(rng(seed), len, weights);
      const out = await run(seq, notes, stall);
      steps += out.steps;
      if (!out.inv) {
        clean++;
        continue;
      }
      const sig = `${out.inv}:${out.msg.replace(/\d+/g, "#").replace(/step # \([a-z]+\): /, "").slice(0, 70)}`;
      const prev = found.get(sig);
      if (!prev) found.set(sig, { seed, steps: seq.slice(0, out.steps + 1), count: 1 });
      else {
        prev.count++;
        if (out.steps + 1 < prev.steps.length) {
          prev.seed = seed;
          prev.steps = seq.slice(0, out.steps + 1);
        }
      }
    }
    console.log(`# ${it} sequences, ${steps} steps, ${clean} clean, ${found.size} distinct, ${realNow() - started} ms`);
    console.log(`# notes ${JSON.stringify(notes)}`);
    for (const [sig, { seed, steps: seq, count }] of found) {
      const inv = sig.slice(0, sig.indexOf(":"));
      const small = await shrink(seq, inv, stall);
      const trace: string[] = [];
      const out = await run(small, {}, stall, trace);
      console.log(`# ===== ${sig} x${count} (seed ${seed}, ${seq.length} -> ${small.length} steps)`);
      for (const t of trace) console.log(`#   ${t}`);
      console.log(`#   !! ${out.msg}`);
      console.log(`#   steps=${JSON.stringify(small)}`);
    }
  });
}
