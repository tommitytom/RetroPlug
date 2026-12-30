// A project saved before a role existed must GAIN that role on load.
//
// `adopt` used to take stored roles wholesale (`config.roles.length ? config.roles : defaultRoles(...)`),
// so a provider only ever ran for a project storing NO roles at all. A `.rplg` written before a feature
// role shipped could therefore never acquire it, and nothing anywhere said so. Met in the wild: an
// smsggdj project authored before `sms-sync` existed loaded, booted, armed, showed WAIT and ignored the
// DAW transport forever - diagnosable only by reading the project file.
//
// The union is safe precisely because a stored list is NOT a curated selection: `setRoleConfig` only
// edits a role's config, and there is no removeRole and no `roles.filter` anywhere in src/ or ui/. So a
// stored list is just whatever the providers produced when the project was first created, and adding
// what today's providers suggest cannot override a user decision - none is expressible.
//
// If a "remove role" affordance is ever added, that stops being true and the union will resurrect a
// removed role. Whoever adds removal has to add a tombstone; there is nothing to tombstone today.
//
// LSDj and the fixture tracker cart (trackfix) are the vehicles; the carts' own cases (smsggdj's sync role and its
// wire-format fallback) are its repo's (`test/cli/roles.test.ts`), and BlipToaster's chip is its
// pack's (BlipToaster's repo: retroplug/test/cli/roles.test.ts).
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { RoleRegistry } from "@retroplug/core/systemRoles";
import { registerCoreRoles } from "../_coreRoles";
import { registerFeatureRoles } from "../_featureRoles";
import { registerLsdjAssetsRole } from "@retroplug/lsdj/lsdjAssetsRole";
import { registerRomProviders } from "../../src/romProviders";
import { buildAppRegistry } from "../../src/appHost";
import { warned } from "../_warnings";
import "../_trackfix";
import { trackfixRom } from "../_trackfix";
import { gbRom, lsdjRom } from "./fixtures";
import { definePackage } from "@retroplug/core/definePackage";
import { APP_BUILDERS } from "../../src/packs/loadPacks";
import { commitContributions } from "../../src/contributions/registry";
import { roleNodesRegistry } from "../../src/contributions/protocolRegistries";

// A test-local sync role on the fixture console, `refusefix-sync`, for the refused-config fallbacks: its `mode` is an
// enum with no per-field fallback, so a value it does not know refuses the whole config, and its provider suggests a
// mode ("b", for a ROM titled REFUSEB) that differs from the schema's default ("a"). It is placed as trackfix's sync
// node, since a stored config is parsed only for a role with a protocol node; a ROM titled REFUSEA gets no suggestion.
const REFUSE_MODES: readonly unknown[] = ["a", "b"];
const REFUSE_TITLE = "REFUSE";
commitContributions([
  ...APP_BUILDERS.app!(
    "refusefix",
    definePackage({
      roles: [
        {
          kind: "refusefix-sync",
          category: "feature",
          schema: {
            parse: (raw: unknown) => {
              const given = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).mode : undefined;
              const mode = given === undefined ? "a" : given;
              if (!REFUSE_MODES.includes(mode)) throw new Error(`refusefix-sync: no mode ${JSON.stringify(mode)}`);
              return { mode };
            },
          },
        },
      ],
      romProviders: [
        (rom) => {
          const title = String.fromCharCode(...rom.header.subarray(8, 8 + REFUSE_TITLE.length + 1));
          return rom.platform === "fixture" && title === `${REFUSE_TITLE}B`
            ? [{ kind: "refusefix-sync", config: { mode: "b" } }]
            : [];
        },
      ],
    }),
  ),
  { registry: roleNodesRegistry, pkg: "refusefix", items: [{ kind: "refusefix-sync", node: "rp.trackfix.sync" }] },
]);

function newStore() {
  const be = new MockBackend("/cfg");
  const reg = new RoleRegistry();
  registerCoreRoles(reg);
  registerFeatureRoles(reg);
  registerLsdjAssetsRole(reg); // as buildAppRegistry does - lsdj-assets lives in its own module
  registerRomProviders(reg);
  return { be, store: new SystemsStore(be, undefined, reg) };
}

const kinds = (store: SystemsStore, id: number): string[] =>
  (store.view().find((v) => v.id === id)?.roles ?? []).map((r) => r.kind);

// An LSDj cart is the shape the union has to get right: a `sameboy` system role plus TWO feature roles
// (lsdj-sync, lsdj-assets), so "append the missing one" and "leave the present one alone" are both
// exercised by one fixture.
function seedLsdj(be: MockBackend): string {
  be.seed("/roms/l.gb", lsdjRom());
  return "/roms/l.gb";
}

test("a stored role list gains a feature role that did not exist when it was saved", () => {
  const { be, store } = newStore();
  const romPath = seedLsdj(be);

  // Exactly the failure: a project written when only lsdj-sync existed.
  const id = store.adopt({ romPath, core: "sameboy", roles: [
    { kind: "sameboy", config: {} },
    { kind: "lsdj-sync", config: { mode: "midiSync", tempoDivisor: 1, autoStart: false } },
  ] });
  expect(id != null).toBeTruthy();
  expect(kinds(store, id!).includes("lsdj-assets")).toBeTruthy();
  expect(kinds(store, id!).includes("lsdj-sync")).toBeTruthy(); // and the stored one survived
});

test("a stored role keeps its own config - the union never resets a user's edit", () => {
  const { be, store } = newStore();
  const romPath = seedLsdj(be);
  const id = store.adopt({ romPath, core: "sameboy", roles: [
    { kind: "sameboy", config: {} },
    { kind: "lsdj-sync", config: { mode: "midiSyncArduinoboy", tempoDivisor: 4, autoStart: true } },
  ] });
  const sync = store.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "lsdj-sync")!;
  // The provider suggests mode "midiSync" / divisor 1. Re-deriving instead of unioning, or unioning in
  // the wrong direction, silently reverts a configured cart to the default sync mode.
  expect(sync.config.mode).toBe("midiSyncArduinoboy");
  expect(sync.config.tempoDivisor).toBe(4);
  expect(sync.config.autoStart).toBe(true);
});

test("the union produces no duplicates, and the same role set a fresh add would", () => {
  const { be, store } = newStore();
  const romPath = seedLsdj(be);
  const fresh = store.addSystem(romPath); // full defaultRoles path
  const adopted = store.adopt({ romPath, core: "sameboy", roles: [
    { kind: "sameboy", config: {} },
    { kind: "lsdj-sync", config: { mode: "midiSync", tempoDivisor: 1, autoStart: false } },
  ] });
  const a = kinds(store, fresh!);
  const b = kinds(store, adopted!);
  expect(b).toEqual(a); // same kinds, same order - roles map straight to the DSP pipeline
  expect(new Set(b).size).toBe(b.length);
});

test("nothing is invented for a ROM no provider matches", () => {
  const { be, store } = newStore();
  be.seed("/roms/plain.gb", gbRom());
  const id = store.adopt({ romPath: "/roms/plain.gb", core: "sameboy", roles: [{ kind: "sameboy", config: {} }] });
  expect(kinds(store, id!)).toEqual(["sameboy"]);
});

test("a stored role whose kind is no longer registered is left alone", () => {
  // A kind with no protocol node places none (graph/protocolNodes.ts), so a stale entry is inert - and dropping
  // it here would silently discard a role belonging to a build the user might go back to.
  const { be, store } = newStore();
  const romPath = seedLsdj(be);
  const id = store.adopt({ romPath, core: "sameboy", roles: [
    { kind: "sameboy", config: {} },
    { kind: "retired-role", config: { keep: 1 } },
  ] });
  expect(kinds(store, id!).includes("retired-role")).toBeTruthy();
  expect(kinds(store, id!).includes("lsdj-sync")).toBeTruthy(); // ...and the union still ran
});

test("an empty stored list still means full re-derive, not an empty system", () => {
  const { be, store } = newStore();
  const romPath = seedLsdj(be);
  const id = store.adopt({ romPath, core: "sameboy", roles: [] });
  const fresh = store.addSystem(romPath);
  expect(kinds(store, id!)).toEqual(kinds(store, fresh!));
});

test("the system role is NOT synthesised - only feature roles are unioned in", () => {
  // Deliberate carve-out. The core-config role (kind === core) feeds adopt's construct-time `settings`
  // blob, which is read from the STORED roles; synthesising one here would start passing zod defaults
  // where `undefined` is passed today and native applies its own. Pinned so a refactor cannot quietly
  // change construct behaviour while looking like a tidy-up.
  const { be, store } = newStore();
  const romPath = seedLsdj(be);
  const id = store.adopt({ romPath, core: "sameboy", roles: [
    { kind: "lsdj-sync", config: { mode: "midiSync", tempoDivisor: 1, autoStart: false } },
  ] });
  expect(kinds(store, id!).includes("sameboy")).toBeFalsy();
  expect(kinds(store, id!).includes("lsdj-assets")).toBeTruthy(); // the feature half still unions
});

function newAppStore() {
  const be = new MockBackend("/cfg");
  return { be, store: new SystemsStore(be, undefined, buildAppRegistry()) };
}

test("a trackfix project saved before its sync role existed gains it on load", () => {
  const { be, store } = newAppStore();
  be.seed("/roms/t.rpfix", trackfixRom("TRAKFIX1"));
  // The project as an older build wrote it: the console's roles, the marker and the assets, no sync role.
  const id = store.adopt({ romPath: "/roms/t.rpfix", core: "consolefix", roles: [
    { kind: "consolefix", config: {} },
    { kind: "trackfix", config: {} },
    { kind: "trackfix-assets", config: { overrides: [] } },
  ] });
  expect(id != null).toBeTruthy();
  const roles = store.view().find((v) => v.id === id)!.roles;
  const sync = roles.find((r) => r.kind === "trackfix-sync");
  expect(sync != null).toBeTruthy();
  expect(sync!.config.note).toBe(60);
  expect(new Set(roles.map((r) => r.kind)).size).toBe(roles.length); // and the stored ones were not doubled
});

test("a trackfix ROM's stored sync role keeps its own config, parsed by its schema", () => {
  const { be, store } = newAppStore();
  be.seed("/roms/t.rpfix", trackfixRom("TRAKFIX1"));
  const id = store.adopt({ romPath: "/roms/t.rpfix", core: "consolefix", roles: [
    { kind: "consolefix", config: {} },
    { kind: "trackfix", config: {} },
    { kind: "trackfix-sync", config: { note: 72 } },
  ] });
  const roles = store.view().find((v) => v.id === id)!.roles;
  expect(roles.find((r) => r.kind === "trackfix-sync")!.config).toEqual({ note: 72 }); // the provider's 60 did not win
  expect(roles.some((r) => r.kind === "trackfix-assets")).toBe(true); // ...and the missing half still unioned
});

test("a trackfix ROM's stored sync note out of range is clamped by the parse, not refused", () => {
  const { be, store } = newAppStore();
  be.seed("/roms/t.rpfix", trackfixRom("TRAKFIX1"));
  const id = store.adopt({ romPath: "/roms/t.rpfix", core: "consolefix", roles: [
    { kind: "consolefix", config: {} },
    { kind: "trackfix-sync", config: { note: 500 } },
  ] });
  const sync = store.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "trackfix-sync")!;
  expect(sync.config).toEqual({ note: 127 });
});

const refusefixOf = (store: SystemsStore, id: number | null) =>
  store.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "refusefix-sync")!;

test("a stored config its schema refuses outright falls back to the role's defaults, logged once", () => {
  // refusefix-sync's mode has no per-field fallback, so a value it does not know refuses the whole config. No provider
  // suggests the role for a ROM titled REFUSEA, so the fallback is the schema's defaults.
  const { be, store } = newAppStore();
  be.seed("/roms/plain.rpfix", trackfixRom(`${REFUSE_TITLE}A1`));
  const { result: id, warnings } = warned(() => store.adopt({ romPath: "/roms/plain.rpfix", core: "consolefix",
    roles: [
      { kind: "consolefix", config: {} },
      { kind: "refusefix-sync", config: { mode: "z" } },
    ] }));
  expect(refusefixOf(store, id).config).toEqual({ mode: "a" });
  expect(warnings.length).toBe(1);
  expect(warnings[0].includes("using the defaults")).toBe(true);
});

test("a refused config falls back to what this ROM's provider suggests, before the schema's defaults", () => {
  // A ROM titled REFUSEB has its provider suggest mode "b", where the schema's own default is "a": falling back to the
  // default would drop what this ROM calls for.
  const { be, store } = newAppStore();
  be.seed("/roms/b.rpfix", trackfixRom(`${REFUSE_TITLE}B1`));
  const { result: id, warnings } = warned(() => store.adopt({ romPath: "/roms/b.rpfix", core: "consolefix", roles: [
    { kind: "consolefix", config: {} },
    { kind: "refusefix-sync", config: { mode: "z" } },
  ] }));
  expect(refusefixOf(store, id).config).toEqual({ mode: "b" });
  expect(warnings.length).toBe(1);
  expect(warnings[0].includes("using what this ROM calls for")).toBe(true);
});

// --- a stored config, parsed for its protocol node -----------------------------------------------
//
// A role with a protocol node hands its config to that node as its settings, which are strict: the planner refuses a
// whole document for one node's settings. So adopt parses each such stored config by its role's schema, as an edit
// and a fresh system's defaults already are; the core's config role and the roles with no node never reach a node,
// and keep what the file says.

test("a stored role with a protocol node is parsed by its schema; the core's role and one with no node stay as " +
  "written", () => {
  const { be, store } = newStore();
  const romPath = seedLsdj(be);
  const { result: id, warnings } = warned(() => store.adopt({ romPath, core: "sameboy", roles: [
    { kind: "sameboy", config: { futureKnob: 1 } },
    { kind: "lsdj-sync", config: { mode: "midiOut" } },
    { kind: "lsdj-assets", config: { overrides: [], futureKnob: 2 } },
  ] }));
  const roles = store.view().find((v) => v.id === id)!.roles;
  // A config the schema accepts keeps every field the schema reads (this one has no unread keys), and gains only the
  // defaults its node would fill anyway: no repair, so nothing is logged.
  const sync = roles.find((r) => r.kind === "lsdj-sync")!.config;
  expect(sync).toEqual({ mode: "midiOut", tempoDivisor: 1, autoStart: false });
  // The core role is kept as written for the store, but its construct blob goes through the same schema, so the
  // unread key is dropped there and the load says so.
  expect(warnings).toEqual([
    '[systems] /roms/l.gb: its stored sameboy config holds a value this build does not read as written: ' +
      'dropped futureKnob 1',
  ]);
  expect(roles.find((r) => r.kind === "sameboy")!.config).toEqual({ futureKnob: 1 });
  expect(roles.find((r) => r.kind === "lsdj-assets")!.config).toEqual({ overrides: [], futureKnob: 2 });
});

test("a key the role's schema does not read is dropped by the parse, and the log names it", () => {
  // A newer build's additive field, or a hand edit: the node never reads it, and the next save no longer carries it.
  const { be, store } = newStore();
  const romPath = seedLsdj(be);
  const { result: id, warnings } = warned(() => store.adopt({ romPath, core: "sameboy", roles: [
    { kind: "sameboy", config: {} },
    { kind: "lsdj-sync", config: { mode: "midiOut", tempoDivisor: 2, futureKnob: 3 } },
  ] }));
  const sync = store.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "lsdj-sync")!;
  expect(sync.config).toEqual({ mode: "midiOut", tempoDivisor: 2, autoStart: false });
  expect(warnings.length).toBe(1);
  expect(warnings[0].includes("futureKnob")).toBe(true);
});

test("a load's notes are logged in one order once its core has built, and not at all when it fails to", () => {
  // Every kind of note one load can make: a repaired field, a config refused outright, a role its node's input is
  // already written by, a second role of a kind, and core-config values the node does not take.
  const roles = () => [
    { kind: "consolefix", config: { transpose: 2.5, futureKnob: 1 } },
    { kind: "trackfix-sync", config: { note: 500 } },
    { kind: "refusefix-sync", config: { mode: "z" } },
    { kind: "refusefix-sync", config: { mode: "a" } },
  ];
  const load = (be: MockBackend, store: SystemsStore) => {
    be.seed("/roms/every.rpfix", trackfixRom(`${REFUSE_TITLE}B1`));
    return warned(() => store.adopt({ romPath: "/roms/every.rpfix", core: "consolefix", roles: roles() }));
  };

  const ok = newAppStore();
  const built = load(ok.be, ok.store);
  expect(built.result !== null).toBe(true);
  const what = "[systems] /roms/every.rpfix:";
  expect(built.warnings).toEqual([
    `${what} its stored trackfix-sync config holds what this build does not read: repaired note 500 to 127`,
    `${what} its stored refusefix-sync config {"mode":"z"} is not one this build reads; ` +
      `using what this ROM calls for, {"mode":"b"}`,
    // What is left out is noted in the placed order, which has the role this ROM calls for ahead of the one that
    // writes its input.
    `${what} its second refusefix-sync role is not placed`,
    `${what} its trackfix-sync role is not placed: its node would write bytes, which its refusefix-sync role's ` +
      `already does`,
    `${what} its stored consolefix config holds a value this build does not read as written: ` +
      `dropped transpose 2.5, dropped futureKnob 1`,
  ]);

  const failing = newAppStore();
  failing.be.putResource = () => ({ error: "refused for the test" });
  const failed = load(failing.be, failing.store);
  expect(failed.result).toBe(null);
  expect(failed.warnings).toEqual(["[systems] /roms/every.rpfix: refused for the test"]);
});
