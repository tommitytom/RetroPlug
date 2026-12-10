// The renders the render baseline records and the chunk test pulls (render-baseline.test.ts, render-chunks.test.ts),
// each through an engine job (backend.engineRun, docs/modular-graph-phase-d3-design.md sections 3 and 4): their specs,
// the scratch files they read, and how what they write is read back. Not a `.test.ts`, so the runner's walk skips it.
//
// What sounds. The repo's own ROMs (resources/roms) render digital silence through the render library: mGB plays only
// what MIDI sends it, which a render does not do. So the cases that need no fixture are trackfix's (the fixture
// tracker cart, packages/native/test/packs/console-fixture/tracker), playing songs this file writes into its battery
// and loads by index or by name, one of them clocked by the host's running transport, and mGB booted as a Super Game
// Boy, whose boot jingle sounds with no MIDI. The jingle is the SGB BIOS's own (SameBoy's sgb.c), mixed after the APU,
// so it reaches the mix and no stem: a Game Boy split render and every NES render still need a fixture, or a render
// that plays MIDI (design section 8). The fixture tree adds LSDj (tripledipper's working song, fixed; telemelt's songs
// to their HFF stop, picked by name and by index); risa's cases are risa-render-cases.ts's, a cart file, and
// smsggdj's are its pack's (packages/smsggdj/test/parity/render-baseline.test.ts). The GBA fixture (nanoloop) renders
// silence without a BIOS, so no GBA case is here.
import { createRealBackend } from "../src/realBackend";
import type { EngineRunResult } from "../src/offline";
import { packSongs } from "../../native/test/packs/console-fixture/tracker/ts/format";
import { fnv1a64Hex } from "./kit/sources";

declare const __MGB_ROM__: string;
declare const __RESOURCES_DIR__: string;
declare const __TRACKFIX_PACK__: string;

export type Backend = ReturnType<typeof createRealBackend>;

/** Which tree a case's ROM comes from: the repo's own ("none"), or the fixture tree (RETROPLUG_RESOURCES_DIR). */
export type Fixture = "none" | "lsdj";

export interface RenderSpec {
  name: string;
  /** The job spec without its `out`, given this run's scratch prefix (the files `writeScratch` wrote). */
  spec: (scratch: string) => Record<string, unknown>;
  /** The files it writes, by the suffix render.ts names them with: "" for a mix, "_<stream>" for a split. */
  outputs: string[];
  /** Outputs that may be silent (a stem its song never plays); every other output, and the case, must sound. */
  silent?: string[];
}

export interface RenderCase extends RenderSpec {
  fixture: Fixture;
}

const MGB = __MGB_ROM__;
const TRIPLEDIPPER = __RESOURCES_DIR__ + "/roms/tripledipper942.gbc"; // its working song, in the sibling .sav
const TELEMELT = __RESOURCES_DIR__ + "/roms/lsdj942telemelt_5songs.gbc"; // five songs, in the sibling .sav
const TRACKFIX_ROM = __TRACKFIX_PACK__ + "/roms/trackfix.rpfix";

const TRACKFIX_STEMS = ["_a", "_b", "_c", "_d", "_e"]; // the fixture console's channel split
const TRACKFIX_PINS = ["_a", "_b"]; // ...and its pins split
const GB_STEMS = ["_pulse1", "_pulse2", "_wave", "_noise"];

// trackfix's ROM, copied beside its battery under this run's scratch prefix, and the battery: two songs, PING (note 69)
// and PONG (note 76), which tools/make-sav.mjs writes for the CLI's render leg byte for byte.
const trackfixRom = (scratch: string) => `${scratch}-trackfix.rpfix`;
const trackfixSav = (scratch: string) => `${scratch}-trackfix.sav`;
export const TRACKFIX_SONGS = [
  { name: "PING", note: 69 },
  { name: "PONG", note: 76 },
];

export const CASES: RenderCase[] = [
  {
    name: "trackfix/index-0/mix",
    fixture: "none",
    spec: (d) => ({ rom: trackfixRom(d), sav: trackfixSav(d), songIndex: 0, durationMs: 4000 }),
    outputs: [""],
  },
  {
    name: "trackfix/name-ping/mix-48000",
    fixture: "none",
    spec: (d) => ({ rom: trackfixRom(d), sav: trackfixSav(d), song: "PING", durationMs: 3000, sampleRate: 48000 }),
    outputs: [""],
  },
  {
    name: "trackfix/index-1/channels",
    fixture: "none",
    spec: (d) => ({ rom: trackfixRom(d), sav: trackfixSav(d), songIndex: 1, durationMs: 3000, split: "channels" }),
    outputs: TRACKFIX_STEMS,
  },
  {
    // The console's pins split (its two voices, the descriptor's `pins` names), which a NES split render is otherwise
    // the only vehicle of.
    name: "trackfix/index-0/pins",
    fixture: "none",
    spec: (d) => ({ rom: trackfixRom(d), sav: trackfixSav(d), songIndex: 0, durationMs: 3000, split: "pins" }),
    outputs: TRACKFIX_PINS,
  },
  {
    // The cart clocked by the host: its sync node turns the running transport into a metronome, block by block. No song
    // is loaded, so the metronome is all that sounds.
    name: "trackfix/sync/transport-120bpm",
    fixture: "none",
    spec: (d) => ({
      rom: trackfixRom(d),
      durationMs: 4000,
      transport: true,
      bpm: 120,
      roles: [{ kind: "trackfix-sync", config: { note: 60 } }],
    }),
    outputs: [""],
  },
  {
    // The Super Game Boy's boot jingle, unpressed: SameBoy's render path on CI.
    name: "sameboy/mgb-sgb/no-start/mix",
    fixture: "none",
    spec: () => ({ rom: MGB, start: false, durationMs: 4000, roles: [{ kind: "sameboy", config: { model: "sgb" } }] }),
    outputs: [""],
  },
  {
    name: "lsdj/tripledipper/fixed-5s/mix",
    fixture: "lsdj",
    spec: () => ({ rom: TRIPLEDIPPER, durationMs: 5000 }),
    outputs: [""],
  },
  {
    name: "lsdj/tripledipper/fixed-5s/channels",
    fixture: "lsdj",
    spec: () => ({ rom: TRIPLEDIPPER, durationMs: 5000, split: "channels" }),
    outputs: GB_STEMS,
  },
  {
    name: "lsdj/telemelt/hff/name-machete/mix",
    fixture: "lsdj",
    spec: () => ({ rom: TELEMELT, song: "machete" }),
    outputs: [""],
  },
  {
    name: "lsdj/telemelt/hff/index-3/channels",
    fixture: "lsdj",
    spec: () => ({ rom: TELEMELT, songIndex: 3, split: "channels" }),
    outputs: GB_STEMS,
  },
];

export const caseNamed = (name: string): RenderCase => {
  const c = CASES.find((k) => k.name === name);
  if (!c) throw new Error(`no render case named ${name}`);
  return c;
};

/** The ROMs and batteries `fixture` needs, or why they are not all there. */
export function missingFixture(be: Backend, fixture: Fixture): string | null {
  const need = fixture === "lsdj" ? [TRIPLEDIPPER, TELEMELT] : [MGB, TRACKFIX_ROM];
  const missing = need.filter((p) => !be.fileExists(p));
  return missing.length ? `missing ${missing.join(", ")}` : null;
}

/** Write the files the cases read under `scratch` (a path prefix of this run's own): trackfix's ROM (a copy of the
 *  pack's, beside the battery) and its battery. */
export function writeScratch(be: Backend, scratch: string): void {
  const rom = be.readFile(TRACKFIX_ROM);
  if (!rom || !be.writeFile(trackfixRom(scratch), rom)) throw new Error(`cannot copy ${TRACKFIX_ROM}`);
  if (!be.writeFile(trackfixSav(scratch), packSongs(TRACKFIX_SONGS)))
    throw new Error(`cannot write ${trackfixSav(scratch)}`);
}

/** One file a render wrote: its suffix, FNV-1a-64 and size, whether its samples are not all zero, and, when asked
 *  for, its bytes. */
export interface RenderedFile {
  suffix: string;
  hash: string;
  size: number;
  sounds: boolean;
  bytes?: Uint8Array;
}

export interface Rendered {
  result: EngineRunResult;
  files: RenderedFile[];
  /** The frames an auto-detect render ended at, from its `length:` line; null for a fixed render. */
  frames: number | null;
}

const WAV_HEADER = 44; // render/wav.ts writes a canonical 44-byte header, then 16-bit PCM

/** Render `c` as an engine job into `<scratch>-<tag>` (with `extra` in its spec), read back each file it wrote and
 *  delete it. */
export async function renderCase(
  be: Backend,
  c: RenderSpec,
  scratch: string,
  tag: string,
  extra: Record<string, unknown> = {},
  keepBytes = false,
): Promise<Rendered> {
  const base = `${scratch}-${c.name.split("/").join("_")}-${tag}`;
  const split = c.outputs.length !== 1 || c.outputs[0] !== "";
  const out = split ? base : `${base}.wav`;
  let frames: number | null = null;
  const result = await be.engineRun(
    "render",
    { ...c.spec(scratch), ...extra, out },
    {
      onLog: (line) => {
        const m = /^length: \d+ ms \((\d+) frames/.exec(line.text);
        if (m) frames = Number(m[1]);
      },
    },
  );
  const files: RenderedFile[] = [];
  for (const suffix of c.outputs) {
    const path = split ? `${base}${suffix}.wav` : out;
    const bytes = be.readFile(path);
    if (!bytes) continue;
    let sounds = false;
    for (let i = WAV_HEADER; i < bytes.length && !sounds; i++) sounds = bytes[i] !== 0;
    files.push({ suffix, hash: fnv1a64Hex(bytes), size: bytes.length, sounds, bytes: keepBytes ? bytes : undefined });
    be.deleteFile(path);
  }
  return { result, files, frames };
}
