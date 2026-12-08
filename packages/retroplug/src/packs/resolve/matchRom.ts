// Matching a file against the ROM rules of docs/downloadable-packs-part5-design.md section 1. The file is read through
// a RomReader: once for its head (the first 64 KiB, shorter for a shorter file) and once per distinct `find` window.
import { ROM_RULE_LIMITS, romExtension, type BytesTest, type FindTest, type RomRule } from "./romRules";

export interface RomReader {
  /** Up to `length` bytes from `offset`; fewer at the end of the file. */
  read(offset: number, length: number): Promise<Uint8Array>;
}

export function memoryReader(bytes: Uint8Array): RomReader {
  return {
    async read(offset, length) {
      return bytes.subarray(Math.min(offset, bytes.length), Math.min(offset + length, bytes.length));
    },
  };
}

/** Remembers each (offset, length) answer, so one reader shared across `matchRules` calls reads a head once. */
export function cachingReader(inner: RomReader): RomReader {
  const seen = new Map<string, Promise<Uint8Array>>();
  return {
    read(offset, length) {
      const key = offset + ":" + length;
      let hit = seen.get(key);
      if (!hit) {
        hit = inner.read(offset, length);
        seen.set(key, hit);
      }
      return hit;
    },
  };
}

function hexBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function patternBytes(find: FindTest): Uint8Array {
  if (find.text !== undefined) {
    const out = new Uint8Array(find.text.length);
    for (let i = 0; i < out.length; i++) out[i] = find.text.charCodeAt(i);
    return out;
  }
  return hexBytes(find.hex as string);
}

function bytesMatch(test: BytesTest, head: Uint8Array): boolean {
  const want = hexBytes(test.hex);
  if (test.at + want.length > head.length) return false;
  for (let i = 0; i < want.length; i++) if (head[test.at + i] !== want[i]) return false;
  return true;
}

function contains(window: Uint8Array, pattern: Uint8Array): boolean {
  const last = window.length - pattern.length;
  for (let i = window.indexOf(pattern[0], 0); i >= 0 && i <= last; i = window.indexOf(pattern[0], i + 1)) {
    let j = 1;
    while (j < pattern.length && window[i + j] === pattern[j]) j++;
    if (j === pattern.length) return true;
  }
  return false;
}

// A rule the grammar would refuse never makes the matcher read past the limits.
function withinLimits(rule: RomRule): boolean {
  const L = ROM_RULE_LIMITS;
  for (const t of rule.bytes ?? []) {
    if (t.at < 0 || t.at + t.hex.length / 2 > L.head) return false;
  }
  if (rule.find) {
    const [start, end] = rule.find.within;
    if (start < 0 || end <= start || end > L.depth || end - start > L.window) return false;
  }
  return true;
}

/** The indexes of the rules that match the file at `path` (its name gives the extension; the reader its bytes). */
export async function matchRules(rules: readonly RomRule[], path: string, reader: RomReader): Promise<number[]> {
  const ext = romExtension(path);
  let head: Promise<Uint8Array> | undefined;
  const windows = new Map<string, Promise<Uint8Array>>();
  const out: number[] = [];
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    if (rule.extensions.indexOf(ext) < 0 || !withinLimits(rule)) continue;
    if (rule.bytes && rule.bytes.length > 0) {
      head = head ?? reader.read(0, ROM_RULE_LIMITS.head);
      const bytes = await head;
      if (!rule.bytes.every((t) => bytesMatch(t, bytes))) continue;
    }
    if (rule.find) {
      const [start, end] = rule.find.within;
      const key = start + ":" + end;
      let w = windows.get(key);
      if (!w) {
        w = reader.read(start, end - start);
        windows.set(key, w);
      }
      if (!contains(await w, patternBytes(rule.find))) continue;
    }
    out.push(i);
  }
  return out;
}
