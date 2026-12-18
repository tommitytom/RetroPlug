// The public authoring surface of the retroplug-cli test SDK: one barrel that re-exports everything a
// ROM developer needs to drive a system and assert on its state. tools/build-cli-sdk.mjs esbuilds this
// into a single self-contained ESM (retroplug-cli.js; the script nodes are the binary's own) plus a rolled-up
// retroplug-cli.d.ts, shipped to consumer repos (e.g. bliptoaster) so they author tests with only esbuild
// (bundle) + tsc (typecheck) — no copy of this package's src/ tree.
//
// Keep this the SSOT for what's "public": adding a symbol here widens the SDK; nothing else does.

import { openN8Device, type N8ConnectOptions, type N8Device } from "@retroplug/n8/device";
import { makeCall } from "../src/rpcClient";
import type { Session } from "./session";
import type { MenuModel } from "../src/menuModelTypes";
import type { MockProjects } from "../src/mockProjectTypes";

// `runSession` is for a SESSION FILE run by path (`retroplug-cli <file>.js`), which is how the example sessions are
// written: it boots the control plane, runs the callback and exits with its outcome. A TEST file must not call it - it
// would exit the process and preempt the harness, reporting a false pass - so a test uses `test()`/`bootSession()`, and
// runSession refuses outright (exit 1, with a message) when this process has registered a test case.
export { bootSession, hostArgs, runSession } from "./session";
export type { Session } from "./session";

export { Timeline, renderTimeline, Button } from "./timeline";
export type { TimelineEvent, TimelineInvariant, NoteOpts } from "./timeline";

// Types (and the `MemoryRegion` value) the shipped declaration describes and this barrel did not always export, so the
// file that calls itself the SSOT was not one. All are reachable from a consumer's tests through the .d.ts; exporting
// them here is what lets sdkSurfaceCheck compare the two sides at all.
export type { CoreTransportStats, BreakHit, BreakHitBatch, PngImageData, FrameData } from "../src/backend";
export type { LoadResult, SystemsStore, SystemView } from "../src/systemsStore";
export type { SystemResources } from "../src/graph/systemResources";
export type { LoadOutcome } from "../src/projectStore";
export type { MissingFile } from "../src/projectMissing";
export type { MissingPack } from "../src/packs/needs";
export type { AudioDriver, RenderBlock, RenderBlocksResult } from "../src/audioDriver";
export type { AudioRouting } from "../src/settingsEnums";
// The kit compile a pack's tool runs (audio.compileKitFormat) and the offline runner a pack's DMC compiler takes
// (backend.offlineRun), with the job's request, result and handle types.
export type { KitCompileResult } from "@retroplug/dsp/kitContract";
export type {
  OfflineBuffer, OfflineCap, OfflineCapArithmetic, OfflineFileInput, OfflineInput, OfflineInputReport, OfflineOutput,
  OfflineRunRequest, OfflineRunResult, OfflineSamplesInput,
} from "@retroplug/core/offlineJob";
export type { OfflineRunHandle } from "../src/offline";
export type { MidiRouting } from "@retroplug/core/midiRouting";
export { MemoryRegion } from "../src/backend";

export { encodeWav, interleaveStereoStreams, deinterleaveStereo } from "./wav";

// A graph of systems a session builds directly, beside the project's own (`s.project.graph`), for a session that
// constructs its systems rather than loading them from a document (the link-cable example does).
export { DirectGraph } from "../src/graph/directGraph";

// A script node driven as the script host drives one (packages/testing/ts/rig.ts), for a pack's own node tests. The
// node a test drives is its pack's: `(await import("pack:<id>/protocol")).default` is the protocol half's definitions
// in its manifest's order, each carrying the pack's own bundled copy of core's node API, which is the copy the pack
// ships. So the SDK serves the rig and declares the node types it drives, and defines no node of its own.
export { NodeRig } from "@retroplug/testing/rig";
export type { BlockSpec, In, Sent } from "@retroplug/testing/rig";

export { test, expect, skip } from "@retroplug/testing";

// The Everdrive N8 Pro, and the event loop a script that awaits anything needs. The device is the n8 pack's
// (@retroplug/n8/device), over this process's RPC call, made when a script connects; keepAlive is the session's own,
// which the CLI's long-running tools call too.
export function connectN8(opts?: N8ConnectOptions): N8Device {
  return openN8Device(makeCall(), opts);
}
export type { N8ConnectOptions, N8Device, N8LoadOptions, N8DirEntry } from "@retroplug/n8/device";
export { keepAlive } from "./session";
export { loadPackNow } from "../src/packs/loadPackNow";
export type { LoadPackNowResult } from "../src/packs/loadPackNow";
// The shell's knob answers: what a system node of a type carries of a core config (its live settings, its
// construct-time fields, its params) and which fields it would refuse as written. A console pack's repo records them
// for its own node types.
export { systemKnobs, droppedKnobs } from "../src/graph/buildGraph";
export type { SystemKnobs } from "../src/graph/buildGraph";

// The instance menu the UI composes, as data, with its rows run (docs/downloadable-packs-part6b1-plan.md). Its host,
// rp:menu (ui/headless/menuHost.ts), sits in the CLI's module table and is imported by name, so this module carries
// no UI code and a session that never asks pays only its deserialise. The Node addon's SDK has no such host and
// rejects.
const importByName = (name: string): Promise<unknown> => import(name);
export async function menuModel(session: Session): Promise<MenuModel> {
  let host: { openMenuModel(session: Session): Promise<MenuModel> };
  try {
    host = (await importByName("rp:menu")) as typeof host;
  } catch (e) {
    throw new Error("menuModel: this host serves no menu model (the retroplug-cli binary's rp:menu does; the Node " +
      `addon's SDK has none): ${e instanceof Error ? e.message : String(e)}`);
  }
  return host.openMenuModel(session);
}
export type {
  MenuDialog, MenuModel, MenuNode, MenuPrompt, MenuRunOptions, MenuRunResult, MenuSnapshot, MenuStaged, MenuVerb,
} from "../src/menuModelTypes";

// Mock projects (docs/downloadable-packs-part6c1-plan.md): a store graph over an in-memory backend that runs no core,
// with the tracker host's verbs bound to it, for a test that models a tracker cart against the host. Its host, rp:mock
// (testing/mockHost.ts), sits in the CLI's module table and is imported by name, as rp:menu is; the Node addon's SDK
// has none and rejects.
export async function mockProjects(session: Session): Promise<MockProjects> {
  let host: { openMockProjects(session: Session): Promise<MockProjects> };
  try {
    host = (await importByName("rp:mock")) as typeof host;
  } catch (e) {
    throw new Error("mockProjects: this host serves no mock projects (the retroplug-cli binary's rp:mock does; the " +
      `Node addon's SDK has none): ${e instanceof Error ? e.message : String(e)}`);
  }
  return host.openMockProjects(session);
}
export type {
  MockBackendView, MockBootView, MockProject, MockProjects, MockProjectStore, MockSystemsStore,
} from "../src/mockProjectTypes";

// Audio analysis DSP for tuning/timbre verification (F2-F7). Pure TS over rendered PCM; prefer the decoded
// Hz readouts (getExpansionAudioState().frequency / getApuState) for pitch when available - these are the
// black-box path plus the ergonomic assertions on top.
export {
  DEFAULT_SAMPLE_RATE, nextPow2, fft, windowCoeffs, toMono, window, magnitudeSpectrum,
} from "./dsp";
export type { WindowType, Spectrum } from "./dsp";

export { detectPitch, centsError } from "./pitch";
export type { PitchResult } from "./pitch";

export { spectralCentroid, harmonicEnergy, thd, noiseFloorDb, bandEnergyDb } from "./spectral-metrics";

export { stft, spectrogramImage, writeSpectrogramPng } from "./spectrogram";
export type { StftOpts, Stft, SpectrogramOpts, RgbaImage, PngWriter } from "./spectrogram";

export { decodeExpansionWrites } from "./reg-decode";
export type {
  ExpansionChip, Vrc6VoiceWrite, Vrc7VoiceWrite, S5bVoiceWrite, N163VoiceWrite, DecodedExpansionWrites,
} from "./reg-decode";

export { assertInTune, assertPitchInTune, spectralFingerprint, assertFingerprint } from "./audio-assert";

// A pack's ROM rules (pack.json's romRules, docs/downloadable-packs-part5-design.md section 1): the grammar and the
// matcher the offers run, so a pack's own test can hold its rules to its detectors.
export { parseRomRules, romRulesProblems } from "../src/packs/resolve/romRules";
export type { RomRule, BytesTest, FindTest } from "../src/packs/resolve/romRules";
export { matchRules, memoryReader } from "../src/packs/resolve/matchRom";
export type { RomReader } from "../src/packs/resolve/matchRom";

// Live-core read types (getApuState / getPpuState / getCpuRegisters / drainEvents). NES-only today;
// the shapes mirror the native reflect-cpp structs field-for-field.
export type {
  Backend,
  ApuState,
  ApuSquareState,
  ApuTriangleState,
  ApuNoiseState,
  ApuDmcState,
  ExpansionAudioState,
  ExpansionAudioChannel,
  PpuState,
  CpuRegister,
  DebugEvent,
  // Debugger + profiler (breakpoints / stepping / trace / disassembly / call stack / profiling).
  Breakpoint,
  BreakInfo,
  TraceLine,
  ProfiledFunction,
  DisasmLine,
  CallFrame,
} from "../src/backend";
