// The retroplug-cli SDK's public TypeScript interface — the curated contract shipped to consumer repos
// (e.g. bliptoaster) as `retroplug-cli.d.ts`, sitting next to the pre-bundled `retroplug-cli.js`. A test
// author imports named symbols from the `.js`; tsc (moduleResolution "bundler") resolves the types here.
//
// This is a CURATED public surface, not a mechanical dump of the whole package: it types what a ROM developer
// touches (drive a system, render, read live core state, assert). The declarations down to the generated region at
// the end are hand-written, each a view of the module cli/sdk.ts re-exports from (several narrower on purpose).
// The region holds the types that are exactly their source's and is written by tools/gen-sdk-types.mjs: change one
// in the source it names, then run `pnpm gen:sdk-types`. cli/sdkSurfaceCheck.ts holds both parts to the sources,
// and tools/build-cli-sdk.mjs copies this file verbatim.

// ─── The backend: live-core reads + file I/O a ROM test uses (the full Backend has more; this is the
//     ROM-testing subset). All reads are valid on the control thread with the audio thread NOT started. ──

/** Memory regions for `readMemory`: the values the native `rp::MemoryType` takes. */
export declare const MemoryRegion: {
  readonly Ram: 0;
  readonly Rom: 1;
  readonly Sram: 2;
  readonly Vram: 3;
  readonly IORegisters: 4;
  readonly HRam: 5;
  readonly OAM: 6;
  readonly NametableRam: 7;
  readonly ExtWorkRam: 8;
};

export interface Backend {
  /** Write `bytes` to `path` (e.g. persist a rendered WAV). */
  writeFile(path: string, bytes: Uint8Array): boolean;
  writeFileAtomic(path: string, bytes: Uint8Array): boolean;
  fileExists(path: string): boolean;
  readFile(path: string): Uint8Array | null;
  /** Delete the file at `path`; false when it isn't there. A test that leaves state behind (a fixture
   *  on the emulated SD card, a rendered WAV) can clean up after itself instead of leaning on `rm`. */
  deleteFile(path: string): boolean;
  /** The entry names directly under `dir` (not recursive), empty when `dir` is absent. Subdirectories
   *  carry a trailing `/`, files don't. */
  listDir(dir: string): string[];
  /** Move/rename `from` to `to`. False on failure. */
  rename(from: string, to: string): boolean;
  /** Encode an RGBA8888 buffer to PNG bytes (native lodepng); null on failure. Used by the spectrogram. */
  pngEncode(width: number, height: number, rgba: Uint8Array): Uint8Array | null;
  /** Decode PNG bytes to RGBA8888; null if not a valid/supported PNG. */
  pngDecode(bytes: Uint8Array): PngImageData | null;
  /** The user configuration directory (where recent.json / config.json live). `retroplug-cli test` gives each test
   *  file a fresh one, so a case there can write a ROM copy or a battery it will delete; a session run by path, or by
   *  `run`, gets the user's real one. */
  configDir(): string;
  /** The system's latest published savestate, SRAM included (null when it has none or `id` is absent). */
  readState(id: number): Uint8Array | null;
  /** The battery as the last block published it (null with no battery or no such id). */
  readSram(id: number): Uint8Array | null;
  /** Work RAM as the last block published it, republished every block. A race-free snapshot, unlike
   *  `readMemory`'s live debugger read. Null when the id is gone or the core has no RAM region. */
  readRam(id: number): Uint8Array | null;
  /** Queue a battery write at `offset` (the offsets `readSram` returns), applied between blocks; with `expect` (the
   *  same length as `bytes`) it is applied only if the battery there still holds those bytes. False when refused (a
   *  gone id, no battery, out of bounds). */
  writeSram(id: number, offset: number, bytes: Uint8Array, expect?: Uint8Array): boolean;
  /** The system's latest video frame, or null when the id is gone or has no framebuffer. `published` is false (and
   *  `pixels` empty) until the core has drawn one. */
  getFrame(id: number): FrameData | null;
  /** Decoded NES APU snapshot. NES-only (zeroed on other cores). */
  getApuState(id: number): ApuState;
  /** Decoded NES expansion-audio snapshot (VRC6/VRC7/S5B/N163). `chip` is "none" without expansion
   *  audio. `volume` is normalized 0 (silent) .. 15 (loudest) across chips. */
  getExpansionAudioState(id: number): ExpansionAudioState;
  getPpuState(id: number): PpuState;
  /** Debugger-style single-byte read/write at a CPU address. */
  readCpu(id: number, addr: number): number | null;
  writeCpu(id: number, addr: number, value: number): boolean;
  /** Read a whole memory region (region selector mirrors native `rp::MemoryType`). */
  readMemory(id: number, region: number): Uint8Array | null;
  getCpuRegisters(id: number): CpuRegister[];
  /** Set a single 6502 register (a/x/y/sp/ps/pc) by name. */
  setCpuRegister(id: number, name: string, value: number): boolean;
  /** The APU/PPU/mapper register-access + NMI/IRQ/DMA event log: every event that is NEW since the last
   *  call, oldest first, each stamped with its `frame`. The core retains only the frame in progress plus the
   *  previous one, so poll at least once per PPU frame (~16 ms) to see everything - a slower poll loses
   *  whole frames, never repeats. The first call returns both retained frames. */
  drainEvents(id: number): DebugEvent[];
  /** The raw bytes the CORE has sent host-ward since the last call, oldest first — the read direction of
   *  the same transport `stageMidiIn` writes into. On the NES that is the EverDrive FIFO's `CMD_USB_WR`
   *  payload: the cartridge's back-channel, which on real hardware the N8's MCU forwards out of its USB
   *  port (`retroplug-n8-hwtest fiford` reads the same stream). Lets a ROM that is being streamed to ack
   *  what it consumed, so the host can pace to it instead of guessing. Empty when the ROM has sent
   *  nothing or the core has no such transport (Game Boy / GBA). */
  drainCoreBytes(id: number): Uint8Array;
  /** What that transport is holding, and what it has LOST. On the NES the EverDrive FIFO's two stages
   *  (`wirePending` = handed over by the host but not yet carried, `rxDepth` = delivered and waiting for
   *  the ROM) plus `droppedBytes`, the cumulative count the queue had no room for.
   *
   *  The only way to SEE the transport lose a byte rather than infer it from garbled output. It can only
   *  be non-zero when the queue is bounded, which is opt-in: `setRoleConfig(id, sys.core, { fifo:
   *  "hardware" })` rebuilds the system with it, under a NEW id (read it from `systems()`), so ask for the
   *  stats of the id the rebuild produced. `droppedBytes` never resets, so sample it and subtract. */
  getCoreTransportStats(id: number): CoreTransportStats;
  /** A core's own counters by name (SystemBase::coreCountersInto): `{}` for a core that keeps none, or a gone id.
   *  Cumulative, so sample and subtract. E.g. a NES pack's `n8.dmcFetchesDuringDma`, `n8.cartReadsDuringDma`
   *  (spec/09). */
  getCoreCounters(id: number): Record<string, number>;
  /** Load a cc65 `.dbg` symbol file so profiling / breakpoints / disassembly / call stack show names. */
  loadLabels(id: number, path: string): boolean;
  /** The CPU address of a symbol from the loaded `.dbg`, by name: a C name (`g_frame`, and a file-scope
   *  `static` such as `s_mode1`) or the assembler label (`_g_frame`, `midiIdleLoop`). Null until
   *  `loadLabels`, or for an unknown name. Pair with `readCpu` to read a ROM variable by name. */
  symbolAddress(id: number, name: string): number | null;

  // ── Debugger: breakpoints, stepping, trace, disassembly, call stack (NES-only) ──
  /** Run one 6502 instruction; returns the cycles it took. */
  stepInstruction(id: number): number;
  /** Install breakpoints (replaces any existing; empty array clears). Drive with runUntilBreak, not runMs. */
  setBreakpoints(id: number, breakpoints: Breakpoint[]): boolean;
  /** Step the CPU until a breakpoint fires or `maxCycles` elapses. */
  runUntilBreak(id: number, maxCycles: number): BreakInfo;
  /** The breakpoint firings recorded during ORDINARY rendering since the last call, oldest first: the
   *  passive twin of `runUntilBreak`. Install a conditional watchpoint, render the timeline as usual,
   *  then ask what tripped, which is what makes a condition a CONTINUOUS invariant instead of
   *  something only a single-stepping run can see. `renderTimeline({ invariants })` wraps this.
   *
   *  `overflow` counts firings past the capture cap; non-zero still means the invariant was violated. */
  drainBreakHits(id: number): BreakHitBatch;
  /** Run until PC reaches `target` (or `maxCycles`) — a one-shot execute breakpoint. */
  runUntilPc(id: number, target: number, maxCycles: number): boolean;
  /** Source-level stepping. */
  stepInto(id: number): BreakInfo;
  stepOver(id: number): BreakInfo;
  stepOut(id: number): BreakInfo;
  /** Toggle the execution trace logger; read the captured rows with readTrace. */
  setTrace(id: number, on: boolean): boolean;
  readTrace(id: number, count: number): TraceLine[];
  /** Disassemble `count` instructions from `addr` (symbol-resolved once labels load). */
  disassemble(id: number, addr: number, count: number): DisasmLine[];
  /** The current call stack (outermost first). */
  getCallStack(id: number): CallFrame[];

  // ── Profiler: per-function cycle counts (load labels first for names) ──
  /** Start/reset function-level profiling. */
  beginProfile(id: number): boolean;
  /** Read the accumulated per-function samples (exclusive/inclusive cycles, call counts). */
  readProfile(id: number): ProfiledFunction[];

  // ── Offline jobs ──
  /** Run an offline graph job (a document over sample or file inputs, for `frames` frames at `rate`) on this
   *  session's shared offline queue, the one the kit compile runs on: it is the `KitJobRunner` a pack's DMC compiler
   *  takes. The handle is the job's promise, and `cancel()` ends a job still held or running. */
  offlineRun(request: OfflineRunRequest): OfflineRunHandle;
}

/** An offline job's promise, with a way to cancel it: true while there was a job to cancel (it then rejects with the
 *  reason "cancelled"), false once it finished. */
export interface OfflineRunHandle extends Promise<OfflineRunResult> {
  cancel(): boolean;
}

// ─── Loading systems (Session.project.systems). ───────────────────────────────────────────────────────

/** A live system, as `view()` lists it: the fields a test reads (the store's own type carries more). */
export interface SystemView {
  id: number;
  platform: string;
  core: string;
  romPath: string;
  /** The cart has battery-backed save memory. */
  battery: boolean;
  roles: { kind: string; config: Record<string, unknown> }[];
}

export interface SystemsStore {
  /** Load exactly `romPath` as a fresh system and project it into DSP so audio renders; returns the
   *  system id handle (or null on failure). The ROM-test loader — no sibling-`.rplg` deferral, no
   *  stray disk writes. */
  addSystem(romPath: string, opts?: { explicitSav?: string }): number | null;
  /** The full loader (may defer to a sibling `<rom>.rplg`). */
  loadRom(romPath: string, opts?: { explicitSav?: string }): LoadResult;
  /** Load an embedded ROM a package bakes in, by the id it declares (mGB's synth: "mgb"); no external file. An id no
   *  package declares loads nothing. */
  loadEmbedded(id: string): number | null;
  removeSystem(id: number): boolean;
  /** The live systems, in project order. A construct-time `setRoleConfig` rebuilds its system under a
   *  new id, so read the rebuilt system's id here. */
  systems(): { id: number; romPath: string; resources: SystemResources }[];
  /** Edit one of the system's role configs (validated by the role's schema; a "system" role's config is
   *  applied to the live core). A live setting such as the NES console region or the Game Boy model reaches
   *  the core as its system node's settings: a model change restarts it and a region change resets it at the
   *  next block. A construct-time field (`sdRoot`, the FIFO profile and its overrides, the N8 link and its
   *  round trip, `channelExportMode`, SMS `enableFm`) is read once, when the core is built, so an edit of one
   *  rebuilds the system itself: its battery is carried, it gets a NEW id (the store's live list has it, see
   *  `systems()`), and no `reset(id)` follows. Code written against the old contract still works: it followed
   *  such an edit with `reset(id)`, and a reset of the id it held resets what that id became (see `reset`). A second
   *  edit of that old id answers false: only a reset follows a replaced id, since every other verb treats one as
   *  absent, so the id carrying further edits is the one `systems()` lists. A live model or region edit lands when
   *  the next block is rendered, so a `pressButton` or a `stageMidiIn` issued right after one in a quiescent session
   *  reaches the core the restart replaces: render a block first when the command must act on the restarted core.
   *  False when the system or the role is absent, or when the rebuild's document was refused (the system is then as it
   *  was).
   *
   *  E.g. `setRoleConfig(id, sys.core, { region: "pal" })` switches a running NES to PAL; a construct-time edit
   *  such as `{ fifo: "hardware" }` rebuilds the system where it stands.
   *
   *  `sdRoot` is a NES pack's construct-time knob a ROM test tends to want: the host directory the
   *  emulated EverDrive N8 SD card maps to, for a ROM that reads its data off the cartridge. Point it at
   *  a per-test temp dir and write the fixture there before the edit that sets it, so the rebuilt core's
   *  boot-time SD init sees it (a following `reset` of the id you held boots it again, harmlessly). Left
   *  unset, the card is a per-process scratch dir - NOT the working directory, so a file a test writes can't
   *  become the next run's card. */
  setRoleConfig(id: number, roleKind: string, partial: Record<string, unknown>): boolean;
  /** Reboot `id` in place, carrying its battery SRAM forward (a hardware-style reset: the save persists,
   *  the running state is dropped). Rebuilds the core, so the system gets a NEW id - use the returned one;
   *  null when `id` is absent. The ROM is read again from its source (its path, an embedded marker or an asset
   *  role's folded bytes), as every rebuild reads its own, so a ROM rebuilt on disk is what the reset boots.
   *
   *  `id` may be one a rebuild replaced: a construct-time `setRoleConfig` rebuilds under a new id, and code
   *  written against the old contract follows it with `reset(id)`. That still works - the reset applies to
   *  what `id` became, following a chain of rebuilds, and answers the live system's new id. Only a rebuild
   *  records that move: loading a different ROM (`loadRom`, `replaceSystem`, `swapRom`) builds a system of its
   *  own in the slot, so an id one of those replaced answers null, as it did before. */
  reset(id: number): number | null;
  /** The live systems, in project order (their ids and ROM paths, and what each is): what a session that constructs its
   *  own graph reads the placed system it wanted from. */
  view(): SystemView[];
  /** Boot an independent copy of system `id` from its latest savestate (its roles carried); the copy's id, or null when
   *  the source is absent or has no published state. */
  duplicateSystem(id: number): number | null;
  /** Set a system's audio gain (dB, clamped), live at the next block. False when `id` is absent. */
  setGain(id: number, db: number): boolean;
  /** The live battery (the backend's `readSram`), for a caller holding only the store. */
  readSram(id: number): Uint8Array | null;
  /** The live work RAM (the backend's `readRam`). */
  readRam(id: number): Uint8Array | null;
  /** Poke bytes into system `id`'s work RAM at the offsets `readRam` returns, queued between blocks; false when the id
   *  is unknown or the write would run past the region. */
  writeRam(id: number, offset: number, bytes: Uint8Array): boolean;
  /** Dump system `id`'s battery SRAM to `path`. False when it has no SRAM published, or the write fails. */
  saveSram(id: number, path: string): boolean;
  /** Wipe system `id`'s battery (a fresh cartridge) and cold-boot it in place; the system's id, or null when absent. */
  newSram(id: number): number | null;
  /** Adopt a documented system (the loader's own path): its roles are the construct-time configs the session wants, and
   *  the returned id is where it landed, or null when the adopt was refused. */
  adopt(config: {
    core?: string;
    romPath?: string;
    savPath?: string;
    embeddedRom?: string;
    roles?: { kind: string; config: Record<string, unknown> }[];
  }, blobs?: { sramBytes?: Uint8Array; stateBytes?: Uint8Array }): number | null;
}

// ─── The audio driver (Session.audio): render + drive input/MIDI. Curated ROM-testing subset. ─────────

export interface AudioDriver {
  /** Advance the render `ms` and return interleaved-stereo Float32 PCM @ 44100 (L,R,L,R…). */
  renderAudio(ms: number): Float32Array;
  /** Advance `ms` and return one interleaved-stereo buffer per project slot, in slot order: each live system's own
   *  output, an empty slot's (a placeholder's) silent. */
  renderAudioPerSystem(ms: number): Float32Array[];
  /** Advance `ms` and return system `id`'s per-channel output: one interleaved-stereo buffer per stream
   *  in its `channelLayout()` (Game Boy = 4: Pulse 1, Pulse 2, Wave, Noise). Empty unless the project
   *  holds exactly ONE system (the engine fans a single core's channels, one pair each).
   *
   *  The rest of this interface is a deliberate subset, but this one is not optional: the shipped
   *  example sessions call it (packages/mgb/examples/export-*.ts), so a
   *  consumer copying one got a type error against the very declaration they were handed. */
  renderAudioPerChannel(id: number, ms: number): Float32Array[];
  /** Stage global host-MIDI bytes for the next render - any non-empty length: a channel message
   *  (fanned to systems by routing), a whole SysEx, or several messages as one run (broadcast unchanged,
   *  delivered to the N8 FIFO byte-for-byte, in order) - at `frame` inside the render's first block (0 when
   *  omitted). Staged out of frame order, messages still arrive in it (a tie in staging order). False, nothing
   *  staged, for an empty array or a frame that is not an integer from 0 to 1023. The frame is where the message
   *  lands when that block renders at least 1024 frames (a render's first block is the lesser of 1024 frames and
   *  the whole render). */
  stageMidiIn(bytes: Uint8Array | number[], frame?: number): boolean;
  /** Drain the host MIDI out (LSDj's serial-out decoder in MI.OUT or master sync, a controller driving a real Game
   *  Boy) since the last drain (each entry is one message, at its frame in the block it went out in). */
  drainMidiOut(): { system: number; frame: number; data: Uint8Array }[];
  /** Messages the engine's graph has dropped so far, a full queue on one of its wires each (cumulative, never
   *  reset): what a test holds to zero to know nothing it staged was lost on the way to a core. */
  droppedMessages(): number;
  /** Enqueue a button transition (down = press/release); a press+release around a short render is a tap. */
  pressButton(id: number, button: number, down: boolean): boolean;
  /** Write a system's latest framebuffer to `path` as an RGB24 PNG. */
  screenshot(id: number, path: string): boolean;
  setTransport(running: boolean): boolean;
  setBpm(bpm: number): boolean;
  /** The host's sample rate (Hz): what an exported WAV's header must say. */
  sampleRate(): number;
  /** Set the host sample rate (Hz). Only takes effect BEFORE any system is built (baked into cores at
   *  construct); returns false once a system exists or for a non-positive rate. */
  setSampleRate(sampleRate: number): boolean;
  /** Move the host playhead (quarter notes): a DAW's locate, which roles see as a ppqStart discontinuity. */
  setPpq(ppq: number): boolean;
  /** Live count of systems in the running plan. */
  systemCount(): number;
  /** The target the host was built for (e.g. "linux-x64-gnu13"): which bit-exact baseline it can be held to. */
  buildTarget(): string;
  /** Render `blocks` as a DAW hands them to the plugin (MIDI staged, edits drained, transport applied, `outputs` lanes
   *  rendered, the MIDI out taken). Throws with the reason when the request is refused (a frame outside its block,
   *  frames going backwards, a bad output count, a `controller` entry, or the background audio thread running);
   *  nothing renders then. */
  renderBlocks(outputs: 2 | 4 | 6 | 8, blocks: RenderBlock[]): RenderBlocksResult;
  /** Compile a kit bank through the format a package or a loaded pack registered under `id` (its app part's
   *  `kitFormats`): LSDj's `"lsdj"`, a NES cart's DMC bank under the cart's id. `spec` is the format's own (a name and
   *  its samples, each a source audio file and its effects). Resolves with the bank and, per sample, null or why it was
   *  dropped; rejects naming an id nothing registers. What a pack's CLI tool compiles through. */
  compileKitFormat<S>(id: string, spec: S): Promise<KitCompileResult>;
}

 // unreadable / corrupt archive / not a RetroPlug project

export type AudioRouting = "stereo" | "twoPerInstance" | "onePerInstance" | "channelSplit" | "pinSplit" | "stereoPinSplit";
export type MidiRouting = "sendToAll" | "fourChannelsPerInstance" | "oneChannelPerInstance" | "midiChannelToInstance";

// ─── The composition root a session drives (bootSession()). ──────────────────────────────────────────

/** Everything a session drives: the wired control plane over the real backend. `registry`/`recent`
 *  are wired for you and rarely touched directly in a ROM test. */
export interface Session {
  backend: Backend;
  project: {
    systems: SystemsStore;
    graph: EngineGraph;
    /** Drop every system and start an empty project (the per-case reset a rig needs). It also resets the project's
     *  settings, the routings included, to their defaults. */
    newProject(): void;
    /** Load a project: a thin `.rplg` (raw JSON) or an export `.rplg.zip` (PKZIP), told apart by extension, never by
     *  content (a zip masquerading as `.rplg` errors). Refuses a newer schema, and holds a project with missing files
     *  for relink. */
    load(path: string): LoadOutcome;
    /** How the project's audio is spread across the host's outputs; false when the mode is refused. */
    setAudioRouting(mode: AudioRouting): boolean;
    /** How host MIDI is routed to the systems; false when the mode is refused. */
    setMidiRouting(mode: MidiRouting): boolean;
  };
  audio: AudioDriver;
  registry: unknown;
  recent: unknown;
}

/** The engine graph a session's project renders through: opaque here, the thing `new DirectGraph(backend, graph)` shares
 *  so a graph a session builds directly is the graph its renders go through. */
export interface EngineGraph {}

/** A system a session constructs directly, for a graph of its own. */
export interface ConstructSpec {
  romPath: string;
  platform: string;
  core: string;
  embeddedRom: string;
  savPath: string | null;
  statePath: string | null;
  /** Patched ROM bytes to boot instead of reading `romPath`. */
  romBytes?: Uint8Array;
  /** Seed battery bytes, instead of `savPath`'s file (which stays the auto-save target). */
  sramBytes?: Uint8Array;
  /** Seed savestate bytes; a savestate wins over a battery, as at the core. */
  stateBytes?: Uint8Array;
  /** The system's construct-time and live settings, in its console node's labels. */
  coreConfig?: Readonly<Record<string, unknown>>;
}

/** A graph of systems a session builds directly, beside the project's own (see `Session.project.graph`). */
export declare class DirectGraph {
  constructor(backend: Backend, graph?: EngineGraph);
  ids(): number[];
  add(spec: ConstructSpec, id: number): boolean;
  replace(oldId: number, spec: ConstructSpec, id: number): boolean;
  remove(id: number): boolean;
  setRouting(routing: string): boolean;
  /** System `id`'s roles, in order, placed as the protocol nodes their kinds have, each role's config its node's
   *  settings (a role kept from the last call keeps its node and its state). A role with no node is left out, and so
   *  is one whose kind is already placed or whose node would write an input an earlier role's node writes, which
   *  `leftOut` hears of. `[]` removes every protocol node the system had. False when `id` is not placed here, or the
   *  document did not plan. */
  setPipeline(
    id: number,
    roles: { kind: string; config: Record<string, unknown> }[],
    leftOut?: (role: { kind: string; input: string | null; by: string }) => void,
  ): boolean;
  setMidiRouting(mode: string | null): boolean;
  setCoreConfig(id: number, partial: Record<string, unknown>): boolean;
  setParam(id: number, param: string, value: number): boolean;
}

/** Stand up the control plane the way every host does (backend + stores; the script nodes are built into the engine).
 *  One session at a time: every session drives the process's one engine, so a new session's first edit frees the
 *  systems earlier sessions built. */
export declare function bootSession(): Session;

/** The session's argument vector — everything after the session `.js` on the CLI
 *  (`retroplug-cli <session.js> [args...]`). Empty when absent. */
export declare function hostArgs(): string[];

/** Run a session through the control plane by PATH (`retroplug-cli <file>.js`): boots, calls `main`, and exits with its
 *  outcome (0, or 1 on a throw). For a session file, never for a test file: a test file that calls it is REFUSED (exit
 *  1 with a message) rather than exiting the harness with a pass. */
export declare function runSession(main: (session: Session) => void | Promise<void>): void;

/** Load the pack whose version folder is `dir` now: what LoadPackNowResult describes. */
export declare function loadPackNow(dir: string): Promise<LoadPackNowResult>;

// ─── Script-node tests (NodeRig over a pack's protocol part). ──────────────────────────────────────────

/** The transport a block carries: its sample rate, tempo, position at the block's start, and whether it plays. */
export interface NodeTransport {
  sampleRate: number;
  tempo: number;
  ppq: number;
  playing: boolean;
}

/** A message an events or bytes input hands a node; `data` is valid only during the process call. */
export interface NodeMessage {
  frame: number;
  data: Uint8Array;
  flags: number;
}

/** A control input's or a param's stream for one block: its start value, then its frame-ordered changes. */
export interface ControlStream {
  start: number;
  changes: readonly { frame: number; value: number }[];
}

/** The block a node's process call is handed (packages/core/ts/defineNode.ts's Block). */
export interface NodeBlock {
  frames: number;
  transport: NodeTransport;
  audio(port: string): Float32Array[];
  messages(port: string): readonly NodeMessage[];
  send(port: string, frame: number, data: ArrayLike<number>, flags?: number): boolean;
  forward(port: string, message: { frame: number; data: ArrayLike<number>; flags?: number }): boolean;
  control(id: string): ControlStream;
  emit(port: string, frame: number, value: number): boolean;
}

/** A node instance its definition's create made. */
export interface NodeInstance<S = unknown> {
  process(block: NodeBlock): void | "fault";
  activate?(sampleRate: number, maxFrames: number): boolean | void;
  portsChanged?(connected: readonly boolean[]): void;
  onSettings?(settings: S): void;
}

/** One port of a node's resolved layout. */
export interface NodePort {
  id: string;
  dir: string;
  kind: string;
  /** The queue size an events or bytes output declares (core's QueueCapacity: sizes, or one that follows an input). */
  capacity?:
    | { messages?: number; bytes?: number; match?: never }
    | { match: string; messages?: never; bytes?: never };
}

/** A node definition as core's defineNode returns it, the view a test drives: a pack's protocol part
 *  (a dynamic import of `pack:<id>/protocol`) default-exports a list of them, in its manifest's order. */
export interface DefinedNode<S> {
  id: string;
  reshapes?: true;
  parseSettings(raw: unknown): S;
  layout(settings: S): { ports: NodePort[]; params: unknown[] };
  descriptor(): { id: string; ports: NodePort[]; settings?: unknown };
  create(ctx: { settings: S; sampleRate: number; maxFrames: number }): NodeInstance<S>;
}

/** A script node driven as the script host drives one, over a stand-in for its Block (packages/testing/ts/rig.ts):
 *  settings parsed on the control side and crossed as JSON, a plan swap's onSettings only when they changed, a block
 *  that holds the node to its layout and throws once its process call has returned, and every send recorded. */
export declare class NodeRig<S> {
  node: NodeInstance<S>;
  settings: S;
  /** How many instances create made: 1, and one more for each settings change the definition does not reshape. */
  creates: number;
  /** The last block's sends, kept when its process threw. */
  last: Sent[];
  /** What each of the last block's sends was handed, index for index with `last`. */
  sources: ArrayLike<number>[];
  readonly def: DefinedNode<S>;
  readonly sampleRate: number;
  readonly maxFrames: number;
  constructor(def: DefinedNode<S>, raw?: unknown, sampleRate?: number, maxFrames?: number);
  /** New settings at a plan swap; true when the node saw the change (settings unchanged by their JSON reach no hook,
   *  and a changed layout without `reshapes` is a new instance). */
  set(raw: unknown): boolean;
  /** The layout's ports, each as `dir kind id`. */
  ports(): string[];
  /** One block, and every send it made; a throw from process is the caller's, the sends before it kept in `last`. */
  run(spec: BlockSpec): Sent[];
}

// ─── The menu model (menuModel). ─────────────────────────────────────────────────────────────────────

/** The instance menus the UI composes for this session's systems, as data, with their rows run as the menu runs them
 *  (spec/09). Loads every pack's ui part into the session first, and rejects naming a pack whose ui part did not load,
 *  since its rows would be missing. The model is a host with no devices: no N8 or Launchpad row shows and no row
 *  reaches a link. It reads the session's own stores, plus the user config, which it writes to the config folder when
 *  absent (as a first launch does). The Node addon's SDK has no menu model and rejects. */
export declare function menuModel(session: Session): Promise<MenuModel>;

// ─── Mock projects (mockProjects). ───────────────────────────────────────────────────────────────────

/** The per-system fields a live-sav edit needs. */
export interface LiveSavTarget {
  id: number;
  romPath: string;
  /** The paired-save override ("" = the suffix sibling). */
  savPath: string;
  savSuffix: number;
  roles: readonly { kind: string; config: Record<string, unknown> }[];
}

/** The mock backend: the control plane's file, memory and graph calls (a test may wrap any of them), and the mock's own
 *  seeding of files and of each system's work RAM and battery. */
export interface MockBackendView {
  readFile(path: string): Uint8Array | null;
  readRam(id: number): Uint8Array | null;
  readSram(id: number): Uint8Array | null;
  writeRam(id: number, offset: number, bytes: Uint8Array): boolean;
  /** `expect`, when given, makes the write conditional on the battery still being exactly those bytes. */
  writeSram(id: number, offset: number, bytes: Uint8Array, expect?: Uint8Array): boolean;
  /** Apply a graph document; `slots` are the systems in slot order. */
  setGraph(request: { readonly slots: readonly number[] }): { ok: boolean };
  readState(id: number): Uint8Array | null;
  unzip(bytes: Uint8Array): { name: string; bytes: Uint8Array }[] | null;
  /** Put a file at `path`. */
  seed(path: string, contents: string | Uint8Array): void;
  /** Set a system's work RAM / battery, as the cart would have left it. */
  setRam(id: number, bytes: Uint8Array): void;
  setSram(id: number, bytes: Uint8Array): void;
  bootOf(system: number): MockBootView | undefined;
}

/** A system of a mock project, as the systems store lists it: the fields a tracker-host model reads. */
export interface MockSystemEntry extends LiveSavTarget {
  /** The saved song slot a work-RAM working song came from, when known. */
  workingSlot?: TrackedSlot;
}

/** The systems store's members a tracker-host model drives. */
export interface MockSystemsStore {
  /** Load exactly `romPath` as a fresh system; its id, or null on failure. */
  addSystem(romPath: string, opts?: { explicitSav?: string }): number | null;
  /** The id `id` goes by now (a rebuild gives a system a new one); null once it is gone. */
  currentId(id: number): number | null;
  /** True while a working song is being carried across a reboot. */
  hasCarries(): boolean;
  /** True while a reset is restoring `id`'s working song. */
  isRestoringSong(id: number): boolean;
  /** Reboot `id` from the battery file at `path`; the new id, or null. */
  loadSram(id: number, path: string): number | null;
  /** Reboot `id` from the savestate file at `path`; the new id, or null. */
  loadState(id: number, path: string): number | null;
  /** Make `savPath` the battery file of `id` and reboot it from it; the new id, or null. */
  newSramAs(id: number, savPath: string): number | null;
  /** Look at every system's working song, tracking the slot an unedited one matches. */
  observeWorkingSongs(): void;
  /** The working song `id` is carrying across a reboot, or null. */
  pendingCarry(id: number): WorkingSongImage | null;
  /** The focused system, if any. */
  primary(): MockSystemEntry | undefined;
  /** Rebuild `id` in place from its sources; the new id, or null. */
  reloadSystem(id: number): number | null;
  /** Reboot `id` in place, carrying its battery forward; the new id, or null. */
  reset(id: number): number | null;
  /** Write `id`'s savestate to `path`. */
  saveState(id: number, path: string): boolean;
  /** Focus `id`. */
  setFocus(id: number): boolean;
  /** Edit one of a system's role configs. */
  setRoleConfig(id: number, roleKind: string, partial: Record<string, unknown>): boolean;
  /** Finish the working-song carries that have settled. */
  settleCarries(): void;
  /** Replace `id`'s ROM with the one at `romPath`; the new id, or null. */
  swapRom(id: number, romPath: string): number | null;
  /** The live systems, in project order. */
  systems(): MockSystemEntry[];
  /** `id`'s working song as an image, including one a reset is still carrying; null when it has none. */
  workingSongImage(id: number): WorkingSongImage | null;
}

/** The project store's members a tracker-host model drives, with its systems store. */
export interface MockProjectStore {
  readonly systems: MockSystemsStore;
  /** Write the project to `path`. */
  save(path: string): boolean;
  /** The project as an export archive; null when it cannot be built. */
  exportBytes(): Uint8Array | null;
  loadBytes(bytes: Uint8Array, baseDir?: string): LoadOutcome;
  requestSong(req: SongRequest): void;
  settleSong(): SongSettle;
  confirmSong(): void;
  cancelSong(): void;
  hasSongRequest(): boolean;
}

/** One mock project: its backend, its stores, and the tracker host's verbs bound to them. */
export interface MockProject {
  readonly backend: MockBackendView;
  readonly project: MockProjectStore;
  /** Save `sys`'s working song into its battery, as the unsaved-changes prompt's Save does. */
  saveWorkingSong(sys: LiveSavTarget): Promise<WorkingSongSave>;
  /** Apply a byte-level transform to `sys`'s live battery and reboot the cart from the result; false when it
   *  declines. */
  mutateLiveSav(sys: LiveSavTarget, fn: (sav: Uint8Array) => Uint8Array | null): boolean;
  /** True when a battery edit of `sys` would discard unsaved working-song work. */
  savEditWouldDiscard(sys: LiveSavTarget): boolean;
  /** True when loading a song into `sys` would discard unsaved working-song work. */
  songLoadWouldDiscard(sys: LiveSavTarget): boolean;
  unsavedChanges(): UnsavedItem[];
  hasUnsavedChanges(): boolean;
}

/** A session's mock projects: each `create()` a fresh backend and store graph, over the packs this context loaded. */
export interface MockProjects {
  create(): MockProject;
}

/** Mock projects: a store graph over an in-memory backend that runs no core, with the tracker host's verbs bound to it,
 *  for a test that models a tracker cart (writes its work RAM and battery itself) against the host (spec/09). The
 *  CLI binary serves them; the Node addon's SDK has none and rejects. */
export declare function mockProjects(session: Session): Promise<MockProjects>;

// ─── Timed-event scripting (Timeline + renderTimeline). ──────────────────────────────────────────────

/** A flat, absolute-ms event the player fires (authors use the builder methods, not this directly). */
export type TimelineEvent =
  | { ms: number; kind: "midi"; bytes: number[] }
  | { ms: number; kind: "press"; system: number; button: number; down: boolean }
  | { ms: number; kind: "bpm"; bpm: number }
  | { ms: number; kind: "transport"; running: boolean }
  | { ms: number; kind: "screenshot"; system: number; path: string }
  | { ms: number; kind: "at"; fn: (s: Session) => void };

/** A fluent, TS-authored timeline of timed emulator events. Every method records an event at absolute
 *  `ms` and returns `this`. */
export declare class Timeline {
  /** Stage raw MIDI bytes - global host MIDI, fanned to systems by the routing node (rp.midi.route). Any length: one
   *  channel message, a whole SysEx, or several messages as one run (a run longer than one message is
   *  broadcast unchanged and reaches the N8 FIFO byte-for-byte, in order). Throws at authoring time on an
   *  empty array or a non-byte value, so a bad message can never be dropped silently. */
  midi(ms: number, bytes: number[]): this;
  /** A System Exclusive message: `payload` (7-bit bytes, manufacturer id first) wrapped in F0 .. F7.
   *  Throws at authoring time if a payload byte has bit 7 set. */
  sysex(ms: number, payload: number[]): this;
  noteOn(ms: number, note: number, opts?: NoteOpts): this;
  noteOff(ms: number, note: number, opts?: NoteOpts): this;
  /** noteOn at `ms`, noteOff at `ms + durationMs`. */
  note(ms: number, note: number, opts: NoteOpts & { durationMs: number }): this;
  press(ms: number, system: number, button: number, down: boolean): this;
  /** Tap `button` on `system`: down at `ms`, up at `ms + holdMs` (default 50). */
  tap(ms: number, system: number, button: number, opts?: { holdMs?: number }): this;
  bpm(ms: number, bpm: number): this;
  transport(ms: number, running: boolean): this;
  screenshot(ms: number, system: number, path: string): this;
  /** Run `fn` against the live Session at `ms` — the render advances to `ms` first, so `fn` observes the
   *  core at exactly that time. The observe/assert hook (read APU/CPU/memory and `expect` on it). */
  at(ms: number, fn: (s: Session) => void): this;
  /** The events flattened to a stable ms-sorted list (insertion order breaks ties). */
  build(): TimelineEvent[];
}

/** Play `timeline` against a booted session and return the concatenated interleaved-stereo PCM.
 *  `warmupMs` renders + DISCARDS that many ms first to boot the core (n8-midi needs ~1s).
 *
 *  `invariants` install conditional watchpoints that hold for the WHOLE run, warm-up included, and
 *  THROW naming the frame position of the first violation. They own the system's breakpoint set
 *  (`setBreakpoints` replaces it wholesale), and are disarmed again when the run ends. */
export declare function renderTimeline(
  session: Session,
  timeline: Timeline,
  opts: { durationMs: number; warmupMs?: number; invariants?: TimelineInvariant[] },
): Float32Array;

/** Named button values (Right=0..Start=7) + the GBA-only L/R wire bytes. Pass to Timeline.press/tap. */
export declare const Button: Record<string, number>;

// ─── WAV encoding. ───────────────────────────────────────────────────────────────────────────────────

/** Encode interleaved PCM (as renderAudio returns it) to a 16-bit RIFF/PCM WAV. */
export declare function encodeWav(pcm: Float32Array, sampleRate?: number, channels?: number): Uint8Array;
/** Interleave K equal-length stereo streams into one 2K-channel buffer (channel order s0.L, s0.R, s1.L, ...). */
export declare function interleaveStereoStreams(streams: Float32Array[]): Float32Array;
/** Split one interleaved-stereo buffer into its two mono channels. */
export declare function deinterleaveStereo(pcm: Float32Array): [Float32Array, Float32Array];

// ─── TAP test harness. Register cases at top level; they run on a microtask, print TAP, set exit code. ──

/** Register a test case. The harness auto-runs on a microtask after the module body finishes and owns
 *  TAP output + the process exit code — do NOT wrap the body in a runSession()-style exit. */
export declare function test(name: string, fn: () => void | Promise<void>): void;

/** Abandon the current case as SKIPPED rather than passed, when a precondition it cannot control is
 *  absent (a ROM that is not built, a host capability that is not compiled in). Reported as TAP
 *  `ok N - name # SKIP reason` and counted separately, so a suite that could not run says so instead
 *  of printing a green tick.
 *
 *  It throws, so it works from inside a helper or a loop, and `return skip(...)` type-checks anywhere.
 *  Call it only from a test body, and note that any `catch` between the call and the harness swallows
 *  it — `expect().toThrow()` re-throws it for that reason. */
export declare function skip(reason: string): never;

/** Fluent assertions. Any throw fails the case (reported as TAP `not ok`). Every failure names both
 *  values (`expected > 50, got 12`), and the optional `message` is prefixed so a case with several
 *  checks says which one fired: `expect(hz, "pulse1 pitch").toBeCloseTo(440, 1)`. */
export declare function expect(actual: unknown, message?: string): {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeTruthy(): void;
  toBeFalsy(): void;
  toBeGreaterThan(bound: number): void;
  toBeGreaterThanOrEqual(bound: number): void;
  toBeLessThan(bound: number): void;
  toBeLessThanOrEqual(bound: number): void;
  /** |actual - expected| <= tolerance (an ABSOLUTE tolerance, default 1e-9 - not jest's digit count). */
  toBeCloseTo(expected: number, tolerance?: number): void;
  toThrow(match?: string | RegExp): void;
};

// ─── DSP core (F2): FFT, windows, magnitude spectrum over interleaved-stereo @44100 render output. ──────

export declare const DEFAULT_SAMPLE_RATE: number;
/** Smallest power of two >= n. */
export declare function nextPow2(n: number): number;
/** In-place radix-2 FFT; `re`/`im` must be the same power-of-two length. */
export declare function fft(re: Float64Array, im: Float64Array): void;
/** Window coefficients of length `n` (periodic form). */
export declare function windowCoeffs(type: WindowType, n: number): Float64Array;
/** De-interleave 2-channel PCM to mono (default: L+R average). */
export declare function toMono(pcm: Float32Array, opts?: { channel?: "left" | "right" | "mix" }): Float32Array;
/** A mono window of `n` samples starting at `startMs`, from interleaved-stereo PCM (zero-filled past end). */
export declare function window(pcm: Float32Array, startMs: number, n: number, sampleRate?: number): Float32Array;
/** Windowed magnitude spectrum of a mono signal (Hann by default), bins 0..N/2. */
export declare function magnitudeSpectrum(x: Float32Array, opts?: { window?: WindowType; sampleRate?: number }): Spectrum;

// ─── Pitch detection (F3): FFT + Harmonic Product Spectrum. Prefer decoded Hz (F1) when available. ──────

/** Signed cents of a measured vs expected frequency: 1200*log2(m/e). NOT octave-folded (catches octave errors). */
export declare function centsError(measuredHz: number, expectedHz: number): number;
/** Fundamental via FFT + HPS. Low default fmin so octave errors are detected, not filtered. Reliable for
 *  2A03 pulse/triangle + harmonic tones; a strongly inharmonic FM timbre (VRC7) can lock onto a partial, so
 *  for expansion-audio tuning prefer the decoded Hz (getExpansionAudioState().frequency). */
export declare function detectPitch(x: Float32Array, opts?: { sampleRate?: number; fmin?: number; fmax?: number; harmonics?: number }): PitchResult;

// ─── Timbre / quality metrics (F5). ────────────────────────────────────────────────────────────────────

/** Magnitude-weighted mean frequency in Hz ("brightness"). */
export declare function spectralCentroid(x: Float32Array, sampleRate?: number): number;
/** Sum of the magnitudes at the first `n` harmonics of `f0`. */
export declare function harmonicEnergy(x: Float32Array, f0: number, n?: number, sampleRate?: number): number;
/** Total harmonic distortion at `f0`: sqrt(sum(H2..Hn^2)) / H1. */
export declare function thd(x: Float32Array, f0: number, n?: number, sampleRate?: number): number;
/** Noise-floor level in dB: 20*log10(median/peak). Lower = cleaner. */
export declare function noiseFloorDb(x: Float32Array, sampleRate?: number): number;
/** Absolute spectral power in the [loHz, hiHz] band, in dB. */
export declare function bandEnergyDb(x: Float32Array, loHz: number, hiHz: number, sampleRate?: number): number;

// ─── Spectrogram (F4): STFT + a magma-style PNG via the host's native pngEncode. Inputs are MONO. ───────

/** STFT of a MONO signal; magDb normalized so the loudest bin is 0 dB. Bridge from a render with toMono. */
export declare function stft(mono: Float32Array, opts?: StftOpts): Stft;
/** Render a MONO signal's spectrogram to an RGBA image (time X, frequency Y, low at bottom). Pure. */
export declare function spectrogramImage(mono: Float32Array, opts?: SpectrogramOpts): RgbaImage;
/** Render a MONO signal's spectrogram and write it as a PNG via the host's native pngEncode. */
export declare function writeSpectrogramPng(backend: PngWriter, mono: Float32Array, path: string, opts?: SpectrogramOpts): boolean;

// ─── Expansion-audio register decode (F6): the drainEvents write log -> programmed per-voice values. ────

/** Reconstruct the final programmed expansion-audio registers from a drainEvents write log. Pairs with F1. */
export declare function decodeExpansionWrites(events: DebugEvent[], chip: ExpansionChip): DecodedExpansionWrites;

// ─── Tuning / timbre assertions (F7): built on F1 (decoded Hz) + F3 (detectPitch). Throw on failure. ────

/** Assert a measured pitch is within `tolCents` of `expectedHz` (feed decoded Hz F1 or detectPitch F3). */
export declare function assertInTune(measuredHz: number, expectedHz: number, opts?: { tolCents?: number }): void;
/** Detect a mono buffer's pitch and assert it is within `tolCents` of `expectedHz`. */
export declare function assertPitchInTune(mono: Float32Array, expectedHz: number, opts?: { tolCents?: number; sampleRate?: number; fmin?: number; fmax?: number; minConfidence?: number }): void;
/** A stable spectral fingerprint (normalized log-band dB vector) for golden-audio regression. */
export declare function spectralFingerprint(mono: Float32Array, opts?: { bands?: number; sampleRate?: number; fmin?: number; fmax?: number }): number[];
/** Assert a render's fingerprint has not drifted from `golden` by more than `tol` dB in any band. */
export declare function assertFingerprint(mono: Float32Array, golden: number[], tol?: number, opts?: { bands?: number; sampleRate?: number; fmin?: number; fmax?: number }): void;

// ─── The Everdrive N8 Pro over USB (connectN8), and keeping the event loop alive. ────────────────────────────────────

export interface N8LoadOptions {
  /** Local ROM bytes to upload to usb-games/<romName>. Omit to boot an existing SD path (sdPath). */
  romBytes?: Uint8Array;
  /** Upload target basename under usb-games/ (required with romBytes): a plain file name. */
  romName?: string;
  /** Boot a ROM already on the SD card by its SD path (instead of uploading). */
  sdPath?: string;
  /** Battery save (.srm) to restore via the menu's per-game slot before the game boots. */
  srm?: Uint8Array;
}
/** Open the N8 and run the connect handshake. Throws if there is no N8, its port cannot be opened (a port another
 *  process holds fails the open with "the serial port <p> is busy"), or it does not answer. A call that fails on the
 *  line leaves the next one to drain the line and re-run the handshake first. */
export declare function connectN8(opts?: N8ConnectOptions): N8Device;
/** Keep the session's event loop running until `tjs.exit()`. A session otherwise gets a short bounded run, so a timer
 *  or an awaited child process (`tjs.spawn(...).wait()`) may never complete. Call once, up front. A test file needs no
 *  call: it is held open from its first `test()` until it has reported, and `retroplug-cli test --timeout` bounds it.
 *  An error nothing catches still ends the session, kept alive or not, with exit 1 and its text, unless the session
 *  calls `tjs.exit()` in the same loop turn (the error is then lost). */
export declare function keepAlive(): void;

// ─── A pack's ROM rules (pack.json's romRules): the grammar and the matcher the offers run. ─────────────────────────

/** The good rules of a list, in order, at most 32, each a fresh object of the known keys; a non-array is `[]`.
 *  `platforms` is the pack's `provides.platforms`. */
export declare function parseRomRules(list: unknown, platforms: readonly string[]): RomRule[];
/** The problems of a whole `romRules` list, as text; `[]` when it is good. `platforms` is the pack's
 *  `provides.platforms`. */
export declare function romRulesProblems(list: unknown, platforms: readonly string[]): string[];
/** The indexes of the rules a file matches: its extension is one of the rule's, and its bytes tests and find hold. */
export declare function matchRules(rules: readonly RomRule[], path: string, reader: RomReader): Promise<number[]>;
/** A reader over bytes in memory. */
export declare function memoryReader(bytes: Uint8Array): RomReader;
/** The knobs the shell hands a system node of `type` for a core config, read from the console descriptors this
 *  session holds (a loaded pack's included): a setting the node would refuse is left out, a construct-time field it
 *  would refuse takes the node's default, and `gainDb` is the `gain` param. */
export declare function systemKnobs(system: {
  type: string;
  coreConfig?: Readonly<Record<string, unknown>>;
  gainDb?: number;
}): SystemKnobs;
/** The fields of `config` the node of `type` declares but would refuse as written, with their values: a setting field
 *  whose value fails its check, a construct-time field it would refuse, or a param that is not a finite number. A field
 *  the node does not declare is never named. */
export declare function droppedKnobs(type: string, config: Readonly<Record<string, unknown>>): [string, unknown][];

// #region generated by tools/gen-sdk-types.mjs: edit the source it names, then run pnpm gen:sdk-types

// from packages/retroplug/src/backend.ts

/** One 2A03 square (pulse) channel. `frequency` is decoded Hz; gate "is it sounding" on
 *  `period > 0 && envelopeOutput > 0`; `enabled` is only the $4015 switch.
 *
 *  The envelope, three ways. `envelopeVolume` is the $4000 low nibble as written: the level in
 *  constant-volume mode, but the DECAY PERIOD in hardware-envelope mode (`constantVolume` false), where a
 *  ROM wanting the fastest decay writes 0 and the field reads 0 while a note is plainly audible.
 *  `envelopeLevel` is the envelope unit's live decay counter (15 at (re)trigger, counting down, wrapping
 *  back to 15 while `envelopeLoop` is set). `envelopeOutput` is what the mixer actually multiplies by:
 *  `envelopeVolume` in constant mode, `envelopeLevel` in envelope mode, 0 once the length counter has run
 *  out - "the note kept its level" reads from this one. */
export interface ApuSquareState {
  enabled: boolean;
  period: number;
  timer: number;
  duty: number;
  outputVolume: number;
  frequency: number;
  lengthCounter: number;
  constantVolume: boolean;
  envelopeVolume: number;
  envelopeLevel: number;
  envelopeOutput: number;
  envelopeLoop: boolean;
  sweepEnabled: boolean;
  sweepNegate: boolean;
  sweepPeriod: number;
  sweepShift: number;
}

/** The triangle channel: fixed amplitude (no envelope/velocity). Gate on `period > 0 && lengthCounter > 0`. */
export interface ApuTriangleState {
  enabled: boolean;
  period: number;
  timer: number;
  outputVolume: number;
  frequency: number;
  lengthCounter: number;
  linearCounter: number;
}

export interface ApuNoiseState {
  enabled: boolean;
  period: number;
  timer: number;
  outputVolume: number;
  frequency: number;
  lengthCounter: number;
  modeFlag: boolean;
  constantVolume: boolean;
  /** The $400C low nibble as written; see ApuSquareState for the three envelope fields. */
  envelopeVolume: number;
  envelopeLevel: number;
  envelopeOutput: number;
  envelopeLoop: boolean;
}

export interface ApuDmcState {
  enabled: boolean;
  sampleAddr: number;
  sampleLength: number;
  bytesRemaining: number;
  period: number;
  outputVolume: number;
  loop: boolean;
  irqEnabled: boolean;
  sampleRate: number;
}

/** The decoded NES APU snapshot (`getApuState`). */
export interface ApuState {
  pulse1: ApuSquareState;
  pulse2: ApuSquareState;
  triangle: ApuTriangleState;
  noise: ApuNoiseState;
  dmc: ApuDmcState;
}

/** One expansion-audio voice (`getExpansionAudioState`). Superset across chips: a field is populated
 *  when meaningful and 0/false otherwise. `volume` is normalized 0 (silent) .. 15 (loudest) across all
 *  chips; `period` is the chip-native pitch register. `frequency` is the decoded output pitch in Hz (the
 *  expansion analogue of `ApuSquareState.frequency`) - computed from the pitch register regardless of
 *  audibility, so gate "sounding" on `enabled`/`volume` and read `frequency` for "what pitch"; it is 0
 *  only when the pitch is undefined (a zero timer/fnum). Every pitch/volume field is the PROGRAMMED
 *  register - read straight from the chip's register file, so two reads of one held note agree; only
 *  `outputLevel` is live. `waveLength`/`activeChannels`/`waveAddress` are the N163's other pitch terms
 *  and its wave-RAM start (the same values `N163VoiceWrite` reconstructs from the write log; 0 for other
 *  chips). `constantOutput` (VRC6 "ignore duty" → DC/no tone), `instrument` (VRC7 patch) and `volume`
 *  are the diagnostic fields. */
export interface ExpansionAudioChannel {
  enabled: boolean;
  volume: number;          // 0 = silent .. 15 = loudest (uniform across chips)
  outputLevel: number;     // live decoded output magnitude; 0 = silent right now
  period: number;          // chip-native pitch (VRC6/5B timer, N163 18-bit, VRC7 fnum)
  frequency: number;       // decoded output pitch in Hz (0 when undefined)
  block: number;           // VRC7 octave 0-7 (0 for others)
  duty: number;            // VRC6 pulse duty 0-7 (0 for others)
  constantOutput: boolean; // VRC6 pulse "ignore duty" mode → DC, no tone
  instrument: number;      // VRC7 patch 0=custom, 1-15 ROM (0 for others)
  waveLength: number;      // N163: active wave length in samples (0 for others)
  activeChannels: number;  // N163: enabled channel count 1-8 (0 for others)
  waveAddress: number;     // N163: wave RAM start sample 0-255 (0 for others)
}

/** The decoded NES expansion-audio snapshot (`getExpansionAudioState`). `chip` is the active chip
 *  ("none" when the cart has no expansion sound); `channels` are its voices in chip order. MMC5 reports
 *  [pulse1, pulse2, pcm]: the pulses like the 2A03's (`period`/`frequency`/`duty`, `volume` = the
 *  envelope's effective output 0-15, 0 once the length counter is out), and the PCM channel's 8-bit
 *  $5011 DAC level in `outputLevel` (`volume` = that level scaled to 0-15; `enabled` while write mode is
 *  selected). */
export interface ExpansionAudioState {
  chip: "none" | "vrc6" | "vrc7" | "s5b" | "n163" | "mmc5" | string;
  channels: ExpansionAudioChannel[];
}

/** The NES PPU state snapshot (`getPpuState`).
 *  `scanline` is -1..260 (-1 = pre-render), `cycle` 0..340, `frameCount` > 0 once the core has
 *  advanced. `control`/`mask`/`status` are the $2000/$2001/$2002 register bytes; `scrollX` the fine-X
 *  scroll; `videoRamAddr`/`tmpVideoRamAddr` the current/temp VRAM addresses (v/t); `writeToggle` the
 *  $2005/$2006 write latch (w); `spriteRamAddr` the $2003 OAM address. */
export interface PpuState {
  scanline: number;
  cycle: number;
  frameCount: number;
  control: number;
  mask: number;
  status: number;
  scrollX: number;
  videoRamAddr: number;
  tmpVideoRamAddr: number;
  writeToggle: boolean;
  spriteRamAddr: number;
  /** 32-byte palette RAM ($3F00-$3F1F): [0] = universal background color, [1..] the bg/sprite palettes. */
  paletteRam: Uint8Array;
  /** A fast video mode's frames since power-on: lite (nothing redrawn), full, partial, and lite frames a mid-frame
   *  change turned partial. Zero on a core without one; while it runs exact, every frame is full. */
  fastLite: number;
  fastFull: number;
  fastPartial: number;
  fastConverted: number;
}

/** One named CPU register (`getCpuRegisters`). `value` is zero-extended to 32 bits; `bits` is the real
 *  width. NES (6502) reports `a/x/y/sp/ps` (8-bit) + `pc` (16-bit). */
export interface CpuRegister {
  name: string;
  value: number;
  bits: number;
}

/** Depths of the core's host↔cartridge transport plus what it has lost (`getCoreTransportStats`). On
 *  the NES: the EverDrive FIFO's wire stage and its fifo_a, whose capacity is `rxCapacity` (0 =
 *  unbounded, so `droppedBytes` can only ever be 0). Byte counts, cumulative for `droppedBytes`. */
export interface CoreTransportStats {
  rxDepth: number;
  rxCapacity: number;
  droppedBytes: number;
  wirePending: number;
  txDepth: number;
  /** BlipToaster's reliable link (NES; 0 when off): frames sent, and frames re-sent because the ROM's ack showed them
   *  lost - on NTSC, the bytes a DMC-DMA halt took that the link recovered. */
  linkFrames: number;
  linkResent: number;
}

/** One NES event-viewer event (`drainEvents`): a register access / NMI / IRQ / DMA read. `frame` is
 *  the event manager's own frame counter (it increments where the log rotates, the pre-render line - NOT
 *  `PpuState.frameCount`, which increments 21 scanlines earlier), so `frame:scanline:cycle` is a stable
 *  identity for an event across polls. `type` is the DebugEventType ordinal (0=Register, 1=Nmi, 2=Irq,
 *  3=Breakpoint, 4=BgColorChange, 5=SpriteZeroHit, 6=DmcDmaRead, 7=DmaRead); `operationType` the
 *  MemoryOperationType ordinal (0=Read, 1=Write, ...); `value` is -1 for a read with no captured value. */
export interface DebugEvent {
  type: number;
  operationType: number;
  address: number;
  value: number;
  programCounter: number;
  scanline: number;
  cycle: number;
  frame: number;
}

/** A breakpoint to install via `setBreakpoints`. `type` is
 *  "execute" (break when PC enters `[start,end]`) / "read" / "write" (break on a CPU access to the
 *  range). `end` defaults to `start` (single address); `condition` is an optional condition expression
 *  (e.g. "Y == 0"), empty for unconditional. */
export interface Breakpoint {
  type: "execute" | "read" | "write";
  start: number;
  end?: number;
  condition?: string;
}

/** Result of a step (`stepInto`/`stepOver`/`stepOut`) or `runUntilBreak`. `broke` is false when nothing
 *  fired (no debug target / cycle cap); `pc` is the triggering address (runUntilBreak) or the new PC
 *  (step); `breakpointId` is the hit breakpoint index, or -1 for a step / the cap. */
export interface BreakInfo {
  broke: boolean;
  pc: number;
  breakpointId: number;
}

/** One breakpoint firing recorded PASSIVELY during an ordinary render (`drainBreakHits`). `pc` and
 *  `cpuCycle` are sampled just AFTER the triggering instruction (the convention `runUntilBreak`
 *  documents), `address`/`value` are the access that tripped it (`value` -1 when it carried none), and
 *  `scanline`/`cycle` say where in the frame it happened, which is how "did this ROM touch the PPU
 *  outside vblank" gets asked. Two hits' `cpuCycle` subtract to a duration. */
export interface BreakHit {
  breakpointId: number;
  pc: number;
  address: number;
  value: number;
  scanline: number;
  cycle: number;
  cpuCycle: number;
  isWrite: boolean;
}

/** What one `drainBreakHits` returns. `overflow` is how many firings were seen beyond the capture cap:
 *  non-zero means the invariant was violated more often than could be recorded, which is not the same answer
 *  as an invariant that held. */
export interface BreakHitBatch {
  hits: BreakHit[];
  overflow: number;
}

/** One row of the execution trace (`readTrace`, most-recent first). `pc` is the instruction address;
 *  `text` is the formatted disassembly + register state the core logged for it. */
export interface TraceLine {
  pc: number;
  text: string;
}

/** One function's profiler sample (`readProfile`). `address` is the absolute ROM offset the profiler
 *  keys on; `label` is the resolved symbol name (empty until labels load). `exclusiveCycles` is time in
 *  the function itself (the bottleneck signal); `inclusiveCycles` counts callees too. */
export interface ProfiledFunction {
  address: number;
  label: string;
  exclusiveCycles: number;
  inclusiveCycles: number;
  callCount: number;
  minCycles: number;
  maxCycles: number;
}

/** One disassembled instruction (`disassemble`). `address` is the CPU address; `text` is the mnemonic +
 *  operands (symbol-resolved once labels load); `bytes` is the machine bytes as hex. */
export interface DisasmLine {
  address: number;
  text: string;
  bytes: string;
}

/** One call-stack frame (`getCallStack`, outermost first). `address` is the entered function's address;
 *  `label` is its resolved symbol (empty until labels load). */
export interface CallFrame {
  address: number;
  label: string;
}

/** One system's video frame for display: raw XRGB8888 pixels (`width*height*4` bytes). `published` is false, and
 *  `pixels` empty, until the core has rendered a frame. */
export interface FrameData {
  width: number;
  height: number;
  published: boolean;
  pixels: Uint8Array;
  /** Changes whenever a new frame is published. */
  version?: number;
  /** The frame is still the one at the version a display poll asked about (`pixels` empty). */
  unchanged?: boolean;
}

// from packages/retroplug/src/audioDriver.ts

/** One host block for `renderBlocks`: what a DAW hands the plugin per process call. */
export interface RenderBlock {
  /** 1..8192. */
  frames: number;
  /** Host MIDI at frames inside the block, staged in list order; frames may tie but never go backwards. */
  midi?: { frame: number; bytes: number[] }[];
  /** Control-surface messages (a Launchpad pad press). The CLI has no harness surface and refuses controller traffic,
   *  so under retroplug-cli `renderBlocks` throws on a block that carries any. */
  controller?: number[][];
  /** Transport, applied after the block's queued edits drain and before it renders. */
  playing?: boolean;
  bpm?: number;
  /** A locate (quarter notes). */
  ppq?: number;
}

export interface RenderBlocksResult {
  /** Planar f32, one per output, each the whole run long. */
  lanes: Float32Array[];
  /** The host MIDI out, tagged with the index of the block that emitted it. */
  midiOut: { block: number; system: number; frame: number; data: Uint8Array }[];
}

// from packages/core/ts/host.ts

/** A decoded RGBA8888 image (`pngDecode`); `rgba` is `width*height*4` bytes, row-major, top-to-bottom. */
export interface PngImageData {
  width: number;
  height: number;
  rgba: Uint8Array;
}

// from packages/core/ts/offlineJob.ts

/** How a file input's frame cap scales a frame count at a kit rate to the decoded rate: LSDj's window computes it in
 *  float with the ratio first ("float-ratio"), risa's in double with the product first ("double-scale"). */
export type OfflineCapArithmetic = "float-ratio" | "double-scale";

/** A file input's cap: at most `frames` frames at `rate`, scaled to the decoded rate as `arithmetic` says. */
export interface OfflineCap {
  frames: number;
  rate: number;
  arithmetic: OfflineCapArithmetic;
}

/** Audio the call carries: interleaved, `channels` wide, at `rate`. */
export interface OfflineSamplesInput {
  samples: Float32Array;
  channels: number;
  rate: number;
}

/** A file native decodes (the kit compiler's decode: mono, at the file's own rate) and windows: from `offset`
 *  (clamped to the end), `length` frames (absent or 0: to the end), at most the cap. */
export interface OfflineFileInput {
  path: string;
  offset?: number;
  length?: number;
  cap?: OfflineCap;
}

export type OfflineInput = OfflineSamplesInput | OfflineFileInput;

/** An empty buffer the document's recorder writes. */
export interface OfflineOutput {
  channels: number;
  frames: number;
  rate: number;
}

/** A job: `document` (a graph document's JSON, as setGraph takes it; absent for none, so the job returns its inputs)
 *  run for `frames` frames at `rate`, over its inputs then its outputs, which the document names res:1, res:2 and on
 *  (offlineInputRef, offlineOutputRef). `returns` names the handles whose buffers come back, every output by
 *  default. */
export interface OfflineRunRequest {
  document?: string;
  inputs?: OfflineInput[];
  outputs?: OfflineOutput[];
  returns?: number[];
  frames: number;
  rate: number;
}

/** A returned buffer: interleaved, `channels` x `frames` at `rate`, and whether any sample is not finite (native reads
 *  it as it copies the samples out, which is far cheaper than a scan here). */
export interface OfflineBuffer {
  handle: number;
  channels: number;
  frames: number;
  rate: number;
  samples: Float32Array;
  nonFinite: boolean;
}

/** What a file input decoded to and kept: the decoded rate and length, the window's length (0: an empty window, an
 *  input no resource names), and whether a sample the window kept is not finite. */
export interface OfflineInputReport {
  handle: number;
  decodedRate: number;
  decodedFrames: number;
  frames: number;
  nonFinite: boolean;
}

/** A finished job: the buffers `returns` named, in that order, and the file inputs' reports. */
export interface OfflineRunResult {
  buffers: OfflineBuffer[];
  inputs: OfflineInputReport[];
  /** How many times a node's guard replaced what its kernel would have computed during the run (a biquad reset, a
   *  dither restart; native's rp.host.guards/1), and the first one's reason ("" for none). The job completed either
   *  way: whether a guard's output is acceptable is the caller's call (a kit compile refuses it). */
  guardsFired: number;
  guardReason: string;
}

// from packages/dsp/ts/kitContract.ts

/** A compiled kit: the bank, and each spec sample's reason in spec order, null exactly when the bank holds that
 *  sample whole. A reason is a failure (the slot is empty), or why a slot that compiled is still empty or short (an
 *  LSDj window with nothing to pack, a bank that ran out of room); a sample past the bank's slot count is not
 *  compiled, and its reason says so. */
export interface KitCompileResult {
  bytes: Uint8Array;
  errors: (string | null)[];
}

// from packages/retroplug/src/systemsStore.ts

/** loadRom outcome: defer to a sibling project, a built system, or a failure. */
export type LoadResult = { deferredProject: string } | { system: number } | null;

// from packages/retroplug/src/graph/systemResources.ts

/** A system's resources, as the store counts them: the engine's resource ids (not paths) of the ROM its core boots from
 *  and the seeds it may start from, the battery, the savestate, or both (the core applies the battery first, and the
 *  savestate wins). */
export interface SystemResources {
  rom: number;
  sram?: number;
  state?: number;
}

// from packages/retroplug/src/graph/buildGraph.ts

/** A system node's knobs as the shell builds its document: its live settings, its construct-time fields (each in
 *  full, the node's default where the config holds none it takes) and its params. */
export interface SystemKnobs {
  settings: Record<string, unknown>;
  construct: Record<string, unknown>;
  params: Record<string, number>;
}

// from packages/retroplug/src/projectStore.ts

/** What a project load answered. */
export type LoadOutcome =
  | { kind: "loaded"; systems: number; missingPacks?: MissingPack[] } // missingPacks: present when any is missing
  | { kind: "incompatible" } // schema stamped newer than this build
  | { kind: "missing"; missing: MissingFile[] } // needs relink before it can apply
  | { kind: "error" }; // unreadable / corrupt archive / not a RetroPlug project

/** A song the user asked to have loaded into the primary cart, parked until the cart can take it.
 *  By NAME (what a Recent row carries) or by catalog INDEX (what a Songs-menu row carries - exact under
 *  duplicate names, where a name resolves to the first). */
export interface SongRequest {
  name?: string;
  index?: number;
  /** The system to load into; unset means the primary one. */
  systemId?: number;
  /** Whether discarding unsaved working-song work has already been agreed to. */
  confirmed: boolean;
}

/** What `settleSong` did with the parked request this time. */
export type SongSettle =
  | "idle" // nothing requested
  | "waiting" // the cart cannot take it yet, or a discard confirm is pending - ask again next frame
  | "loaded" // the song is in the cart and its Recent row is recorded
  | "dropped" // nothing to do, or it could not be done (no cart, no catalog, song gone, budget spent)
  | { kind: "discard"; song: string; working: string }; // loading would destroy unsaved work - confirmSong() or cancelSong()

// from packages/retroplug/src/projectMissing.ts

/** A file a project names that is not there: which system (by its index in the file), what it was, and the path. */
export interface MissingFile {
  systemIndex: number;
  itemKind: "rom" | "sram";
  path: string;
}

// from packages/retroplug/src/packs/needs.ts

/** A pack a loaded project needs and the host does not have usable: one pack (or, with no provenance, one platform or
 *  kind), and what it covers. */
export interface MissingPack {
  /** The pack's id, or `<what>:<key>` for a need the file names no pack for. */
  readonly id: string;
  readonly name: string;
  readonly version?: string;
  readonly status: "missing" | "refused";
  readonly reason?: string;
  readonly needsUpdate?: boolean;
  /** The placeholder systems that need it, and the live systems' roles. */
  readonly systems: number;
  readonly roles: number;
}

// from packages/retroplug/src/packs/loadPackNow.ts

/** Load the pack whose version folder is `dir` into this session now (docs/downloadable-packs-m3-design.md section 7):
 *  the next system booted sees what it provides, and an open project's placeholders it provides come alive. Resolves to
 *  `{ loaded: <pack id> }` once the host and this session's loader both took the pack, or `{ refused: <why> }` (the
 *  host's refusal, or this session's loader's for a part that throws, a manifest that does not hold or a load past its
 *  budget); never rejects. The Node addon's SDK loads no pack and answers a
 *  refusal. */
export type LoadPackNowResult = { loaded: string } | { refused: string };

// from packages/retroplug/src/packs/resolve/romRules.ts

export interface BytesTest { readonly at: number; readonly hex: string }

export interface FindTest { readonly text?: string; readonly hex?: string; readonly within: readonly [number, number] }

export interface RomRule {
  readonly platform?: string;
  readonly extensions: readonly string[];
  readonly bytes?: readonly BytesTest[];
  readonly find?: FindTest;
}

// from packages/retroplug/src/packs/resolve/matchRom.ts

export interface RomReader {
  /** Up to `length` bytes from `offset`; fewer at the end of the file. */
  read(offset: number, length: number): Promise<Uint8Array>;
}

// from packages/retroplug/src/menuModelTypes.ts

/** A verb of an actionCycler row, in the order Left/Right walks them. */
export interface MenuVerb {
  readonly id: string;
  readonly label: string;
  readonly keepOpen?: true;
}

/** A prompt row's overlay: what it asks, what it starts with, and how a keystroke is cased. */
export interface MenuPrompt {
  readonly title: string;
  readonly initial?: string;
  readonly hint?: string;
  readonly confirm?: true;
  readonly casing?: "mixed" | "upper";
}

/** One row of the composed menu, MenuItem's fields (packages/ui/ts/menu/menuTree.ts) without its callbacks. A flag is
 *  present only when true, as the item builders attach them. */
export interface MenuNode {
  readonly id: string;
  readonly label: string;
  readonly kind: "action" | "submenu" | "separator" | "cycler" | "actionCycler" | "capture" | "prompt";
  readonly disabled?: true;
  readonly keepOpen?: true;
  readonly warn?: true;
  readonly children?: readonly MenuNode[];
  readonly actions?: readonly MenuVerb[];
  readonly prompt?: MenuPrompt;
}

/** A system's instance menu: its title and rows. */
export interface MenuSnapshot {
  readonly title: string;
  readonly items: readonly MenuNode[];
}

/** How a row is run: the answers to the file dialogs it opens, in order; a dialog with no answer left is cancelled. */
export interface MenuRunOptions {
  readonly browse?: string | null | readonly (string | null)[];
}

/** A file dialog a row opened, with the options it opened with. */
export interface MenuDialog {
  readonly title: string;
  readonly patterns: readonly string[];
  readonly saving?: boolean;
  readonly defaultName?: string;
  readonly startDir?: string;
  readonly directory?: boolean;
}

/** MIDI a row staged at one node, by the node's raw id (`sys-<id>`, `cart-<id>`). */
export interface MenuStaged {
  readonly nodeId: string;
  readonly bytes: readonly number[];
}

/** What running a row did. */
export interface MenuRunResult {
  /** The id the anchored system goes by now (a rebuild gives it a new one); null once it is gone. */
  readonly system: number | null;
  /** Whether the menu stays open after the row, by the menu's rule (a verb's own keepOpen, else its row's). */
  readonly keepOpen: boolean;
  readonly dialogs: readonly MenuDialog[];
  readonly staged: readonly MenuStaged[];
  /** A prompt's answer: null accepted, a string the error its overlay would show. Absent for any other row. */
  readonly error?: string | null;
}

/** The instance menus of a session's systems, rebuilt from the stores on every call, as the UI rebuilds them per
 *  render. Rows are addressed by id (a composed menu's ids are unique); a verb of an actionCycler row by its own id. */
export interface MenuModel {
  /** System `systemId`'s instance menu. An id a rebuild replaced is followed; an absent one throws. */
  instance(systemId: number): MenuSnapshot;
  /** Enter on a row: an action's or a cycler's onSelect, a submenu's onOpen, an actionCycler's first verb, or the verb
   *  `id` names. Refuses a disabled or absent row, a prompt and a capture. */
  select(systemId: number, id: string, opts?: MenuRunOptions): Promise<MenuRunResult>;
  /** Left (-1) or Right (1) on a cycler. */
  cycle(systemId: number, id: string, dir: 1 | -1, opts?: MenuRunOptions): Promise<MenuRunResult>;
  /** Type `value` into a prompt row, through its casing and its filter, and confirm it. `value` replaces the field
   *  (as if it had been cleared first); a yes/no prompt takes no keys, so it confirms its `initial` (or "") whatever
   *  `value` is. */
  confirm(systemId: number, id: string, value: string, opts?: MenuRunOptions): Promise<MenuRunResult>;
  /** The project's own settings (layout, routings, zoom, its sections), as a plain JSON copy: read-only, so a test can
   *  hold that a row wrote none. */
  projectSettings(): Record<string, unknown>;
}

// from packages/retroplug/src/mockProjectTypes.ts

/** What the mock recorded of a system it built: the savestate and battery it was seeded with. */
export interface MockBootView {
  readonly stateBytes?: Uint8Array;
  readonly sramBytes?: Uint8Array;
}

// from packages/retroplug/src/unsavedChanges.ts

/** One unsaved thing: the project file, or one system's battery or working song. `path` is "" for a project that has
 *  never been saved; `isNew` marks a battery whose `.sav` is not on disk yet; `newSlot` says Save will add a song as a
 *  new slot; `blocked` is why Save cannot store it. */
export type UnsavedItem =
  | { kind: "project"; path: string }
  | { kind: "sram"; id: number; savPath: string; isNew: boolean }
  // A working song outside the battery. Save writes it INTO the battery (then the `.sav`), so `savPath`
  // is where it ends up; `blocked` is why Save cannot store it, when it cannot.
  // `newSlot` says Save will ADD it as a new song rather than write back over the slot it came from.
  | { kind: "song"; id: number; name: string; savPath: string; newSlot: boolean; blocked?: "full" | "format" | "corrupt" };

// from packages/retroplug/src/tracker/liveSav.ts

/** What saving one system's working song into its battery did. "clean" - nothing to save (the console
 *  keeps its song in the battery, or the song is already saved); "saved" - it is in the live battery (at `index`,
 *  and whether it `replaced` a slot), which the caller's battery flush then writes to the `.sav`; otherwise why it
 *  could not be. */
export type WorkingSongSave =
  | { kind: "clean" }
  | { kind: "saved"; index: number; replaced: boolean }
  | { kind: "refused"; reason: "full" | "format" | "corrupt" | "unwritable" | "busy" };

// from packages/tracker/ts/songCatalog.ts

/** Which saved slot a working song belongs to: its index AND a fingerprint of the song that slot held
 *  when it was tracked. The index alone is not enough - the cart's own FILES screen deletes and
 *  renumbers - so a slot only counts while it still holds that exact song. */
export interface TrackedSlot {
  index: number;
  fingerprint: number;
  /** How many songs the catalog held when this was tracked - which bounds where an in-cart delete above
   *  the slot can have shifted it to (see the catalog's save target). Absent: never relocate. */
  count?: number;
  /** A fingerprint of the slots ABOVE `index` when tracked. Unchanged means nothing above was deleted, so
   *  the song cannot have shifted at all - even if its own slot was cleared. Absent: never relocate. */
  above?: number;
}

/** A tracker cart's working song as a value: lifted out of work RAM (not the battery), with the per-song metadata the
 *  cart keeps beside it and the cart's own unsaved flag. Version-independent, so it outlives the core it was read from:
 *  a reset carries one across the reboot, and saving it into the battery needs nothing else. */
export interface WorkingSongImage {
  block: Uint8Array;
  /** The cart's raw name bytes, verbatim (padding included). */
  name: Uint8Array;
  echo: Uint8Array;
  /** The cart's "changed since the last save or load" flag. */
  edited: boolean;
  /** The cart's live OPTIONS (palette, sync, ...), which its own SAVE persists alongside the song. */
  settings?: Uint8Array;
  /** Whether the cart's transport was running when this was read - playback rewrites part of the song by
   *  itself, and only then can a change be that rather than an edit or a load. */
  playing?: boolean;
  /** The saved slot this song was loaded from or last saved into, when the host knows it - what Save
   *  writes back over. Absent means a new song as far as the host can tell, and Save appends. */
  slot?: TrackedSlot;
}

// from packages/testing/ts/rig.ts

/** An input message as a test writes it. */
export interface In {
  frame: number;
  data: number[];
  flags?: number;
}

/** One send, in the order the node made it. */
export interface Sent {
  port: string;
  /** The frame the node sent. */
  frame: number;
  /** The frame the port's queue holds it at: raised to the last one sent on the port this block. */
  queued: number;
  data: number[];
  flags: number;
}

/** One block a test runs: its length, its transport (stopped at 0 ppq, 120 bpm and 44.1 kHz unless given), its inputs'
 *  messages and its controls' streams, by port. */
export interface BlockSpec {
  frames: number;
  playing?: boolean;
  ppq?: number;
  tempo?: number;
  sampleRate?: number;
  inputs?: Record<string, readonly In[]>;
  controls?: Record<string, ControlStream>;
}

// from packages/retroplug/cli/timeline.ts

/** Note options: `channel` is 1-based (default 1); `velocity` 0..127 (default 100). */
export interface NoteOpts {
  channel?: number; // 1-based (default 1)
  velocity?: number; // 0..127 (default 100)
}

/** A continuous invariant to hold for the whole run. Name the variable with `symbol` (resolved through
 *  `symbolAddress`, so the test must have called `loadLabels` first) or give an `address`; bound it with
 *  `max` / `min` / `equals`, or pass a raw debugger `condition` for anything those don't cover.
 *
 *  It compiles to a conditional WRITE watchpoint, so it is checked on every write the ROM makes rather
 *  than at the moments a test happens to sample, which is the difference between catching a transient
 *  and hoping a `Timeline.at()` lands on it. A violation fails the run and reports the frame, scanline and value it
 *  fired at. */
export interface TimelineInvariant {
  system: number;
  symbol?: string;
  address?: number;
  end?: number;
  max?: number;
  min?: number;
  equals?: number;
  condition?: string;
  /** Shown in the failure message instead of the symbol/address, when a raw condition needs a name. */
  label?: string;
}

// from packages/retroplug/cli/dsp.ts

export type WindowType = "hann" | "hamming" | "blackman" | "rect";

export interface Spectrum {
  freqs: Float32Array;    // bin center frequencies in Hz, bins 0..N/2
  mag: Float32Array;      // magnitude per bin (|X|), bins 0..N/2
  sampleRate: number;
  binHz: number;          // sampleRate / fftSize
}

// from packages/retroplug/cli/pitch.ts

export interface PitchResult {
  hz: number;          // fundamental in Hz; 0 when no confident pitch (e.g. silence)
  cents: number;       // signed cents from the nearest equal-tempered note (A440 grid); NaN when hz==0
  confidence: number;  // 0..1 - how dominant the HPS peak is over the spectrum
  harmonics: number;   // how many harmonics reinforced the estimate (actually carried energy at it)
}

// from packages/retroplug/cli/spectrogram.ts

export interface StftOpts {
  fftSize?: number;    // default 2048
  hopMs?: number;      // default ~10 ms
  sampleRate?: number; // default 44100
  window?: WindowType; // default "hann"
}

export interface Stft {
  times: Float32Array;    // frame center times in seconds
  freqs: Float32Array;    // bin center frequencies in Hz (0..fftSize/2)
  magDb: Float32Array[];  // per-frame magnitude in dB relative to the global peak (<= 0)
  binHz: number;
}

export interface SpectrogramOpts extends StftOpts {
  fmax?: number;         // top of the frequency axis, default 8000
  logFreq?: boolean;     // log frequency axis (default true - musically meaningful)
  db?: [number, number]; // dB range mapped to the colormap, default [-90, 0]
  width?: number;        // default = number of STFT frames
  height?: number;       // default 256
}

export interface RgbaImage { width: number; height: number; rgba: Uint8Array; }

/** Minimal host seam: the native PNG encoder + file writer (a structural subset of Backend). */
export interface PngWriter {
  pngEncode(width: number, height: number, rgba: Uint8Array): Uint8Array | null;
  writeFile(path: string, bytes: Uint8Array): boolean;
}

// from packages/retroplug/cli/reg-decode.ts

export type ExpansionChip = "vrc6" | "vrc7" | "s5b" | "n163";

export interface Vrc6VoiceWrite {
  channel: number;         // 0 pulse1, 1 pulse2, 2 saw
  kind: "pulse" | "saw";
  freqReg: number;         // 12-bit timer (the `period` F1 reports)
  enabled: boolean;        // channel enable bit
  volume: number;          // pulse: 0-15 volume; saw: 0-63 accumulator rate
  duty: number;            // pulse duty 0-7 (0 for saw)
  ignoreDuty: boolean;     // pulse "ignore duty" -> DC, no tone (false for saw)
  freqShift: number;       // shared $9003 shift 0/4/8 (right-shifts the timer)
  haltAudio: boolean;      // shared $9003 halt bit
}

export interface Vrc7VoiceWrite {
  channel: number;         // 0..5
  fnum: number;            // 9-bit F-number (the `period` F1 reports)
  block: number;           // 3-bit octave
  key: boolean;            // key-on bit
  inst: number;            // patch 0=custom, 1-15 ROM
  volume: number;          // 0-15 (register is attenuation; this is loud-scale, 15 loudest)
}

export interface S5bVoiceWrite {
  channel: number;         // 0..2
  period: number;          // 12-bit tone period (the `period` F1 reports)
  volume: number;          // 4-bit
  toneEnabled: boolean;    // mixer tone-enable (active-low bit in reg 7)
}

export interface N163VoiceWrite {
  channel: number;         // 0..7 (hardware slot)
  enabled: boolean;        // in the active set (top numChannels slots) and sound not disabled
  freqReg: number;         // 18-bit frequency register (the `period` F1 reports)
  waveLen: number;         // active wave length in samples = 256 - (reg & 0xFC)
  waveAddr: number;        // wave start offset in the 4-bit-sample RAM
  volume: number;          // 4-bit
  numChannels: number;     // enabled voice count 1-8 (chip-global)
}

export interface DecodedExpansionWrites {
  vrc6?: Vrc6VoiceWrite[];
  vrc7?: Vrc7VoiceWrite[];
  s5b?: S5bVoiceWrite[];
  n163?: N163VoiceWrite[];
}

// from packages/n8/ts/device.ts

export interface N8ConnectOptions {
  /** Serial port to open. Omitted = the first port whose VID:PID is the N8 Pro's (38df:0017). */
  serial?: string;
  /** Handshake timeout, ms. */
  timeoutMs?: number;
}

export interface N8Device {
  /** The serial port in use. */
  readonly port: string;
  /** Upload and boot a ROM by driving the N8's menu. Only works AT the menu: with a game running the menu is not there
   *  to answer, and the call times out (2 s). Power-cycle first (the cart cannot reset the console). NOT a way to ask
   *  "is a game running?": its first act is to send the menu's probe bytes ("*t") through the cart FIFO, and a running
   *  game reads those as its own input. `romName` must be a plain file name. */
  load(opts: N8LoadOptions): { bootPath: string; mapIndex: number };
  /** List a directory on the card ("/" or "" is the root). */
  listDir(path: string): N8DirEntry[];
  /** Read a whole file off the card. Slow: a USB round trip a 512-byte block. */
  readFile(path: string): Uint8Array;
  /** Write a whole file to the card, creating missing parent directories. No reboot needed. */
  writeFile(path: string, bytes: Uint8Array): void;
  makeDir(path: string): void;
  /** Delete a file or an empty directory. Permanent. */
  deleteFile(path: string): void;
  /** The live sniffer region (512 bytes: mapper registers, the $4000-$401F mirror at +$080, OAM...), the same bytes
   *  `n8-load --sniff-raw` writes. A system-region read, NOT a cart DMA, so it never disturbs a running game. */
  sniffRaw(): Uint8Array;
  /** Push raw bytes into the cart FIFO, where a running ROM reads them at $40F0. */
  writeFifo(bytes: Uint8Array): void;
  /** Release the port. Any later call on this device throws. */
  close(): void;
}

// from packages/n8/ts/index.ts

/** One SD-card directory entry (from listDir). */
export interface N8DirEntry {
  name: string;
  size: number;
  isDir: boolean;
}

// #endregion
