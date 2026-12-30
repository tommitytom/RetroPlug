// Compile-only. Nothing imports this and it is never bundled; its whole job is to make the shipped
// SDK declaration file (`cli/sdk-types.d.ts`) fail `pnpm typecheck` when it drifts from the
// implementation it describes.
//
// That file is hand-written but for its generated region (tools/gen-sdk-types.mjs), and consumers reach it
// through a tsconfig `paths` entry rather than by compiling our source, so only this file checks it. It has
// shipped out of step twice: once with `deleteFile` / `listDir` / `rename` implemented but undeclared, and once with
// `TimelineInvariant` declared but `renderTimeline`'s own signature still missing `invariants` -
// which type-checks fine HERE, because the app compiles against the real modules, and only breaks in
// a consumer's editor. This file compiles against the DECLARATION, via the same `retroplug-cli`
// specifier they use.
//
// Two things are checked, and the hand-written usage below is only the second of them.
//
// The FIRST is a direct comparison of the two surfaces, which is what this file was missing: everything
// here used to resolve through the `retroplug-cli` specifier, i.e. the declaration on both sides, so no
// drift between the declaration and the implementation could be seen at all. Nine types were declared
// and not exported from the barrel that calls itself the SSOT, and that is exactly the class of drift
// this file exists to catch.
//
// Every generated type needs an `Exact<>` line here: the generator refuses one without it.
//
// Add a line here whenever you add to the SDK surface. It costs one line and turns a defect a
// consumer has to report into a build failure.
import type * as Dts from "retroplug-cli";
import type * as Sdk from "./sdk";
import type { ConstructSpec as RealConstructSpec } from "../src/backend";
import type { EngineGraph as RealEngineGraph } from "../src/engineGraph";
import type { SongRequest as RealSongRequest, SongSettle as RealSongSettle } from "../src/projectStore";
import type { LiveSavTarget as RealLiveSavTarget, WorkingSongSave as RealWorkingSongSave } from "../src/tracker/liveSav";
import type { UnsavedItem as RealUnsavedItem } from "../src/unsavedChanges";
import type { TrackedSlot as RealTrackedSlot, WorkingSongImage as RealWorkingSongImage } from "@retroplug/tracker/songCatalog";
import { bootSession as realBootSession, DirectGraph } from "./sdk";
import { consoleDescriptors, registeredRealCarts } from "../src/consoles";
import {
  bootSession,
  MemoryRegion,
  hostArgs,
  Timeline,
  renderTimeline,
  skip,
  interleaveStereoStreams,
  deinterleaveStereo,
  connectN8,
  keepAlive,
  menuModel,
  mockProjects,
  type AudioRouting,
  type BreakHitBatch,
  type CoreTransportStats,
  type FrameData,
  type LoadOutcome,
  type MidiRouting,
  type N8Device,
  type N8DirEntry,
  type N8LoadOptions,
  type RenderBlock,
  type RenderBlocksResult,
  type SystemResources,
  type SystemView,
  type TimelineInvariant,
} from "retroplug-cli";


// ── The surfaces, compared ────────────────────────────────────────────────────────────────────────

/** Fails to compile unless the argument resolves to exactly `true`.
 *
 *  A mismatch yields the MESSAGE rather than `false`, because the message is what the compiler then
 *  prints: `Type '"AudioDriver: ..."' does not satisfy the constraint 'true'` tells the next person
 *  what drifted, where a bare `false` sends them to read this file first. It must not yield `never`
 *  either - `never extends true` is TRUE, so a `never` would quietly satisfy the assertion. */
type Assert<T extends true> = T;
type Covers<A, B, Msg extends string> = [A] extends [B] ? true : Msg;
// IDENTITY, not mutual assignability. Assignability both ways passes a `readonly` dropped on one side, an optional
// parameter added, a parameter type widened (method parameters are bivariant) and a required argument made optional:
// each a declaration a consumer compiles against and the implementation does not honour. Two generic functions are
// mutually assignable only when the types are identical, which is the standard way to ask the compiler that question.
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Exact<A, B, Msg extends string> =
  Same<A, B> extends true ? true : `${Msg}: the declaration and the implementation are not the same type`;

// Values: the NAME sets, two-way, so the declaration can neither omit an export nor invent one. This is
// deliberately not a comparison of the types behind those names, because the declaration is a curated
// NARROWER view on purpose - its `Backend` omits methods a ROM author has no use for - so neither
// direction of a type-level namespace comparison can hold, and demanding one would only pressure the
// declaration into growing surface nobody wants. A missing or invented NAME is always a defect, and it
// is the drift that has actually shipped: `deleteFile` / `listDir` / `rename` were implemented and
// undeclared, and a consumer had to report it.
export type _NoUndeclaredValues = Assert<
  Covers<keyof typeof Sdk, keyof typeof Dts, "cli/sdk.ts exports a value cli/sdk-types.d.ts does not declare">
>;
export type _NoPhantomValues = Assert<
  Covers<keyof typeof Dts, keyof typeof Sdk, "cli/sdk-types.d.ts declares a value cli/sdk.ts does not export">
>;

// Plain data types: exact. A drifted field on either side is a consumer's compile error otherwise.
export type _CoreTransportStats = Assert<Exact<Sdk.CoreTransportStats, Dts.CoreTransportStats, "CoreTransportStats">>;
export type _BreakHit = Assert<Exact<Sdk.BreakHit, Dts.BreakHit, "BreakHit">>;
export type _BreakHitBatch = Assert<Exact<Sdk.BreakHitBatch, Dts.BreakHitBatch, "BreakHitBatch">>;
export type _TimelineInvariant = Assert<Exact<Sdk.TimelineInvariant, Dts.TimelineInvariant, "TimelineInvariant">>;
export type _PngImageData = Assert<Exact<Sdk.PngImageData, Dts.PngImageData, "PngImageData">>;
export type _LoadResult = Assert<Exact<Sdk.LoadResult, Dts.LoadResult, "LoadResult">>;
export type _FrameData = Assert<Exact<Sdk.FrameData, Dts.FrameData, "FrameData">>;
export type _PpuState = Assert<Exact<Sdk.PpuState, Dts.PpuState, "PpuState">>;
export type _RenderBlock = Assert<Exact<Sdk.RenderBlock, Dts.RenderBlock, "RenderBlock">>;
export type _RenderBlocksResult = Assert<Exact<Sdk.RenderBlocksResult, Dts.RenderBlocksResult, "RenderBlocksResult">>;
export type _AudioRouting = Assert<Exact<Sdk.AudioRouting, Dts.AudioRouting, "AudioRouting">>;
export type _KitCompileResult = Assert<Exact<Sdk.KitCompileResult, Dts.KitCompileResult, "KitCompileResult">>;
export type _OfflineCapArithmetic = Assert<
  Exact<Sdk.OfflineCapArithmetic, Dts.OfflineCapArithmetic, "OfflineCapArithmetic">
>;
export type _OfflineCap = Assert<Exact<Sdk.OfflineCap, Dts.OfflineCap, "OfflineCap">>;
export type _OfflineSamplesInput = Assert<
  Exact<Sdk.OfflineSamplesInput, Dts.OfflineSamplesInput, "OfflineSamplesInput">
>;
export type _OfflineFileInput = Assert<Exact<Sdk.OfflineFileInput, Dts.OfflineFileInput, "OfflineFileInput">>;
export type _OfflineInput = Assert<Exact<Sdk.OfflineInput, Dts.OfflineInput, "OfflineInput">>;
export type _OfflineOutput = Assert<Exact<Sdk.OfflineOutput, Dts.OfflineOutput, "OfflineOutput">>;
export type _OfflineRunRequest = Assert<Exact<Sdk.OfflineRunRequest, Dts.OfflineRunRequest, "OfflineRunRequest">>;
export type _OfflineBuffer = Assert<Exact<Sdk.OfflineBuffer, Dts.OfflineBuffer, "OfflineBuffer">>;
export type _OfflineInputReport = Assert<
  Exact<Sdk.OfflineInputReport, Dts.OfflineInputReport, "OfflineInputReport">
>;
export type _OfflineRunResult = Assert<Exact<Sdk.OfflineRunResult, Dts.OfflineRunResult, "OfflineRunResult">>;
export type _OfflineRunHandle = Assert<Exact<Sdk.OfflineRunHandle, Dts.OfflineRunHandle, "OfflineRunHandle">>;
export type _MidiRouting = Assert<Exact<Sdk.MidiRouting, Dts.MidiRouting, "MidiRouting">>;
export type _SystemResources = Assert<Exact<Sdk.SystemResources, Dts.SystemResources, "SystemResources">>;
export type _LoadOutcome = Assert<Exact<Sdk.LoadOutcome, Dts.LoadOutcome, "LoadOutcome">>;
export type _MissingFile = Assert<Exact<Sdk.MissingFile, Dts.MissingFile, "MissingFile">>;
export type _MissingPack = Assert<Exact<Sdk.MissingPack, Dts.MissingPack, "MissingPack">>;
export type _MemoryRegion = Assert<Exact<typeof Sdk.MemoryRegion, typeof Dts.MemoryRegion, "MemoryRegion">>;
export type _NoteOpts = Assert<Exact<Sdk.NoteOpts, Dts.NoteOpts, "NoteOpts">>;
// The N8 surface is declared WHOLE, not as a subset, so all four are exact, and the two functions by signature: the
// name sets above only prove they exist.
export type _N8ConnectOptions = Assert<Exact<Sdk.N8ConnectOptions, Dts.N8ConnectOptions, "N8ConnectOptions">>;
export type _N8LoadOptions = Assert<Exact<Sdk.N8LoadOptions, Dts.N8LoadOptions, "N8LoadOptions">>;
export type _N8DirEntry = Assert<Exact<Sdk.N8DirEntry, Dts.N8DirEntry, "N8DirEntry">>;
export type _N8Device = Assert<Exact<Sdk.N8Device, Dts.N8Device, "N8Device">>;
export type _connectN8 = Assert<Exact<typeof Sdk.connectN8, typeof Dts.connectN8, "connectN8">>;
export type _keepAlive = Assert<Exact<typeof Sdk.keepAlive, typeof Dts.keepAlive, "keepAlive">>;
// The ROM rule grammar and matcher: the types by shape, the four functions by signature.
export type _RomRule = Assert<Exact<Sdk.RomRule, Dts.RomRule, "RomRule">>;
export type _BytesTest = Assert<Exact<Sdk.BytesTest, Dts.BytesTest, "BytesTest">>;
export type _FindTest = Assert<Exact<Sdk.FindTest, Dts.FindTest, "FindTest">>;
export type _RomReader = Assert<Exact<Sdk.RomReader, Dts.RomReader, "RomReader">>;
export type _parseRomRules = Assert<Exact<typeof Sdk.parseRomRules, typeof Dts.parseRomRules, "parseRomRules">>;
export type _romRulesProblems = Assert<
  Exact<typeof Sdk.romRulesProblems, typeof Dts.romRulesProblems, "romRulesProblems">>;
export type _matchRules = Assert<Exact<typeof Sdk.matchRules, typeof Dts.matchRules, "matchRules">>;
export type _memoryReader = Assert<Exact<typeof Sdk.memoryReader, typeof Dts.memoryReader, "memoryReader">>;
// The shell's knob answers: the data shape exactly, the two functions by signature.
export type _SystemKnobs = Assert<Exact<Sdk.SystemKnobs, Dts.SystemKnobs, "SystemKnobs">>;
export type _systemKnobs = Assert<Exact<typeof Sdk.systemKnobs, typeof Dts.systemKnobs, "systemKnobs">>;
export type _droppedKnobs = Assert<Exact<typeof Sdk.droppedKnobs, typeof Dts.droppedKnobs, "droppedKnobs">>;
// The menu model: its shapes exactly; the function by its use below, since its session is the declared one there.
export type _MenuVerb = Assert<Exact<Sdk.MenuVerb, Dts.MenuVerb, "MenuVerb">>;
export type _MenuPrompt = Assert<Exact<Sdk.MenuPrompt, Dts.MenuPrompt, "MenuPrompt">>;
export type _MenuNode = Assert<Exact<Sdk.MenuNode, Dts.MenuNode, "MenuNode">>;
export type _MenuSnapshot = Assert<Exact<Sdk.MenuSnapshot, Dts.MenuSnapshot, "MenuSnapshot">>;
export type _MenuRunOptions = Assert<Exact<Sdk.MenuRunOptions, Dts.MenuRunOptions, "MenuRunOptions">>;
export type _MenuDialog = Assert<Exact<Sdk.MenuDialog, Dts.MenuDialog, "MenuDialog">>;
export type _MenuStaged = Assert<Exact<Sdk.MenuStaged, Dts.MenuStaged, "MenuStaged">>;
export type _MenuRunResult = Assert<Exact<Sdk.MenuRunResult, Dts.MenuRunResult, "MenuRunResult">>;
export type _MenuModel = Assert<Exact<Sdk.MenuModel, Dts.MenuModel, "MenuModel">>;
// Every other type the declaration mirrors.
export type _ApuSquareState = Assert<Exact<Sdk.ApuSquareState, Dts.ApuSquareState, "ApuSquareState">>;
export type _ApuTriangleState = Assert<Exact<Sdk.ApuTriangleState, Dts.ApuTriangleState, "ApuTriangleState">>;
export type _ApuNoiseState = Assert<Exact<Sdk.ApuNoiseState, Dts.ApuNoiseState, "ApuNoiseState">>;
export type _ApuDmcState = Assert<Exact<Sdk.ApuDmcState, Dts.ApuDmcState, "ApuDmcState">>;
export type _ApuState = Assert<Exact<Sdk.ApuState, Dts.ApuState, "ApuState">>;
export type _ExpansionAudioChannel = Assert<
  Exact<Sdk.ExpansionAudioChannel, Dts.ExpansionAudioChannel, "ExpansionAudioChannel">
>;
export type _ExpansionAudioState = Assert<
  Exact<Sdk.ExpansionAudioState, Dts.ExpansionAudioState, "ExpansionAudioState">
>;
export type _CpuRegister = Assert<Exact<Sdk.CpuRegister, Dts.CpuRegister, "CpuRegister">>;
export type _DebugEvent = Assert<Exact<Sdk.DebugEvent, Dts.DebugEvent, "DebugEvent">>;
export type _Breakpoint = Assert<Exact<Sdk.Breakpoint, Dts.Breakpoint, "Breakpoint">>;
export type _BreakInfo = Assert<Exact<Sdk.BreakInfo, Dts.BreakInfo, "BreakInfo">>;
export type _TraceLine = Assert<Exact<Sdk.TraceLine, Dts.TraceLine, "TraceLine">>;
export type _ProfiledFunction = Assert<Exact<Sdk.ProfiledFunction, Dts.ProfiledFunction, "ProfiledFunction">>;
export type _DisasmLine = Assert<Exact<Sdk.DisasmLine, Dts.DisasmLine, "DisasmLine">>;
export type _CallFrame = Assert<Exact<Sdk.CallFrame, Dts.CallFrame, "CallFrame">>;
export type _LoadPackNowResult = Assert<Exact<Sdk.LoadPackNowResult, Dts.LoadPackNowResult, "LoadPackNowResult">>;
export type _MockBootView = Assert<Exact<Sdk.MockBootView, Dts.MockBootView, "MockBootView">>;
export type _WindowType = Assert<Exact<Sdk.WindowType, Dts.WindowType, "WindowType">>;
export type _Spectrum = Assert<Exact<Sdk.Spectrum, Dts.Spectrum, "Spectrum">>;
export type _PitchResult = Assert<Exact<Sdk.PitchResult, Dts.PitchResult, "PitchResult">>;
export type _StftOpts = Assert<Exact<Sdk.StftOpts, Dts.StftOpts, "StftOpts">>;
export type _Stft = Assert<Exact<Sdk.Stft, Dts.Stft, "Stft">>;
export type _SpectrogramOpts = Assert<Exact<Sdk.SpectrogramOpts, Dts.SpectrogramOpts, "SpectrogramOpts">>;
export type _RgbaImage = Assert<Exact<Sdk.RgbaImage, Dts.RgbaImage, "RgbaImage">>;
export type _PngWriter = Assert<Exact<Sdk.PngWriter, Dts.PngWriter, "PngWriter">>;
export type _ExpansionChip = Assert<Exact<Sdk.ExpansionChip, Dts.ExpansionChip, "ExpansionChip">>;
export type _Vrc6VoiceWrite = Assert<Exact<Sdk.Vrc6VoiceWrite, Dts.Vrc6VoiceWrite, "Vrc6VoiceWrite">>;
export type _Vrc7VoiceWrite = Assert<Exact<Sdk.Vrc7VoiceWrite, Dts.Vrc7VoiceWrite, "Vrc7VoiceWrite">>;
export type _S5bVoiceWrite = Assert<Exact<Sdk.S5bVoiceWrite, Dts.S5bVoiceWrite, "S5bVoiceWrite">>;
export type _N163VoiceWrite = Assert<Exact<Sdk.N163VoiceWrite, Dts.N163VoiceWrite, "N163VoiceWrite">>;
export type _DecodedExpansionWrites = Assert<
  Exact<Sdk.DecodedExpansionWrites, Dts.DecodedExpansionWrites, "DecodedExpansionWrites">
>;
// Mock projects: the real shapes cover the declared ones (the declaration is a curated view: a store member's real
// parameter types are wider than the views it declares), and the function by its use below.
// The plain data shapes are held exactly, from their own source files (none of them is exported by cli/sdk.ts).
export type _TrackedSlot = Assert<Exact<RealTrackedSlot, Dts.TrackedSlot, "TrackedSlot">>;
export type _WorkingSongImage = Assert<Exact<RealWorkingSongImage, Dts.WorkingSongImage, "WorkingSongImage">>;
export type _LiveSavTarget = Assert<Exact<RealLiveSavTarget, Dts.LiveSavTarget, "LiveSavTarget">>;
export type _WorkingSongSave = Assert<Exact<RealWorkingSongSave, Dts.WorkingSongSave, "WorkingSongSave">>;
export type _UnsavedItem = Assert<Exact<RealUnsavedItem, Dts.UnsavedItem, "UnsavedItem">>;
export type _SongRequest = Assert<Exact<RealSongRequest, Dts.SongRequest, "SongRequest">>;
export type _SongSettle = Assert<Exact<RealSongSettle, Dts.SongSettle, "SongSettle">>;
export type _MockProjects = Assert<
  Covers<Sdk.MockProjects, Dts.MockProjects, "MockProjects: the declaration describes a member the host does not build">
>;
export type _MockProject = Assert<
  Covers<Sdk.MockProject, Dts.MockProject, "MockProject: the declaration describes a member the host does not build">
>;
// The node rig: its data shapes exactly, the class and the definition it drives one-way (the declaration is a curated
// view of core's defineNode types, which cli/ may not import: the real definition type is read off the class).
type RealDefinedNode = ConstructorParameters<typeof Sdk.NodeRig<{ machine: string }>>[0];
export type _In = Assert<Exact<Sdk.In, Dts.In, "In">>;
export type _Sent = Assert<Exact<Sdk.Sent, Dts.Sent, "Sent">>;
export type _BlockSpec = Assert<Exact<Sdk.BlockSpec, Dts.BlockSpec, "BlockSpec">>;
export type _DefinedNode = Assert<
  Covers<RealDefinedNode, Dts.DefinedNode<{ machine: string }>,
    "DefinedNode: the declaration describes a member core's node definitions do not have">
>;
export type _NodePortCapacity = Assert<
  Exact<NonNullable<ReturnType<RealDefinedNode["layout"]>["ports"][number]["capacity"]>,
    NonNullable<Dts.NodePort["capacity"]>, "NodePort.capacity">
>;
export type _NodeRig = Assert<
  Covers<InstanceType<typeof Sdk.NodeRig>, InstanceType<typeof Dts.NodeRig>,
    "NodeRig: the declaration describes a member the class does not have">
>;
export type _NodeRigCtorArity = Assert<
  Exact<ConstructorParameters<typeof Sdk.NodeRig>["length"], ConstructorParameters<typeof Dts.NodeRig>["length"],
    "NodeRig's constructor takes a different number of arguments than the declaration says">
>;

// The class, the spec, the graph type and the three callables are compared shape by shape rather than name by name.
// The class is one-way (the declaration is a curated view: `setRouting` widens the real routing union to `string`),
// the graph type stays opaque on purpose, `ConstructSpec` keeps every real field with its own optionality while
// declaring `platform` and `core` as plain strings, and the two pure helpers and the session runner must agree exactly.
export type _DirectGraphCtorArity = Assert<
  Exact<ConstructorParameters<typeof Sdk.DirectGraph>["length"], ConstructorParameters<typeof Dts.DirectGraph>["length"],
    "DirectGraph's constructor takes a different number of arguments than the declaration says">
>;
export type _DirectGraph = Assert<
  Covers<InstanceType<typeof Sdk.DirectGraph>, InstanceType<typeof Dts.DirectGraph>,
    "DirectGraph: the declaration describes a member the class does not have">
>;
export type _ConstructSpec = Assert<
  Covers<RealConstructSpec, Dts.ConstructSpec,
    "ConstructSpec: the declaration describes a field the real spec does not have">
>;
// The four optional fields above are the ones that drifted once (`ConstructSpec`'s additions), and a one-way check cannot
// see a field the declaration DROPS or makes `never` (an omitted optional field still satisfies the wider real type).
// So the key set is exact both ways, and every value is compared both ways except the two the declaration widens on
// purpose: `platform` and `core` are plain strings there, because a consumer must not import the registry's id types.
export type _ConstructSpecKeys = Assert<
  Exact<keyof RealConstructSpec, keyof Dts.ConstructSpec, "ConstructSpec's fields">
>;
type ConstructSpecValue<K extends keyof RealConstructSpec> =
  Exact<RealConstructSpec[K], Dts.ConstructSpec[K], `ConstructSpec.${K & string}`>;
export type _ConstructSpecValues = Assert<
  [
    ConstructSpecValue<"romPath">, ConstructSpecValue<"embeddedRom">, ConstructSpecValue<"savPath">,
    ConstructSpecValue<"statePath">, ConstructSpecValue<"romBytes">, ConstructSpecValue<"sramBytes">,
    ConstructSpecValue<"stateBytes">, ConstructSpecValue<"coreConfig">,
  ] extends [true, true, true, true, true, true, true, true] ? true : "ConstructSpec: a field's type drifted"
>;
export type _EngineGraphOpaque = Assert<
  keyof Dts.EngineGraph extends never ? true : "EngineGraph: the declaration names a member, so it is no longer opaque"
>;
export type _EngineGraph = Assert<
  Covers<RealEngineGraph, Dts.EngineGraph, "EngineGraph: the real graph does not satisfy the declared one">
>;
export type _RunSessionArity = Assert<
  Exact<Parameters<typeof Sdk.runSession>["length"], Parameters<typeof Dts.runSession>["length"],
    "runSession takes a different number of arguments than the declaration says">
>;
export type _RunSessionReturn = Assert<
  Exact<ReturnType<typeof Sdk.runSession>, ReturnType<typeof Dts.runSession>, "runSession's return type">
>;
export type _RunSessionArg = Assert<
  Covers<Parameters<typeof Dts.runSession>, Parameters<typeof Sdk.runSession>,
    "runSession: the declaration's callback does not match the implementation's">
>;
export type _DirectGraphSetPipelineArgs = Assert<
  Covers<Parameters<Dts.DirectGraph["setPipeline"]>, Parameters<Sdk.DirectGraph["setPipeline"]>,
    "DirectGraph.setPipeline: the declaration's arguments do not match the implementation's">
>;
export type _Interleave = Assert<
  Exact<Parameters<typeof Sdk.interleaveStereoStreams>, Parameters<typeof Dts.interleaveStereoStreams>,
    "interleaveStereoStreams' parameters">
>;
export type _InterleaveReturn = Assert<
  Exact<ReturnType<typeof Sdk.interleaveStereoStreams>, ReturnType<typeof Dts.interleaveStereoStreams>,
    "interleaveStereoStreams' return type">
>;
export type _Deinterleave = Assert<
  Exact<Parameters<typeof Sdk.deinterleaveStereo>, Parameters<typeof Dts.deinterleaveStereo>,
    "deinterleaveStereo's parameters">
>;
export type _DeinterleaveReturn = Assert<
  Exact<ReturnType<typeof Sdk.deinterleaveStereo>, ReturnType<typeof Dts.deinterleaveStereo>,
    "deinterleaveStereo's return type">
>;

// The two big interfaces are declared as a deliberate SUBSET - a ROM author does not need the DSP
// profiling knobs - so these are one-way: the real thing must satisfy everything declared, while the
// declaration stays free to omit. That direction still catches a declared member that does not exist or
// whose type moved, which is the drift that has actually shipped. It does NOT catch an omission, so a
// method the shipped example sessions call belongs in the declaration on purpose, not by accident.
export type _SystemsStore = Assert<Covers<Sdk.SystemsStore, Dts.SystemsStore, "SystemsStore: the declaration describes a member the implementation does not have">>;
export type _SystemView = Assert<
  Covers<Sdk.SystemView, Dts.SystemView, "SystemView: the declaration describes a field the real view does not have">
>;
export type _Backend = Assert<
  Covers<Sdk.Backend, Dts.Backend, "Backend: the declaration describes a member the implementation does not have">
>;
export type _Session = Assert<
  Covers<Sdk.Session, Dts.Session, "Session: the declaration describes a member the implementation does not have">
>;
// The members this part declared are held exactly (identity, not one-way), so a widened return, a parameter made
// optional or a routing parameter widened to string cannot pass. The pre-existing members stay under the one-way lines
// above and below, which is where they were curated narrower on purpose.
type RealProject = Sdk.Session["project"];
type DeclProject = Dts.Session["project"];
type ProjectNew = "newProject" | "setAudioRouting" | "setMidiRouting" | "load";
export type _BackendExact = Assert<Exact<Pick<Sdk.Backend, keyof Dts.Backend>, Dts.Backend, "Backend">>;
export type _AudioDriverExact = Assert<
  Exact<Pick<Sdk.AudioDriver, keyof Dts.AudioDriver>, Dts.AudioDriver, "AudioDriver">
>;
// `view` is the curated SystemView row (held by its own Covers line); `systems` and `adopt` were declared narrower
// than the real store before this part (a row without the fields a test never reads), so they stay one-way too.
type StoreCurated = "view" | "systems" | "adopt";
export type _SystemsStoreExact = Assert<
  Exact<Omit<Pick<Sdk.SystemsStore, keyof Dts.SystemsStore>, StoreCurated>, Omit<Dts.SystemsStore, StoreCurated>,
    "SystemsStore">
>;
export type _ProjectExact = Assert<
  Exact<Pick<RealProject, ProjectNew>, Pick<DeclProject, ProjectNew>, "Session.project">
>;
export type _AudioDriver = Assert<Covers<Sdk.AudioDriver, Dts.AudioDriver, "AudioDriver: the declaration describes a member the implementation does not have">>;

/** Never called. Exported so `noUnusedLocals` doesn't strip the very thing being checked. */
export function sdkSurfaceCheck(): void {
  const s = bootSession();
  const rom = hostArgs()[0];
  const id = s.project.systems.addSystem(rom)!;

  // The menu model (spec/09): a snapshot, a row run with a browse answer, a cycler, a prompt.
  void (async () => {
    const menu: Dts.MenuModel = await menuModel(bootSession());
    const t: Dts.MenuSnapshot = menu.instance(1);
    const r: Dts.MenuRunResult = await menu.select(1, t.items[0]?.id ?? "", { browse: ["/a", null] });
    void r.staged;
    void (await menu.cycle(1, "x", -1)).keepOpen;
    void (await menu.confirm(1, "y", "NAME")).error;
    const settings: Record<string, unknown> = menu.projectSettings();
    void settings;
  })();

  // Mock projects (spec/09): a project's stores and verbs, through the declared types.
  void mockProjects(s).then((m) => m.create().project.systems.systems());

  // The transport readouts (spec/09).
  const stats: CoreTransportStats = s.backend.getCoreTransportStats(id);
  void (stats.rxDepth + stats.rxCapacity + stats.droppedBytes + stats.wirePending + stats.txDepth + stats.linkFrames + stats.linkResent);
  const counters: Record<string, number> = s.backend.getCoreCounters(id);
  void counters;

  // Passive break capture, and the shape of one hit.
  const batch: BreakHitBatch = s.backend.drainBreakHits(id);
  for (const hit of batch.hits) {
    void (hit.breakpointId + hit.pc + hit.address + hit.value + hit.scanline + hit.cycle);
    void Number(hit.cpuCycle);
    void hit.isWrite;
  }
  void batch.overflow;

  // Continuous invariants on a timeline run: the declaration that was missing.
  const invariants: TimelineInvariant[] = [
    { system: id, symbol: "live_ofs", max: 15 },
    { system: id, address: 0x2007, condition: "scanline >= 0 && scanline < 240", label: "ppu" },
  ];
  renderTimeline(s, new Timeline(), { durationMs: 100, warmupMs: 900, invariants });

  // `skip` must be declared returning `never`, not void: that is what lets `return skip(...)` sit in a
  // void test body, which is how most call sites are written.
  const guard = (why: string): void => {
    if (why) return skip(why);
  };
  guard(rom ? "" : "no ROM argument");

  // A direct graph shares the session's engine graph, and its instance satisfies the declaration's class.
  const real = realBootSession();
  const direct: Dts.DirectGraph = new DirectGraph(real.backend, real.project.graph);
  void direct.ids();
  // The declared constructor takes a session's backend and graph: the file's own session (from the declaration) is the
  // narrower view, so this one is built from the implementation.
  void s;
  // The declaration's ConstructSpec is a narrower view of the real one, which a caller may hand it: a wider view, in
  // fact, so every field below is the real one's and only `platform` and `core` read as plain strings.
  // The console is the one a REAL cart drives - the FIFO knob at the end is that console's role config, not another
  // console's - read from the registry by the cart's platform, so this check spells no console's knowledge either.
  const realCart = registeredRealCarts()[0]!;
  const descriptor = consoleDescriptors().find((console) =>
    console.platforms.some((platform) => platform.id === realCart.platform),
  )!;
  const spec = { romPath: rom ?? "", platform: realCart.platform, core: descriptor.core, embeddedRom: "",
    savPath: null, statePath: null } satisfies Dts.ConstructSpec;
  void spec;
  // The two stereo helpers split and join a render's PCM.
  void interleaveStereoStreams([deinterleaveStereo(new Float32Array(4))[0]]);
  // `runSession` is not called here: it exits the process, which this compile-only check must not do.

  // The calls a console pack's cases make, the ones that moved out of RetroPlug (the run-time twin is
  // tools/fixtures/ts-harness-sdk/tests/surface-3b.test.ts).
  const dir: string = s.backend.configDir();
  const frame: FrameData | null = s.backend.getFrame(id);
  void (dir + String(frame?.published) + String(frame?.pixels.length));
  const state: Uint8Array | null = s.backend.readState(id);
  const battery: Uint8Array | null = s.backend.readSram(id);
  const wram: Uint8Array | null = s.backend.readRam(id);
  const queued: boolean = s.backend.writeSram(id, 0, new Uint8Array(1), new Uint8Array(1));
  void (state?.length, battery?.length, wram?.length, queued);
  const region: 0 = MemoryRegion.Ram;
  void s.backend.readMemory(id, region);
  const row: SystemView = s.project.systems.view()[0]!;
  void (row.id + row.platform + row.core + row.romPath + String(row.battery) + row.roles.map((r) => r.kind).join());
  const copy: number | null = s.project.systems.duplicateSystem(id);
  void copy;
  void [s.project.systems.setGain(id, -6), s.project.systems.readSram(id), s.project.systems.readRam(id),
    s.project.systems.writeRam(id, 0, new Uint8Array(1)), s.project.systems.saveSram(id, "x.sav"),
    s.project.systems.newSram(id)];
  void [s.audio.setPpq(0), s.audio.systemCount(), s.audio.buildTarget()];
  const blocks: RenderBlock[] = [
    { frames: 256 },
    { frames: 256, midi: [{ frame: 0, bytes: [0x90, 60, 100] }], playing: true },
  ];
  const rendered: RenderBlocksResult = s.audio.renderBlocks(2, blocks);
  void (rendered.lanes[0]!.length + rendered.midiOut.length);
  const audioMode: AudioRouting = "twoPerInstance";
  const midiMode: MidiRouting = "sendToAll";
  void [s.project.setAudioRouting(audioMode), s.project.setMidiRouting(midiMode)];
  const resources: SystemResources | undefined = s.project.systems.systems()[0]?.resources;
  void (resources?.rom, resources?.sram, resources?.state);
  const outcome: LoadOutcome = s.project.load("a.rplg");
  if (outcome.kind === "loaded") void outcome.systems;
  else if (outcome.kind === "missing") void outcome.missing.map((m) => m.path + m.systemIndex + m.itemKind);
  s.project.newProject();

  // The lossy-transport knob is a role config, so it is only checked for shape.
  s.project.systems.setRoleConfig(id, descriptor.core, { fifo: "hardware", fifoBytesPerSecond: 20000 });
}

// The N8 surface as a session script uses it: upload, boot, read the live state, push to the FIFO. Never called.
export function sdkN8Check(): void {
  keepAlive();
  const n8: N8Device = connectN8({ serial: hostArgs()[0], timeoutMs: 1000 });
  const entries: N8DirEntry[] = n8.listDir("/");
  void entries.map((e) => e.name + e.size + String(e.isDir));
  const load: N8LoadOptions = { romBytes: new Uint8Array(16), romName: "boot-me", srm: new Uint8Array(8) };
  const booted = n8.load(load);
  void (booted.bootPath + booted.mapIndex);
  n8.writeFile("/clips/a.raw", n8.readFile("/clip.raw"));
  n8.makeDir("/clips");
  n8.deleteFile("/clips/a.raw");
  n8.writeFifo(n8.sniffRaw());
  void n8.port;
  n8.close();
}
