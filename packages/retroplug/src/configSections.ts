// config.json's sections (docs/modular-graph-phase-f5b-design.md section 6.1): a package owns a root key of the user
// config, exactly as it owns a block of a project's `settings` (projectConfig.ts's sections). The shell keeps every
// non-core root key it does not know verbatim, so the plugin - which lists none of the audio or MIDI packages - writes
// a standalone's `audio` block back instead of erasing it; a section stamped newer than this build's contributor is
// kept verbatim and read as its defaults, refused at the section's own scope; and a write still re-reads the file,
// because two processes (the plugin and a standalone) may share it.
//
// This module is the model plus the parse/serialize half; UserConfigStore owns the file.
import type { ProjectSection } from "@retroplug/core/definePackage";
import { parseSection, putSection, sectionScope, serializeSection, type SectionEntry } from "./sections";
import { configSectionEntries } from "./contributions/app";
import { CORE_CONFIG_KEYS } from "./userConfig";

// The shell's own root keys are derived from its schema (userConfig.ts), so the list a contributor may not take is the
// schema's shape and nothing else. Re-exported here because this is the module the sections' rules live in.
export { CORE_CONFIG_KEYS };

export type ConfigSectionEntry = SectionEntry;

/** config.json's sections: a contributor's absent key stays absent and its reader answers the defaults, so a file is
 *  never stamped with a block nobody set. That is what lets the plugin (no audio section) write a standalone's config
 *  without inventing one, and a file written by an older build round-trip byte for byte. */
const scope = sectionScope({
  tag: "config",
  rest: "config.json",
  ownKeys: "config keys",
  coreKeys: () => CORE_CONFIG_KEYS,
  entries: () => configSectionEntries(),
  fillAbsent: false,
});

/** The package's section under `key`, or undefined for a root key no package of this product contributes (its value is
 *  then kept verbatim). */
export function configSectionEntryOf(
  key: string,
  sections?: readonly ConfigSectionEntry[],
): ConfigSectionEntry | undefined {
  return scope.entryOf(key, sections);
}

/** The section a package contributes under `key`, or undefined for a key no package of this product contributes. */
export function configSectionOf(key: string, sections?: readonly ConfigSectionEntry[]): ProjectSection | undefined {
  return scope.entryOf(key, sections)?.section;
}

/** A contributor's defaults, or `{}` when even those throw. */
export function configSectionDefaults(entry: ConfigSectionEntry): unknown {
  return scope.defaultsOf(entry);
}

/** Every contributor's defaults, by key: what a config that never set a section reads, and what a fresh file starts
 *  with. */
export function defaultConfigSections(sections?: readonly ConfigSectionEntry[]): Record<string, unknown> {
  return scope.defaults(sections);
}

/** A raw section carried up to its contributor's version and parsed, or kept verbatim when it is stamped newer. */
export function parseConfigSection(contributor: ProjectSection, raw: unknown): unknown {
  return parseSection(contributor, raw);
}

/** A section as config.json writes it (see serializeSection). */
export function serializeConfigSection(contributor: ProjectSection, value: unknown): unknown {
  return serializeSection(contributor, value);
}

/** Refuse a root key that is not a section a host may read or write. */
export function assertConfigSectionKey(key: string): void {
  scope.assertKey(key);
}

/** What a READER of a section gets: its contributor's parsed value, or its defaults when the file has never carried the
 *  key or the block is stamped newer than this build reads. */
export function readableConfigSection<T = unknown>(
  sections: Readonly<Record<string, unknown>>,
  key: string,
  contributors?: readonly ConfigSectionEntry[],
): T {
  return scope.readable(sections, key, contributors) as T;
}

/** Store a section by key as an own, enumerable property (see putSection). */
export function putConfigSection(sections: Record<string, unknown>, key: string, value: unknown): void {
  putSection(sections, key, value);
}

/** The sections of a raw config root exactly as the file carried them: every root key the shell does not own, its
 *  value untouched. A block this session does not set is written back from here (the verbatim-keep rule), which is what
 *  preserves a field a newer build added. */
export function rawConfigSections(raw: Record<string, unknown>): Record<string, unknown> {
  const sections: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (CORE_CONFIG_KEYS.includes(key)) continue;
    putConfigSection(sections, key, value);
  }
  return sections;
}

/** The sections of a raw config root: every root key the shell does not own, through its contributor (or kept
 *  verbatim). A contributor's key the file does not have is ABSENT here. */
export function parseConfigSections(
  raw: Record<string, unknown>,
  contributors?: readonly ConfigSectionEntry[],
): Record<string, unknown> {
  return scope.parseAll(raw, contributors);
}

/** A config section registered after the file was read (a pack's): the block the file carried, kept verbatim until now,
 *  parsed through its contributor. A key the file never carried stays absent. */
export function adoptConfigSection(sections: Record<string, unknown>, entry: ConfigSectionEntry): void {
  scope.adopt(sections, entry);
}

/** A section by key as config.json writes it: its contributor's stamping, or the raw value unchanged. */
export function serializeConfigSectionValue(
  key: string,
  value: unknown,
  contributors?: readonly ConfigSectionEntry[],
): unknown {
  return scope.serialize(key, value, contributors);
}
