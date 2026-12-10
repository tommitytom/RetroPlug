// risa's kit bank format: tracker's NES DMC bank (@retroplug/tracker/nes/dmcKitFormat) under risa's id, so the id the
// driver and risa's tool dispatch by stays "risa" and every bank compiles to the bytes it did. BlipToaster registers
// the same format under its own id.
import type { KitCompileResult, KitJobRunner } from "@retroplug/dsp/kitContract";
import type { NesDmcKitSpec, NesDmcSampleSpec } from "@retroplug/tracker/nes/kitSpec";
import { nesDmcKitFormat } from "@retroplug/tracker/nes/dmcKitFormat";

/** One source sample for the risa DMC compiler: tracker's shape under risa's own name. */
export type RisaDmcSampleSpec = NesDmcSampleSpec;

/** A whole risa DMC kit compile: a 6-char kit name + up to 16 samples. */
export type RisaKitCompileSpec = NesDmcKitSpec;

/** The risa DMC kit: an 8 KB bank of 16 DPCM samples. */
export const RISA_KIT_FORMAT = nesDmcKitFormat("risa");

/** risa's compile, as its tool and the parity test call it. */
export const compileRisaKit = (runner: KitJobRunner, spec: RisaKitCompileSpec): Promise<KitCompileResult> =>
  RISA_KIT_FORMAT.compile(runner, spec);
