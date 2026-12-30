// The two section scopes side by side: a project's `settings` blocks and config.json's root blocks. Each warning and
// refusal is held to its whole text, each scope warns for itself, and the one difference between them that reaches a
// file is held here: a project fills a contributor's absent key with its defaults, and config.json leaves it absent.
import { test, expect } from "@retroplug/testing";
import type { ProjectSection } from "@retroplug/core/definePackage";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores } from "../../src/appStores";
import { UserConfigStore } from "../../src/userConfigStore";
import { parseUserConfigResult, serializeUserConfig, USER_CONFIG_SCHEMA } from "../../src/userConfigSerialization";
import {
  adoptConfigSection,
  assertConfigSectionKey,
  configSectionDefaults,
  defaultConfigSections,
  parseConfigSections,
  readableConfigSection,
} from "../../src/configSections";
import {
  adoptProjectSection,
  assertSectionKey,
  buildConfig,
  defaultSections,
  K_PROJECT,
  parseConfig,
  readableProjectSection,
  sectionDefaults,
  serializeConfig,
} from "../../src/projectConfig";
import { mergeSection } from "../../src/sections";
import { warned } from "../_warnings";

const CONFIG = "/config/config.json";

const VERSIONED: ProjectSection<{ knob: string }> = {
  key: "versioned",
  version: 2,
  schema: { parse: (raw: unknown) => ({ knob: String((raw as { knob?: unknown }).knob ?? "a") }) },
  defaults: () => ({ knob: "a" }),
};

function section(key: string, over: Partial<ProjectSection> = {}): ProjectSection {
  return { key, schema: { parse: (raw: unknown) => raw }, defaults: () => ({ d: 1 }), ...over };
}

const noDefaults = () => {
  throw new Error("no defaults");
};

function refusal(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  return "";
}

const projectFile = (settings: string) => `{"schemaVersion":"${K_PROJECT}","settings":${settings},"systems":[]}`;
const configFile = (rest: string) => `{"schemaVersion":${USER_CONFIG_SCHEMA}${rest}}`;
const settingsOf = (sections: Record<string, unknown>) => ({ ...parseConfig("{}", []).settings, sections });

test("a shell key and a prototype key are refused in each scope's words", () => {
  expect(refusal(() => assertSectionKey("zoom"))).toBe("zoom is one of the shell's own settings, not a project section");
  expect(refusal(() => assertSectionKey("__proto__"))).toBe("__proto__ is not a project section: it names a prototype");
  expect(refusal(() => assertConfigSectionKey("defaultZoom"))).toBe(
    "defaultZoom is one of the shell's own config keys, not a config section",
  );
  expect(refusal(() => assertConfigSectionKey("__proto__"))).toBe(
    "__proto__ is not a config section: it names a prototype",
  );
});

test("a write to a section no package contributes is refused in each scope's words", () => {
  const stores = composeAppStores({ backend: new MockBackend("/config"), contributions: { sections: [], services: [] } });
  expect(refusal(() => stores.project.setSection("acme", {}))).toBe(
    "acme is not a project section this product's packages contribute, so it cannot be written",
  );
  const config = new UserConfigStore(new MockBackend("/config"), () => {}, []);
  expect(refusal(() => config.setSection("acme", {}))).toBe(
    "acme is not a config section this product's packages contribute",
  );
});

test("a patch to a block stamped newer warns once, in each scope's words", () => {
  const block = { schemaVersion: 9, knob: "z" };
  const be = new MockBackend("/config");
  be.seed("/p/newer.rplg", projectFile(JSON.stringify({ versioned: block })));
  be.seed(CONFIG, configFile(`,"versioned":${JSON.stringify(block)}`));
  const stores = composeAppStores({ backend: be, contributions: { sections: [{ pkg: "acme", section: VERSIONED }], services: [] } });
  const config = new UserConfigStore(be, () => {}, [{ pkg: "acme", section: VERSIONED }]);
  stores.project.load("/p/newer.rplg");
  config.load();
  const { warnings } = warned(() => {
    stores.project.setSection("versioned", { knob: "b" });
    stores.project.setSection("versioned", { knob: "b" });
    expect(config.writeSection("versioned", { knob: "b" })).toBe("refused");
    expect(config.writeSection("versioned", { knob: "b" })).toBe("refused");
  });
  expect(warnings).toEqual([
    "[project] the section versioned is stamped schemaVersion 9, this build reads 2: " +
      "keeping it as it is, so the change was not applied.",
    "[config] the section versioned is stamped schemaVersion 9, this build reads 2: leaving it untouched. " +
      "A newer build wrote it.",
  ]);
});

test("a package and key that throw in both scopes warn once in each", () => {
  const entry = {
    pkg: "both",
    section: section("thrower", {
      schema: {
        parse: () => {
          throw new Error("bad block");
        },
      },
    }),
  };
  const { warnings } = warned(() => {
    for (let i = 0; i < 2; i++) {
      expect(parseConfig(projectFile(`{"thrower":{}}`), [entry]).settings.sections).toEqual({ thrower: { d: 1 } });
      expect(parseConfigSections({ thrower: {} }, [entry])).toEqual({ thrower: { d: 1 } });
    }
  });
  expect(warnings).toEqual([
    "[project] the both package's section thrower threw while parsing its saved block: Error: bad block. " +
      "Reading its defaults instead; the rest of the project is unchanged.",
    "[config] the both package's section thrower threw while parsing its saved block: Error: bad block. " +
      "Reading its defaults instead; the rest of config.json is unchanged.",
  ]);
});

test("defaults that throw read as an empty block, with one warning in each scope", () => {
  const entry = { pkg: "nodefaults", section: section("empty", { defaults: noDefaults }) };
  const { warnings } = warned(() => {
    for (let i = 0; i < 2; i++) {
      expect(sectionDefaults(entry)).toEqual({});
      expect(defaultSections([entry])).toEqual({ empty: {} });
      expect(configSectionDefaults(entry)).toEqual({});
      expect(defaultConfigSections([entry])).toEqual({ empty: {} });
    }
  });
  expect(warnings).toEqual([
    "[project] the nodefaults package's section empty threw while reading its defaults: Error: no defaults. " +
      "Reading its defaults instead; the rest of the project is unchanged.",
    "[config] the nodefaults package's section empty threw while reading its defaults: Error: no defaults. " +
      "Reading its defaults instead; the rest of config.json is unchanged.",
  ]);
});

test("a contributor's absent key: a project fills it, config.json leaves it absent and answers the defaults", () => {
  const entry = { pkg: "acme", section: section("late") };

  const parsed = parseConfig(projectFile("{}"), [entry]).settings;
  expect(parsed.sections).toEqual({ late: { d: 1 } });
  const config = parseUserConfigResult(configFile(""), [entry]);
  expect(config.ok && config.model.sections).toEqual({});

  const projectSections: Record<string, unknown> = {};
  adoptProjectSection(projectSections, entry);
  expect(projectSections).toEqual({ late: { d: 1 } });
  const configSections: Record<string, unknown> = {};
  adoptConfigSection(configSections, entry);
  expect(configSections).toEqual({});

  // The readers, over a record that lacks the key: a project's record is filled by its parse, so its reader answers
  // what is there.
  expect(readableProjectSection(settingsOf({}), "late", [entry])).toBe(undefined);
  expect(readableConfigSection({}, "late", [entry])).toEqual({ d: 1 });
  expect(readableConfigSection({}, "unclaimed", [entry])).toBe(undefined);
});

test("a __proto__ key is kept as data through a parse and a write, in each scope", () => {
  const project = parseConfig(projectFile(`{"__proto__":{"a":1}}`), []);
  expect(Object.keys(project.settings.sections)).toEqual(["__proto__"]);
  const written = serializeConfig(buildConfig(project.settings, []), "", (p) => p);
  expect(Object.keys(JSON.parse(written).settings).includes("__proto__")).toBeTruthy();

  const config = parseUserConfigResult(configFile(`,"__proto__":{"a":1}`), []);
  expect(config.ok).toBeTruthy();
  if (!config.ok) return;
  expect(Object.keys(config.model.sections)).toEqual(["__proto__"]);
  expect(Object.keys(JSON.parse(serializeUserConfig(config.model, []))).includes("__proto__")).toBeTruthy();
});

test("a patch goes through the contributor's merge, or else its schema over a shallow merge", () => {
  const clamped = section("clamped", {
    schema: { parse: (raw: unknown) => ({ ...(raw as object), n: Math.min(9, Number((raw as { n?: unknown }).n)) }) },
  });
  expect(mergeSection(clamped, { n: 1, kept: true }, { n: 50 })).toEqual({ n: 9, kept: true });
  expect(mergeSection(clamped, null, { n: 50 })).toEqual({ n: 9 }); // no block to patch
  const merged = section("merged", { merge: (current, patch) => ({ current, patch }) });
  expect(mergeSection(merged, { n: 1 }, { n: 50 })).toEqual({ current: { n: 1 }, patch: { n: 50 } });
});
