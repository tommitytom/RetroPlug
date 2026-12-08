// The ROM rules a pack declares in pack.json (docs/downloadable-packs-part5-design.md section 1): which files are its
// platform's (a console rule) or its cart (a cart rule). One grammar for three readers: the client keeps the good rules
// (parseRomRules), the halves tool and the index repo refuse a pack or an entry with any problem (romRulesProblems).
// No imports: tools/build-pack-halves.mjs transpiles this file on its own. The index repo's tools/lib/romRules.mjs is
// a copy; tools/fixtures/rom-rules/cases.json holds both to the same answers.
export interface BytesTest { readonly at: number; readonly hex: string }
export interface FindTest { readonly text?: string; readonly hex?: string; readonly within: readonly [number, number] }
export interface RomRule {
  readonly platform?: string;
  readonly extensions: readonly string[];
  readonly bytes?: readonly BytesTest[];
  readonly find?: FindTest;
}
export const ROM_RULE_LIMITS = { rules: 32, extensions: 8, bytes: 8, pattern: 64, head: 65536, window: 1048576,
  depth: 67108864 } as const;

const L = ROM_RULE_LIMITS;
const RULE_KEYS = ["platform", "extensions", "bytes", "find"];
const BYTES_KEYS = ["at", "hex"];
const FIND_KEYS = ["text", "hex", "within"];

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function has(o: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key);
}

function isInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v);
}

function unknownKeys(o: Record<string, unknown>, known: readonly string[], path: string, out: string[]): void {
  for (const k of Object.keys(o)) if (known.indexOf(k) < 0) out.push(path + "." + k + ": unknown key");
}

function goodHex(v: unknown): v is string {
  return typeof v === "string" && v.length >= 2 && v.length <= 2 * L.pattern && v.length % 2 === 0
    && /^[0-9a-f]+$/.test(v);
}

const HEX_MESSAGE = "must be 2 to 128 lowercase hex digits, an even count";

function bytesProblems(test: unknown, path: string, out: string[]): void {
  if (!isObject(test)) { out.push(path + ": must be an object"); return; }
  unknownKeys(test, BYTES_KEYS, path, out);
  const hexGood = has(test, "hex") && goodHex(test.hex);
  if (!hexGood) out.push(path + ".hex: " + HEX_MESSAGE);
  const at = test.at;
  const end = isInt(at) && hexGood ? at + (test.hex as string).length / 2 : 0;
  if (!has(test, "at") || !isInt(at) || at < 0 || at >= L.head || end > L.head) {
    out.push(path + ".at: must be an integer with at plus the bytes inside the first " + L.head);
  }
}

function findProblems(find: unknown, path: string, out: string[]): void {
  if (!isObject(find)) { out.push(path + ": must be an object"); return; }
  unknownKeys(find, FIND_KEYS, path, out);
  const hasText = has(find, "text");
  const hasHex = has(find, "hex");
  let patternGood = false;
  let patternLength = 0;
  if (hasText === hasHex) {
    out.push(path + ": must have exactly one of text and hex");
  } else if (hasText) {
    const t = find.text;
    patternGood = typeof t === "string" && t.length >= 1 && t.length <= L.pattern && /^[\x20-\x7e]+$/.test(t);
    if (patternGood) patternLength = (t as string).length;
    else out.push(path + ".text: must be 1 to " + L.pattern + " printable ASCII characters");
  } else {
    patternGood = goodHex(find.hex);
    if (patternGood) patternLength = (find.hex as string).length / 2;
    else out.push(path + ".hex: " + HEX_MESSAGE);
  }
  const w = find.within;
  const windowGood = has(find, "within") && Array.isArray(w) && w.length === 2 && isInt(w[0]) && isInt(w[1])
    && w[0] >= 0 && w[0] < w[1] && w[1] <= L.depth && w[1] - w[0] <= L.window;
  if (!windowGood) {
    out.push(path + ".within: must be [start, end] with 0 <= start < end <= " + L.depth + " and end - start <= "
      + L.window);
  } else if (patternGood && patternLength > (w as number[])[1] - (w as number[])[0]) {
    out.push(path + ": the pattern is longer than its window");
  }
}

/** A platform id: 1 to 32 characters of a-z, 0-9 and -, starting with a letter. */
export const PLATFORM_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** The problems of one rule, each `"<path>: <reason>"`; `[]` for a good rule. `platforms` is the pack's
 *  `provides.platforms`. */
export function ruleProblems(rule: unknown, platforms: readonly string[], path: string): string[] {
  const out: string[] = [];
  if (!isObject(rule)) return [path + ": must be an object"];
  unknownKeys(rule, RULE_KEYS, path, out);
  if (has(rule, "platform")) {
    const p = rule.platform;
    if (typeof p !== "string" || !PLATFORM_ID.test(p)) {
      out.push(path + ".platform: must be 1 to 32 characters of a-z, 0-9 and -, starting with a letter");
    } else if (platforms.indexOf(p) < 0) {
      out.push(path + ".platform: " + p + " is not one of the pack's provides.platforms");
    }
  }
  const ext = rule.extensions;
  if (!Array.isArray(ext) || ext.length < 1 || ext.length > L.extensions) {
    out.push(path + ".extensions: must hold 1 to " + L.extensions + " extensions");
  } else {
    for (let i = 0; i < ext.length; i++) {
      if (typeof ext[i] !== "string" || !/^\.[a-z0-9]{1,8}$/.test(ext[i])) {
        out.push(path + ".extensions[" + i + "]: must be a dot and 1 to 8 of a-z and 0-9");
      }
    }
  }
  if (has(rule, "bytes")) {
    const b = rule.bytes;
    if (!Array.isArray(b) || b.length > L.bytes) {
      out.push(path + ".bytes: must be an array of at most " + L.bytes + " tests");
    } else {
      for (let i = 0; i < b.length; i++) bytesProblems(b[i], path + ".bytes[" + i + "]", out);
    }
  }
  if (has(rule, "find")) findProblems(rule.find, path + ".find", out);
  return out;
}

/** The problems of a whole `romRules` list: not an array, too many rules, and each rule's. */
export function romRulesProblems(list: unknown, platforms: readonly string[]): string[] {
  if (!Array.isArray(list)) return ["romRules: must be an array"];
  const out: string[] = [];
  if (list.length > L.rules) out.push("romRules: must hold at most " + L.rules + " rules");
  for (let i = 0; i < list.length; i++) out.push(...ruleProblems(list[i], platforms, "romRules[" + i + "]"));
  return out;
}

function copyRule(r: Record<string, unknown>): RomRule {
  const out: { platform?: string; extensions?: string[]; bytes?: BytesTest[]; find?: FindTest } = {};
  if (has(r, "platform")) out.platform = r.platform as string;
  out.extensions = (r.extensions as string[]).slice();
  if (has(r, "bytes")) {
    out.bytes = (r.bytes as Record<string, unknown>[]).map((t) => ({ at: t.at as number, hex: t.hex as string }));
  }
  if (has(r, "find")) {
    const f = r.find as Record<string, unknown>;
    const w = f.within as number[];
    const within: [number, number] = [w[0], w[1]];
    out.find = has(f, "text") ? { text: f.text as string, within } : { hex: f.hex as string, within };
  }
  return out as RomRule;
}

/** The good rules of a list, in order, at most 32, each a fresh object of the known keys; a non-array is `[]`. */
export function parseRomRules(list: unknown, platforms: readonly string[]): RomRule[] {
  if (!Array.isArray(list)) return [];
  const out: RomRule[] = [];
  for (let i = 0; i < list.length && out.length < L.rules; i++) {
    if (ruleProblems(list[i], platforms, "romRules[" + i + "]").length === 0) out.push(copyRule(list[i]));
  }
  return out;
}

/** A path's extension: lowercase, the dot included; `""` when there is none (a dotfile has none). Both `/` and `\`
 *  separate; the same answer as core's `extensionLower`, copied because this file imports nothing. */
export function romExtension(path: string): string {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
}
