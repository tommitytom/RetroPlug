// The fixture's app half: one kit format, whose compile uses the host's kit jobs and kit chain (contracts, imported at
// run time) and dsp's DMC packing (bundled from the SDK's source), and a function using tracker's NES font encoder
// (bundled too), so both bundled routes are in the half.
import { definePackage } from "@retroplug/core/definePackage";
import type { KitCompileResult, KitFormat, KitJobRunner, KitSampleSpec } from "@retroplug/dsp/kitContract";
import { compileSlots, load, recorded, type Compiled } from "@retroplug/dsp/kitJobs";
import { resampleJob } from "@retroplug/dsp/chain";
import { packDmc, palDmcRate } from "@retroplug/dsp/pack";
import { encodeTile } from "@retroplug/tracker/nes/font";
import type {} from "@retroplug/dsp/packageContributions";

const SLOTS = 16;

async function slot(runner: KitJobRunner, spec: KitSampleSpec): Promise<Compiled> {
  const rate = palDmcRate(12);
  const source = await load(runner, spec, { frames: 1 << 16, rate, arithmetic: "double-scale" });
  const frames = Math.max(1, Math.floor((source.samples.length * rate) / source.rate));
  const resampled = await recorded(runner, resampleJob(source.samples, source.rate, rate, frames), "the resample");
  return { bytes: packDmc(Array.from(resampled, (v) => (v > 0 ? 1 : 0))), empty: null };
}

/** The format's compile: each sample a slot, the bank the slots' bytes in order. */
export async function compile(runner: KitJobRunner, spec: { samples: KitSampleSpec[] }): Promise<KitCompileResult> {
  const { results, dropped } = await compileSlots(spec.samples, SLOTS, (s) => slot(runner, s), "approach-c");
  const parts = results.map((r) => r.bytes);
  const bank = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    bank.set(p, at);
    at += p.length;
  }
  return { bytes: bank, errors: [...results.map((r) => r.error), ...dropped] };
}

/** One font tile, a solid block, in the NES's 2-bit planar form. */
export function blockTile(): Uint8Array {
  const bank = new Uint8Array(16);
  encodeTile(bank, 0, new Array<number>(64).fill(1));
  return bank;
}

export const APPROACH_C_KIT_FORMAT: KitFormat<{ samples: KitSampleSpec[] }> = { id: "approach-c", compile };

export default definePackage({
  kitFormats: [APPROACH_C_KIT_FORMAT],
});
