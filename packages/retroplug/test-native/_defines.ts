// The defines the native runner (scripts/run-native-tests.mjs, through nativeDefines in scripts/lib/nativeBundle.mjs)
// injects into every bundle it builds, declared once and exported under plain names. A test reads one by importing it
// from here; a new one is added to nativeDefines and to this file. Every path is forward-slashed except two:
// RESOURCES_DIR is RETROPLUG_RESOURCES_DIR as given, else a resolved path in the platform's own separators, and MGB_ROM
// is a path joined in the platform's own separators. CONFIG_DIR is forward-slashed by the runner, and is the caller's
// own string for tools/bundle-native-test.mjs.
//
// A module that imports this file is valid only in a bundle whose builder supplies every define below: the runner and
// tools/bundle-native-test.mjs do, and tools/author-rplg.js and tools/author-lsdj-rplg.js do not, so what those two
// bundle (and everything it imports) keeps its own `declare const` and never imports this file.
declare const __CONFIG_DIR__: string;
declare const __RESOURCES_DIR__: string;
declare const __MGB_ROM__: string;
declare const __CONSOLEFIX_PACK__: string;
declare const __TRACKFIX_PACK__: string;
declare const __CONSOLEFIX_CART_PACK__: string;
declare const __CONSOLEFIX_ROMS__: string;
declare const __PACKS_BUILD_DIR__: string;
declare const __PARITY_DIR__: string;
declare const __SELF_BUNDLE__: string;
declare const __KIT_GOLDEN__: string;
declare const __KIT_EDGES_GOLDEN__: string;
declare const __RENDER_GOLDEN__: string;
declare const __TRACKFIX_RENDER_SAV__: string;

/** The scratch RETROPLUG_USER_CONFIG_DIR of this file's host process. */
export const CONFIG_DIR = __CONFIG_DIR__;
/** The sibling resources dir (ROMs, manuals), RETROPLUG_RESOURCES_DIR when set; a test locates real ROMs by it. */
export const RESOURCES_DIR = __RESOURCES_DIR__;
/** The embedded mGB synth's ROM file, which the mgb package owns. */
export const MGB_ROM = __MGB_ROM__;
/** RetroPlug's fixture console pack folder (packages/native/test/packs/console-fixture), as built. */
export const CONSOLEFIX_PACK = __CONSOLEFIX_PACK__;
/** The fixture tracker cart pack folder (console-fixture/tracker): TS-only, loaded beside consolefix. */
export const TRACKFIX_PACK = __TRACKFIX_PACK__;
/** The fixture console's TS-only cart pack folder. */
export const CONSOLEFIX_CART_PACK = __CONSOLEFIX_CART_PACK__;
/** The fixture console's ROMs folder. */
export const CONSOLEFIX_ROMS = __CONSOLEFIX_ROMS__;
/** The build's pack root, where the fixture packs are. */
export const PACKS_BUILD_DIR = __PACKS_BUILD_DIR__;
/** The parity suite's folder, where its baselines live beside its cases. */
export const PARITY_DIR = __PARITY_DIR__;
/** This bundle's own file, for a case that re-runs it. */
export const SELF_BUNDLE = __SELF_BUNDLE__;
/** The kit compiler's byte baseline (kit-baseline.test.ts reads it and, under RP_KIT_GOLDEN_UPDATE=1, records it). */
export const KIT_GOLDEN = __KIT_GOLDEN__;
/** The edge banks kit-compile.test.ts holds the compiler to, recorded beside the baseline. */
export const KIT_EDGES_GOLDEN = __KIT_EDGES_GOLDEN__;
/** The render baseline (render-baseline.test.ts reads it and, under RP_RENDER_GOLDEN_UPDATE=1, records it). */
export const RENDER_GOLDEN = __RENDER_GOLDEN__;
/** The battery the runner writes once for the CLI's render leg, which render-cli holds to the baseline's. */
export const TRACKFIX_RENDER_SAV = __TRACKFIX_RENDER_SAV__;
