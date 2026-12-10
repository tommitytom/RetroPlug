// The NES DMC kit bank format (docs/modular-graph-phase-d2-design.md section 5): an 8 KB bank of 16 PAL DPCM samples,
// each compiled from its source as a chain of offline graph jobs. The shared half of that compile - the window, the
// effects passes, the guard and non-finite refusals, every slot started at once - is @retroplug/dsp/kitJobs'; what is
// here is the slot: a sample resampled to the PAL DPCM rate, encoded to 7-bit levels (optionally peak-normalised) and
// packed with the DPCM header, then the bank assembled by ./kitBank.
//
// Every NES cart whose kits are this bank registers its own instance under its own id (risa's "risa", BlipToaster's
// "bliptoaster"), so a cart's tool and rows compile through the format its own pack registered and no cart needs
// another cart's pack (docs/downloadable-packs-part6-design.md section 6). A pack bundles this module (PACK_BUNDLED):
// it holds no state, and the job vocabulary it builds on (kitJobs, chain) is the host's contract.
//
// What a slot is when its window comes out empty is settled here rather than run, since a job can neither take an
// input of no frames nor record one.
import type { KitCompileResult, KitFormat, KitJobRunner } from "@retroplug/dsp/kitContract";
import { compileSlots, load, recorded, runEffects, type Compiled } from "@retroplug/dsp/kitJobs";
import { dpcmJob, resampleJob, resolveEffects } from "@retroplug/dsp/chain";
import { DMC_MAX_BYTES, packDmc, palDmcRate, resampledLength } from "@retroplug/dsp/pack";
import type { OfflineCap } from "@retroplug/core/offlineJob";
import { assembleKitBankPlaced, type AssembleSlot } from "./kitBank";
import type { NesDmcKitSpec, NesDmcSampleSpec } from "./kitSpec";
import { KIT_SAMPLE_REGION, KIT_SLOT_COUNT } from "./constants";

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

/** An NES DMC kit: the 8 KB bank (its 16 slots, the rest dropped), and each sample's reason. `bankName` words the
 *  reason a sample past the sixteenth gets ("the <bankName> bank holds 16 samples, so this one is dropped"). */
export async function compileNesDmcKit(
  runner: KitJobRunner,
  spec: NesDmcKitSpec,
  bankName = "NES DMC kit",
): Promise<KitCompileResult> {
  const compile = (s: NesDmcSampleSpec): Promise<Compiled> => dmcSlot(runner, s);
  const { results, dropped } = await compileSlots(spec.samples, KIT_SLOT_COUNT, compile, bankName);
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

/** The DMC bank format under a cart's own id: what the cart's app half registers (`kitFormats`), and what its tool
 *  names in `host.kits.compile(id, spec)`. */
export function nesDmcKitFormat(id: string): KitFormat<NesDmcKitSpec> {
  const bankName = `${id} kit`;
  return { id, compile: (runner, spec) => compileNesDmcKit(runner, spec, bankName) };
}
