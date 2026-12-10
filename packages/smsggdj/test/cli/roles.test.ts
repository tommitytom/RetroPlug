// smsggdj's roles: the cart's half of what RetroPlug's role-union, registry and store-graph tests hold on its own
// fixtures. A session boots the cart's ROMs and gets Mesen's role and its own sms-sync, a project saved before sms-sync
// existed gains it on load and the DAW can clock it, and a stored sms-sync config the store keeps reaches the node as
// settings it accepts. The ROMs are the run's (`-- --roms <dir>`); a synthetic image is staged where a case needs one.
import { test, expect, bootSession } from "retroplug-cli";
import { app, protocolNodes, romBytes, stage } from "./rig.js";
import { smsggdjRom } from "./fixtures.js";
import { SMS_SYNC_IN24, buildSmsMetronomeSav, pokeMetronomeIntoWram } from "./smsSyncSong.js";

const s = bootSession();
const systems = s.project.systems;
await app();
const [smsSyncNode] = await protocolNodes();

/** Run `fn`, capturing every console.warn it makes instead of printing it: its result and the warnings, one line each.
 *  The console is put back however `fn` ends. */
function warned<T>(fn: () => T): { result: T; warnings: string[] } {
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
  try {
    return { result: fn(), warnings };
  } finally {
    console.warn = warn;
  }
}

/** The kinds of the roles of system `id`, in the order `view()` lists them. */
function kindsOf(id: number): string[] {
  return systems.view().find((v) => v.id === id)!.roles.map((r) => r.kind);
}

interface ConsoleView {
  platform: string;
  core: string;
  roles: { kind: string; config: Record<string, unknown> }[];
}

/** Boot `path` through the full loader, hand back its view, and remove the system once `check` has read it. */
function booted(path: string, check: (v: ConsoleView) => void): void {
  const loaded = systems.loadRom(path);
  if (loaded === null || !("system" in loaded)) throw new Error(`${path} did not load: ${JSON.stringify(loaded)}`);
  try {
    const view = systems.view().find((v) => v.id === loaded.system);
    if (!view) throw new Error(`${path}: no system ${loaded.system} in the view`);
    s.audio.renderAudio(200);
    check(view);
  } finally {
    systems.removeSystem(loaded.system);
  }
}

/** A synthetic smsggdj image of the Game Gear (region nibble 6). */
const ggRom = (): Uint8Array => smsggdjRom("0.45", 6);

test("smsggdj boots on the SMS with its sync role", () => {
  booted(stage(s, "cart.sms", romBytes(s, "smsggdj_v0_45.sms")), (v) => {
    expect(v.platform).toBe("sms");
    expect(v.core).toBe("mesen");
    expect(v.roles.map((r) => r.kind).includes("sms-sync")).toBe(true);
  });
});

test("the pack contributes exactly one role, sms-sync, in the feature category", async () => {
  // The category is how the app files the role (a cart's feature, not Mesen's own or a protocol node's).
  const roles = (await app()).default.roles as { kind: string; category: string }[];
  expect(roles.map((r) => r.kind)).toEqual(["sms-sync"]);
  expect(roles[0].category).toBe("feature");
});

test("smsggdj boots on the Game Gear, its sync role tagged gg", () => {
  booted(stage(s, "cart.gg", romBytes(s, "smsggdj_v0_45.gg")), (v) => {
    expect(v.platform).toBe("gg");
    expect(v.core).toBe("mesen");
    expect(v.roles.find((r) => r.kind === "sms-sync")?.config.machine).toBe("gg");
  });
});

test("the cart's roles are Mesen's, then sms-sync, on both machines", () => {
  for (const [name, rom] of [["roles.sms", smsggdjRom()], ["roles.gg", ggRom()]] as const) {
    const id = systems.addSystem(stage(s, name, rom));
    expect(id !== null, name).toBe(true);
    expect(kindsOf(id!), name).toEqual(["mesen", "sms-sync"]);
    systems.removeSystem(id!);
  }
});

test("the smsggdj case that prompted this: a mesen-only project gains sms-sync", () => {
  const path = stage(s, "gain.sms", smsggdjRom());
  const id = systems.adopt({ romPath: path, core: "mesen", roles: [{ kind: "mesen", config: { enableFm: true } }] });
  expect(id != null).toBeTruthy();
  const sync = systems.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "sms-sync");
  expect(sync != null).toBeTruthy();
  expect(sync!.config.machine).toBe("sms"); // tagged with the wire format, as a fresh add would be
  systems.removeSystem(id!);
});

test("a stored config its schema refuses outright falls back to the role's defaults, logged once", () => {
  // sms-sync's machine has no per-field fallback, so a value it does not know refuses the whole config. Without the
  // SMSGGDJ marker no provider suggests sms-sync for this cart, so the fallback is the schema's defaults.
  const plain = smsggdjRom();
  plain.fill(0, 0x3640, 0x3640 + "SMSGGDJ".length);
  const path = stage(s, "plain.sms", plain);
  const { result: id, warnings } = warned(() =>
    systems.adopt({ romPath: path, core: "mesen", roles: [
      { kind: "mesen", config: {} },
      { kind: "sms-sync", config: { machine: "md" } },
    ] }),
  );
  const sync = systems.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "sms-sync")!;
  expect(sync.config).toEqual({ machine: "sms" });
  expect(warnings.length, warnings.join("\n")).toBe(1);
  systems.removeSystem(id!);
});

test("a refused config falls back to what this ROM's provider suggests, before the schema's defaults", () => {
  // A Game Gear smsggdj cart's provider tags its sms-sync "gg" (it reads the EXT port, not Player 2's lines), where the
  // schema's own default is "sms": falling back to that would clock the wrong pins.
  const path = stage(s, "suggest.gg", ggRom());
  const { result: id, warnings } = warned(() =>
    systems.adopt({ romPath: path, core: "mesen", roles: [
      { kind: "mesen", config: {} },
      { kind: "sms-sync", config: { machine: "md" } },
    ] }),
  );
  const sync = systems.view().find((v) => v.id === id)!.roles.find((r) => r.kind === "sms-sync")!;
  expect(sync.config).toEqual({ machine: "gg" });
  expect(warnings.length, warnings.join("\n")).toBe(1);
  systems.removeSystem(id!);
});

// Stored configs a load can hand a protocol role: every field missing, unknown enum values, integers out of range or
// not whole, wrong types, nulls, nested values, a key no schema reads, and not an object at all.
const ADVERSARIAL: unknown[] = [
  {},
  { mode: "midiSyncTurbo", machine: "md" },
  { tempoDivisor: 99 },
  { tempoDivisor: -3 },
  { tempoDivisor: 2.5 },
  { tempoDivisor: Number.NaN },
  { mode: 7, tempoDivisor: "4", autoStart: "yes", machine: 1 },
  { mode: null, tempoDivisor: null, autoStart: null, machine: null },
  { mode: ["midiOut"], tempoDivisor: { n: 2 }, machine: { gg: true } },
  { mode: "midiOut", machine: "gg", futureKnob: 3 },
  [],
];

test("whatever a loaded project stores for sms-sync, its node is handed settings it accepts", () => {
  // What a load's repair rests on: the role's schema, and the fallback when it refuses, yield settings the node's
  // strict schema takes. A refused document makes `adopt` answer null, which is the first check. `systemCount()` is a
  // second witness, independent of the store: the engine plans the document the system's graph yields, and a refused
  // one leaves it on the last one it planned (after the previous removal, none). The role's node placed by type is the
  // shell's, held by store-graph.test.ts.
  const path = stage(s, "adversarial.sms", smsggdjRom());
  for (const config of ADVERSARIAL) {
    const what = `sms-sync ${JSON.stringify(config)}`;
    const roles = [{ kind: "sms-sync", config: config as Record<string, unknown> }];
    const id = warned(() => systems.adopt({ romPath: path, roles })).result;
    expect(id !== null, what).toBe(true);
    s.audio.renderAudio(20);
    const role = systems.view().find((v) => v.id === id)?.roles.find((r) => r.kind === "sms-sync");
    expect(role !== undefined, what).toBe(true);
    expect(smsSyncNode.parseSettings(role!.config), what).toEqual(role!.config);
    expect(["sms", "gg"].includes(role!.config.machine as string), what).toBe(true);
    expect(s.audio.systemCount(), what).toBe(1);
    systems.removeSystem(id!);
    s.audio.renderAudio(20);
    expect(s.audio.systemCount(), what).toBe(0);
  }
});

// --- a project saved before sms-sync existed ---------------------------------------------------------------------
//
// The cart half of project-role-union (which proves the same flow on trackfix, the fixture tracker cart): the shipped
// smsggdj v0.45 ROM, whose real sequencer is what the DAW transport has to move. A stale project, one saved before a
// role shipped, loads through the real ProjectStore and both gains the role and actually works. The second half is what
// makes this more than the pure counterpart: it does not stop at "the role is attached", it runs the sync node and the
// transport and asserts the sequencer MOVES. A union that produced a correctly-named role with a wrong or empty config
// would pass the store's own test and fail here.

const PAUSE = 7;
const PHRASE_STEP = 0x1b02;
const PHRASE_STEPS = 16;

/** A project stamped current but written before `sms-sync` existed: the mesen core role and nothing else, which is
 *  byte-for-byte the shape of the `.rplg` that prompted this. */
function staleProjectJson(romPath: string, savPath: string): string {
  return JSON.stringify({
    schemaVersion: "3",
    settings: { layout: "auto", midiRouting: "sendToAll", audioRouting: "stereo", zoom: 0 },
    systems: [
      {
        platform: "sms",
        core: "mesen",
        romPath,
        savPath,
        roles: [
          {
            kind: "mesen",
            config: {
              region: "auto",
              removeSpriteLimit: false,
              enableFm: false,
              apuLatencyMs: 1.4,
              channelExportMode: "mix",
            },
          },
        ],
      },
    ],
  });
}

test("a project saved before sms-sync existed loads WITH it, and the DAW can clock it", () => {
  const be = s.backend;
  const romPath = stage(s, "stale.sms", romBytes(s, "smsggdj_v0_45.sms"));
  // The battery the project points at: the metronome song, ROM configured for IN24.
  const savPath = `${be.configDir()}/stale.sav`;
  expect(be.writeFile(savPath, buildSmsMetronomeSav(SMS_SYNC_IN24))).toBeTruthy();
  const projPath = `${be.configDir()}/stale.rplg`;
  // The project names its files beside itself (a relative path resolves against the project's folder, so the run's
  // config folder may be relative too).
  expect(romPath.endsWith("/stale.sms")).toBe(true);
  expect(be.writeFile(projPath, new TextEncoder().encode(staleProjectJson("stale.sms", "stale.sav")))).toBeTruthy();

  const outcome = s.project.load(projPath);
  expect(outcome.kind, JSON.stringify(outcome)).toBe("loaded");

  const view = systems.view();
  expect(view.length).toBe(1);
  const kinds = view[0].roles.map((r) => r.kind);
  expect(kinds.includes("mesen")).toBeTruthy(); // the stored one survived...
  expect(kinds.includes("sms-sync")).toBeTruthy(); // ...and the missing one was attached
  // Tagged with the wire format, not left to a default that happens to be right.
  expect(view[0].roles.find((r) => r.kind === "sms-sync")!.config.machine).toBe("sms");
  // The stored core config is untouched: the union must not have re-derived over it.
  expect(view[0].roles.find((r) => r.kind === "mesen")!.config.enableFm).toBe(false);

  // --- and it actually syncs ---
  const id = view[0].id;
  const audio = s.audio;
  audio.renderAudio(3000); // boot: splash, config_load (takes IN24), song_new
  expect(pokeMetronomeIntoWram(be, id) > 0).toBeTruthy();
  // The load's publish placed the system's sms-sync node: idle until the transport runs.

  audio.pressButton(id, PAUSE, true);
  audio.renderAudio(100);
  audio.pressButton(id, PAUSE, false);
  audio.renderAudio(200);

  audio.setBpm(120);
  audio.setTransport(true);
  const before = be.readRam(id)![PHRASE_STEP];
  audio.renderAudio(3000);
  const after = be.readRam(id)![PHRASE_STEP];
  const advanced = (after - before + PHRASE_STEPS) % PHRASE_STEPS;
  // 3 s at 120 bpm is 24 rows, which is 8 mod 16. Anything nonzero means the transport reached the cart; before this
  // fix it was exactly 0, forever.
  expect(advanced > 0).toBeTruthy();
  audio.setTransport(false);
  systems.removeSystem(id);
});
