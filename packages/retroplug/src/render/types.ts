// Shared render library — the request/context contracts. Kept free of any host wiring so both the CLI
// `render` command and the background/UI render worker construct the same shapes. The CLI's `Session`
// structurally satisfies `RenderContext`; the worker builds an equivalent context over its own control plane.

import type { Backend } from "../backend";
import type { ProjectStore } from "../projectStore";
import type { AudioDriver } from "../audioDriver";
import type { RoleInstance, RoleRegistry } from "@retroplug/core/systemRoles";

export type SplitMode = "mix" | "channels" | "pins";

/** Target-exists policy for a render: clobber the file, or write to the next free "<name>_N". */
export type OnExists = "overwrite" | "rename";

/** A fully-resolved render request. The CLI's parseRenderArgs produces one; the worker builds one from a
 *  job spec. Paths (`rom`/`sav`/`state`/`out`) are whatever the host can open — real files for the CLI,
 *  host-provided paths for the worker. */
export interface RenderOpts {
  rom: string;
  sav?: string;
  state?: string;
  out?: string;
  durationMs?: number; // explicit fixed duration (ms); undefined = auto (LSDj: render to the HFF stop) / default
  maxDurationMs: number; // safety cap for LSDj length auto-detect (no-HFF fallback), ms
  sampleRate?: number; // host render rate (Hz); undefined = engine default (44100). Must be set pre-build.
  split: SplitMode;
  onExists?: OnExists; // when the target file exists: "overwrite" (default) or "rename" to the next free name
  bpm?: number;
  transport: boolean;
  start: boolean; // auto-start playback on boot (press Start); default true
  // LSDj song selection (GB only). A sav holds up to 32 named projects but only plays its working song;
  // these promote a chosen project to the working song before boot. song / songIndex are exclusive.
  song?: string; // by name (case-insensitive, ≤8 chars)
  songIndex?: number; // by slot 0–31
  listSongs: boolean; // (CLI) print the sav's song names and exit — not a render; handled by the CLI wrapper
  // How the instance is CONFIGURED, carried verbatim from the live system by the UI's System > Render. A
  // render boots a fresh core from the ROM on disk, so without these it would use each role's schema
  // DEFAULTS — rendering a PAL project at NTSC, a cart with a replaced DMC kit from its original samples, an
  // expansion chip at unity however the instance is set. Absent from a CLI render unless it passes `--role`: it
  // has no project to take them from and otherwise boots the ROM as it ships.
  roles?: RoleInstance[]; // the live system's roles (system + feature), configs included
  gainDb?: number; // the instance's own gain (CommonSettings.gainDb); 0 / absent = unity
  // How much audio each pull of the render's stream asks for, in ms: 100 when absent, as every caller but
  // render-chunks.test.ts leaves it. A test knob: only in an engine job (continuous blocks) does the engine run whole
  // blocks whatever a pull asks for, so there a render's samples do not depend on it (its play gestures and song load
  // keep lengths of their own); an auto-detect render's pull is also its detection poll, though, so the length it
  // ends at moves with it. On an exact-blocks engine (the in-process render tests) a render with a sync node moves
  // with it.
  pullMs?: number;
  /** Set by a caller whose `sav` / `state` are files IT wrote as a submission's own (a UI render's snapshots), so a
   *  path that names no file refuses the render instead of booting without it. The UI's startSystemRender sets it; the
   *  CLI does not, because its `--sav <path>` may legitimately name a battery it is about to create, and a render of a
   *  ROM with no battery is an ordinary render. */
  inputsMustExist?: boolean;
}

/** The driver calls a render makes: the subset of `AudioDriver` a `RenderContext` needs. Naming it is what keeps a
 *  stub a checked stand-in: a render that starts driving another method must add it here, and every stub then fails to
 *  compile until it answers it. */
export type RenderAudioDriver = Pick<
  AudioDriver,
  "pressButton" | "renderAudio" | "renderAudioPerChannel" | "sampleRate" | "setSampleRate" | "setBpm" | "setTransport"
>;

/** The subset of a booted control plane the render orchestration drives. `Session` (cli/session.ts)
 *  satisfies this structurally; the worker constructs the same fields over its own backend. */
export interface RenderContext {
  backend: Backend; // readFile / readCpu + the WavBackend writers (writeFile / appendFile / writeFileAt)
  project: ProjectStore;
  audio: RenderAudioDriver;
  // The role registry the product's packages fill: the render classifies its ROM through the console registry and asks
  // this one for the roles a fresh system of that console gets, so it resolves the tracker integration the built system
  // will have rather than sniffing a ROM marker itself (docs/modular-graph-phase-f4a-design.md sections 5.1 and 9.5).
  // Both constructors hold one: the CLI's session (bootSession) and the render worker (its bootSession).
  registry: RoleRegistry;
}

/** Host callbacks. All optional so the CLI passes none (logging defaults to console, no progress/cancel).
 *  The worker wires onRendered/isCancelled to native thunks and routes log/warn to the host. */
export interface RenderHooks {
  onRendered?(ms: number): void; // audio duration rendered so far (ms), called per rendered chunk
  isCancelled?(): boolean; // polled between boot steps and per chunk; when true the render aborts with RenderCancelled
  // A value no other render running in the process has, folded into the names of the files the render streams to
  // (render.ts's partToken): an engine job's is its RenderHost's serial. Absent in-process, where a count separates
  // the renders one runtime runs.
  partTag?: string;
  log?(msg: string): void; // informational output (defaults to console.log)
  warn?(msg: string): void; // warnings (defaults to console.warn)
}

/** What a completed render produced. */
export interface RenderResult {
  outputs: string[]; // the WAV file paths written (1 for mix, N for split)
  lengthMs?: number; // detected song length (auto-detect only)
  frames?: number; // frames committed between the start and stop markers (auto-detect only)
  hff?: boolean; // an HFF stop was detected (vs. hitting the max-duration cap)
}

/** Thrown by the render loop when hooks.isCancelled() returns true. The worker distinguishes it to report
 *  a cancelled (not failed) job and clean up any partial output. */
export class RenderCancelled extends Error {
  constructor() {
    super("render: cancelled");
    this.name = "RenderCancelled";
  }
}
