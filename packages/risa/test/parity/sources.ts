// The kit baseline's synthesised sources, and what writing and hashing them takes. Every expression is the retired C++
// suite's signal generator, transcribed: its double arithmetic is JavaScript's own (both are IEEE doubles, and
// Math.sin on this host is the C library's sin), and each place it rounded to float is a Math.fround here. A binary32
// product rounded once is exactly binary32 multiplication (the double product of two floats is exact), and a double
// difference of two floats rounded once is binary32 subtraction, so each fround below is one float operation.
//
// Moved from RetroPlug's test-native/kit/sources.ts (part 6d-1), reduced to what the kit parity uses (the signals, the
// float WAV writer and the bank hash): RetroPlug's kit-baseline holds each source to its recorded hash.

/** The source signals the baseline's matrix uses. */
export type Signal = "sine440" | "sine1200" | "quiet" | "chirp" | "noise" | "silence" | "short";

/** Each signal's length in frames: 8192, and 600 for the source shorter than one resampler chunk. */
export function signalFrames(signal: Signal): number {
  return signal === "short" ? 600 : 8192;
}

const F = Math.fround;

// 0.8f * float(sin(2 * pi * hz * t)), t = i / rate in double.
function sine(hz: number, rate: number, frames: number): Float32Array {
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    out[i] = F(F(0.8) * F(Math.sin(2.0 * Math.PI * hz * t)));
  }
  return out;
}

// A 200 Hz to 4000 Hz linear sweep, its phase integrated in double: 0.7f * float(sin(phase)).
function chirp(rate: number, frames: number): Float32Array {
  const out = new Float32Array(frames);
  let phase = 0.0;
  for (let i = 0; i < frames; i++) {
    const f = 200.0 + ((4000.0 - 200.0) * i) / frames;
    phase += (2.0 * Math.PI * f) / rate;
    out[i] = F(F(0.7) * F(Math.sin(phase)));
  }
  return out;
}

/** std::mt19937's 32-bit Mersenne Twister, its output sequence as the standard specifies it (the C++ noise source's
 *  generator, seeded by its one-word constructor). */
export class Mt19937 {
  private readonly mt = new Uint32Array(624);
  private index = 624;

  constructor(seed: number) {
    this.mt[0] = seed >>> 0;
    for (let i = 1; i < 624; i++) {
      const prev = this.mt[i - 1] ^ (this.mt[i - 1] >>> 30);
      this.mt[i] = (Math.imul(1812433253, prev) + i) >>> 0;
    }
  }

  next(): number {
    if (this.index >= 624) {
      for (let i = 0; i < 624; i++) {
        const y = (this.mt[i] & 0x80000000) | (this.mt[(i + 1) % 624] & 0x7fffffff);
        let v = this.mt[(i + 397) % 624] ^ (y >>> 1);
        if (y & 1) v ^= 0x9908b0df;
        this.mt[i] = v >>> 0;
      }
      this.index = 0;
    }
    let y = this.mt[this.index++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }
}

// Uniform noise in [-0.6, 0.6): unit = float(rng() >> 8) * 2^-24 (exact), then 1.2f * unit - 0.6f in binary32.
function noise(frames: number): Float32Array {
  const rng = new Mt19937(0x5eed1234);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const unit = F((rng.next() >>> 8) * (1 / 16777216));
    out[i] = F(F(F(1.2) * unit) - F(0.6));
  }
  return out;
}

/** A signal's samples at `rate`, as the baseline's matrix defines them. */
export function signalSamples(signal: Signal, rate: number): Float32Array {
  const frames = signalFrames(signal);
  switch (signal) {
    case "sine440":
    case "short":
      return sine(440.0, rate, frames);
    case "sine1200":
      return sine(1200.0, rate, frames);
    case "quiet": {
      // The sine scaled by 1/16, an exact power of two: v *= 0.0625f.
      const out = sine(440.0, rate, frames);
      for (let i = 0; i < out.length; i++) out[i] = F(out[i] * 0.0625);
      return out;
    }
    case "chirp":
      return chirp(rate, frames);
    case "noise":
      return noise(frames);
    case "silence":
      return new Float32Array(frames);
  }
}

/** A 32-bit float, mono WAV (fmt tag 3), every field little-endian: the layout of the written sources. */
export function floatWav(samples: Float32Array, rate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 4);
  const v = new DataView(bytes.buffer);
  const tag = (at: number, s: string): void => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 4, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 3, true); // IEEE float
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 32, true);
  tag(36, "data");
  v.setUint32(40, samples.length * 4, true);
  samples.forEach((s, i) => v.setFloat32(44 + i * 4, s, true));
  return bytes;
}

/** FNV-1a-64 of `bytes` as 16 lowercase hex digits (rp::hash::fnv1a64, the kit baseline's bank hash). The 64-bit
 *  state is two 32-bit halves: the prime is 2^40 + 0x1b3, so a multiply is the state times 0x1b3 plus the state
 *  shifted left 40, each half exact in a double before it is reduced. */
export function fnv1a64Hex(bytes: Uint8Array): string {
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (let i = 0; i < bytes.length; i++) {
    lo = (lo ^ bytes[i]) >>> 0;
    const loProduct = lo * 0x1b3;
    const carry = Math.floor(loProduct / 0x100000000);
    const newHi = (Math.imul(hi, 0x1b3) >>> 0) + carry + (((lo & 0xffffff) << 8) >>> 0);
    lo = loProduct >>> 0;
    hi = newHi >>> 0;
  }
  return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
}
