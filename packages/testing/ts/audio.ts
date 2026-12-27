// Level maths the audio tests share: a buffer's RMS and peak, and a level in decibels.

/** The root mean square of `a` over `[from, to)`; 0 for an empty range. */
export function rms(a: Float32Array, from = 0, to = a.length): number {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i] * a[i];
  return to > from ? Math.sqrt(s / (to - from)) : 0;
}

export const peak = (a: Float32Array): number => {
  let m = 0;
  for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > m) m = v; }
  return m;
};

export const db = (v: number): string => (v > 0 ? (20 * Math.log10(v)).toFixed(2) : "-inf");
