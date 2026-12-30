// What a package's section is, wherever it is kept: a block of a project's `settings` (projectConfig.ts) or a root key
// of config.json (configSections.ts). The block functions here are the rules of one contributor's block; sectionScope
// is the rules of one of those two places over the contributors a product registers, and each place has its own scope.
//
// This module imports only the raw migration machinery and the contract's type, so that both of those modules, which are
// reached through import cycles, can build a scope while they load.
import type { ProjectSection } from "@retroplug/core/definePackage";
import { migrateRaw, type RawObject } from "./migrate";

/** A section's contributor and the package that declares it: the generated registry's entry, and the unit a warning
 *  names when the contributor's own code throws. */
export interface SectionEntry {
  readonly pkg: string;
  readonly section: ProjectSection;
}

/** A JSON object, which is what a section's block always is. */
function isObject(value: unknown): value is RawObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The version an unstamped section reads as: the shape before any stamp. A section is not stamped until it first
 *  versions, so its first versioned release declares 2 with a step keyed 1, and every project written before that
 *  release carries the v1 shape. (A root is always stamped, so readNumericVersion's unstamped-is-current rule is the
 *  root's alone.) */
const SECTION_BASELINE_VERSION = 1;

/** A section block's own stamp, or the baseline for a block that has none: an unstamped section reads as version 1 (the
 *  shape before any stamp), which is why the first versioned release declares 2. A ROOT is always stamped, so its
 *  readNumericVersion's unstamped-is-current rule is not this one. */
export function readSectionVersion(block: RawObject): number {
  const stamp = block.schemaVersion;
  return typeof stamp === "number" && Number.isFinite(stamp) ? stamp : SECTION_BASELINE_VERSION;
}

/** The block's stamp when it is newer than `c` reads, else null. */
export function newerStamp(c: ProjectSection, value: unknown): number | null {
  if (c.version === undefined || !isObject(value)) return null;
  const stamped = readSectionVersion(value);
  return stamped > c.version ? stamped : null;
}

/** A raw section carried up to its contributor's version and parsed, or kept verbatim. Kept verbatim when it is stamped
 *  NEWER than its contributor reads: the refuse-newer rule at section scope, so the rest of the file loads and this one
 *  block is neither read nor written. */
export function parseSection(c: ProjectSection, raw: unknown): unknown {
  const block = isObject(raw) ? raw : {};
  const version = c.version;
  // An additive-only section declares no version: nothing is stamped in it, so nothing needs migrating, and a stray
  // stamp in the file is just data its schema drops.
  if (version === undefined) return c.schema.parse(block);
  const stamped = readSectionVersion(block);
  if (stamped > version) return raw;
  return c.schema.parse(migrateRaw(block, stamped, version, c.migrations ?? {}));
}

/** A section as its file writes it: a contributor that declares a version stamps its own, and a block this build kept
 *  verbatim because it is stamped newer is written back exactly as it came. */
export function serializeSection(c: ProjectSection, value: unknown): unknown {
  const version = c.version;
  if (version === undefined || !isObject(value)) return value;
  if (readSectionVersion(value) > version) return value;
  return { ...value, schemaVersion: version };
}

/** Store a section by key as an own, enumerable property. `Object.defineProperty` rather than assignment, because a
 *  hand-edited `__proto__` key is data the shell keeps: assigning it would set the object's prototype and drop the key
 *  on the next save. */
export function putSection(into: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(into, key, { value, enumerable: true, writable: true, configurable: true });
}

/** `patch` applied through the contributor's merge, or its schema over a shallow merge. A contributor's schema parses
 *  the patched block, so a reader gets the same shape a reload would: an unparsed shallow merge would leave a
 *  hand-patched value in memory only. Throws what they throw. */
export function mergeSection(c: ProjectSection, current: unknown, patch: Readonly<Record<string, unknown>>): unknown {
  return c.merge ? c.merge(current, patch) : c.schema.parse({ ...(isObject(current) ? current : {}), ...patch });
}

/** The sections of one place, over the contributors registered there. Every `entries` argument defaults to the
 *  product's registrations as they stand at the call. */
export interface SectionScope {
  /** The package's section under `key`, or undefined for a key no package of this product contributes (its value is
   *  then kept verbatim). */
  entryOf(key: string, entries?: readonly SectionEntry[]): SectionEntry | undefined;
  /** A contributor's defaults, or `{}` and one warning when even those throw: a package's own breakage must not stop
   *  the file from loading, and there is nothing better to read than an empty block. */
  defaultsOf(entry: SectionEntry): unknown;
  /** Every contributor's defaults, by key. */
  defaults(entries?: readonly SectionEntry[]): Record<string, unknown>;
  /** Refuse a key that is not a section a host may read or write: one of the shell's own (whose value in the file would
   *  become an object the next load clamps back to the default), or `__proto__`, which a plain assignment treats as a
   *  prototype rather than as a value. The registry's check refuses a contributor of the shell's keys; `__proto__` it
   *  cannot refuse (a manifest's member of that name is not its JSON's to declare), so this is the one gate for it. */
  assertKey(key: string): void;
  /** What a READER of a section gets: its contributor's parsed value, or its defaults when the block is stamped newer
   *  than this build reads (the refuse-newer rule at section scope). Only the writer keeps the raw block: a reader
   *  handed a block it cannot parse would be typed `T` and hold something else. A scope that leaves an absent key
   *  absent answers its contributor's defaults for one. */
  readable(sections: Readonly<Record<string, unknown>>, key: string, entries?: readonly SectionEntry[]): unknown;
  /** The sections of a raw object: every key the shell does not own, through its contributor or kept verbatim. A
   *  contributor's `parse` may throw on a block this build does not understand; that reads as its defaults, so one
   *  package's breakage is isolated to its section. A filling scope then adds the defaults of each contributor whose
   *  key is absent. */
  parseAll(raw: Readonly<Record<string, unknown>>, entries?: readonly SectionEntry[]): Record<string, unknown>;
  /** A section registered after the file was read (a pack's): the block kept verbatim until now, parsed through its
   *  contributor. An absent key is filled or left absent, as parseAll does. Mutates `sections`. */
  adopt(sections: Record<string, unknown>, entry: SectionEntry): void;
  /** A section by key as its file writes it: its contributor's stamping, or the raw value unchanged. */
  serialize(key: string, value: unknown, entries?: readonly SectionEntry[]): unknown;
}

export function sectionScope(o: {
  /** The warnings' prefix, and the noun in the refusals. */
  tag: "project" | "config";
  /** What a warning says is unchanged: "the rest of ... is unchanged". */
  rest: string;
  /** What a refusal calls the shell's keys: "one of the shell's own ...". */
  ownKeys: string;
  /** The shell's keys and the registered contributors. Thunks: both are reached through import cycles. */
  coreKeys: () => readonly string[];
  entries: () => readonly SectionEntry[];
  /** Whether a contributor's absent key is filled with its defaults. A scope that does not fill writes no block nobody
   *  set, and its readers answer the defaults instead. */
  fillAbsent: boolean;
}): SectionScope {
  /** Warning keys already reported: a contributor's throw is one package's fault, so it is reported once per package
   *  and key, not once per load or per write. */
  const warned = new Set<string>();
  const has = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);

  function warnOnce(entry: SectionEntry, doing: string, error: unknown): void {
    const key = `${entry.pkg}\u0000${entry.section.key}`;
    if (warned.has(key)) return;
    warned.add(key);
    console.warn(
      `[${o.tag}] the ${entry.pkg} package's section ${entry.section.key} threw while ${doing}: ${String(error)}. ` +
        `Reading its defaults instead; the rest of ${o.rest} is unchanged.`,
    );
  }

  function entryOf(key: string, entries: readonly SectionEntry[] = o.entries()): SectionEntry | undefined {
    return entries.find((entry) => entry.section.key === key);
  }

  function defaultsOf(entry: SectionEntry): unknown {
    try {
      return entry.section.defaults();
    } catch (e) {
      warnOnce(entry, "reading its defaults", e);
      return {};
    }
  }

  function parseBlock(entry: SectionEntry, raw: unknown): unknown {
    try {
      return parseSection(entry.section, raw);
    } catch (e) {
      warnOnce(entry, "parsing its saved block", e);
      return defaultsOf(entry);
    }
  }

  return {
    entryOf,
    defaultsOf,
    defaults(entries = o.entries()) {
      const out: Record<string, unknown> = {};
      for (const entry of entries) out[entry.section.key] = defaultsOf(entry);
      return out;
    },
    assertKey(key) {
      if (o.coreKeys().includes(key)) {
        throw new Error(`${key} is one of the shell's own ${o.ownKeys}, not a ${o.tag} section`);
      }
      if (key === "__proto__") throw new Error(`__proto__ is not a ${o.tag} section: it names a prototype`);
    },
    readable(sections, key, entries) {
      const entry = entryOf(key, entries);
      if (!o.fillAbsent && !has(sections, key)) return entry ? defaultsOf(entry) : undefined;
      const raw = sections[key];
      return entry && newerStamp(entry.section, raw) !== null ? defaultsOf(entry) : raw;
    },
    parseAll(raw, entries = o.entries()) {
      const sections: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(raw)) {
        if (o.coreKeys().includes(key)) continue;
        const entry = entryOf(key, entries);
        putSection(sections, key, entry ? parseBlock(entry, value) : value);
      }
      if (o.fillAbsent) {
        for (const entry of entries) {
          if (!has(sections, entry.section.key)) putSection(sections, entry.section.key, defaultsOf(entry));
        }
      }
      return sections;
    },
    adopt(sections, entry) {
      const key = entry.section.key;
      if (has(sections, key)) putSection(sections, key, parseBlock(entry, sections[key]));
      else if (o.fillAbsent) putSection(sections, key, defaultsOf(entry));
    },
    serialize(key, value, entries) {
      const entry = entryOf(key, entries);
      return entry ? serializeSection(entry.section, value) : value;
    },
  };
}
