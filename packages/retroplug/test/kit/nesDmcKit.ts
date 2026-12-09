// A test-only compile of the NES DMC kit bank from the shared modules alone: dsp's `kitJobs`, `chain` and `pack`, and
// tracker's `nes/kitBank`, `nes/kitSpec` and `nes/constants`. It is the same composition as risa's kit format
// (packages/risa/ts/kitFormat.ts, lines 30 to 58), which is the cart's copy; the test keeps its own because the DMC
// pass's byte baseline (test/kit/kit.test.ts, test-native/kit-baseline and kit-compile) must outlive the carts: a cart
// package leaving the product takes its format with it, and the pass these tests hold is the shared modules'.
//
// The slot-failure label stays "risa kit", the cart's, so every error text it reports (and every golden record that
// holds one) reads as the cart's format reads.
import type { KitCompileResult, KitJobRunner } from "@retroplug/dsp/kitContract";
import { compileSlots, load, recorded, runEffects, type Compiled } from "@retroplug/dsp/kitJobs";
import { dpcmJob, resampleJob, resolveEffects } from "@retroplug/dsp/chain";
import { DMC_MAX_BYTES, packDmc, palDmcRate, resampledLength } from "@retroplug/dsp/pack";
import type { OfflineCap } from "@retroplug/core/offlineJob";
import { assembleKitBankPlaced, type AssembleSlot } from "@retroplug/tracker/nes/kitBank";
import type { NesDmcKitSpec, NesDmcSampleSpec } from "@retroplug/tracker/nes/kitSpec";
import { KIT_SAMPLE_REGION, KIT_SLOT_COUNT } from "@retroplug/tracker/nes/constants";

// The DMC window cap: at most a kit's worth of frames at the rate, scaled to the decoded rate in double with the
// product first (OfflineJobs' offlineWindow).
const dmcCap = (rate: number): OfflineCap => ({ frames: DMC_MAX_BYTES * 8, rate, arithmetic: "double-scale" });

async function dmcSlot(runner: KitJobRunner, spec: NesDmcSampleSpec): Promise<Compiled> {
  const rate = palDmcRate(spec.rate ?? 12);
  const source = await load(runner, spec, dmcCap(rate));
  const chain = resolveEffects(spec.effects ?? [], source.rate, false);
  const length = resampledLength(source.samples.length, source.rate, rate);
  if (length === 0) return { bytes: packDmc([]), empty: null };
  const effected = await runEffects(runner, source, chain);
  const resampled = await recorded(runner, resampleJob(effected, source.rate, rate, length), "the resample");
  const levels = await recorded(runner, dpcmJob(resampled, rate, spec.normalize ?? true), "the DMC encode");
  return { bytes: packDmc(levels), empty: null };
}

/** An NES DMC kit: the 8 KB bank (its 16 slots, the rest dropped), and each sample's reason. */
export async function compileNesDmcKit(runner: KitJobRunner, spec: NesDmcKitSpec): Promise<KitCompileResult> {
  const compile = (s: NesDmcSampleSpec): Promise<Compiled> => dmcSlot(runner, s);
  const { results, dropped } = await compileSlots(spec.samples, KIT_SLOT_COUNT, compile, "risa kit");
  const slots = results.map((r, i): AssembleSlot | null => {
    const s = spec.samples[i];
    return r.bytes.length ? { dpcm: r.bytes, rate: (s.rate ?? 12) & 0x0f, loop: s.loop ?? false, name: s.name } : null;
  });
  const { bank, placed } = assembleKitBankPlaced(spec.name, slots);
  const errors = results.map((r, i): string | null => {
    if (r.error !== null) return r.error;
    if (placed[i]) return null;
    return `this sample's ${r.bytes.length} bytes do not fit the ${KIT_SAMPLE_REGION}-byte sample region after the ` +
      "slots before it";
  });
  return { bytes: bank, errors: [...errors, ...dropped] };
}
