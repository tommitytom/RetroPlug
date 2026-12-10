// A stale project - one saved before a role shipped - loads through the REAL ProjectStore and both gains the role and
// actually works.
//
// The pure counterpart (test/systems/store-role-union) proves the store logic over a mock backend. This proves the
// thing the user actually met: an smsggdj project carried `roles: [mesen]` and no `sms-sync` because it predated that
// role, so the cart loaded, booted, armed, showed WAIT and ignored the DAW transport forever (the cart's own half,
// with the real ROM's sequencer, is its pack's test/cli/roles.test.ts). Reconstructed here on trackfix, the fixture
// tracker cart, whose sync role is a metronome the host transport drives.
//
// The second half is what makes this more than a duplicate: it does not stop at "the role is attached", it runs the
// sync node and the transport and asserts the metronome SOUNDS. A union that produced a correctly-named role with a
// wrong or empty config would pass the pure test and fail here.
//
// The runner loads consolefix and trackfix for this file (CONSOLE_FIXTURE_FILES).
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { ProjectStore } from "../src/projectStore";
import { RecentStore } from "../src/recentStore";
import { buildAppRegistry } from "../src/appHost";

declare const __TRACKFIX_PACK__: string;
declare const __CONFIG_DIR__: string;

const ROM_SRC = __TRACKFIX_PACK__ + "/roms/trackfix.rpfix";

const peak = (a: Float32Array): number => {
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    const v = Math.abs(a[i]);
    if (v > m) m = v;
  }
  return m;
};

/** The console's core config as the stale project stores it, away from its defaults (a transpose of 5; layout's own
 *  default is "mix"): the union must leave it as written. */
const STORED_CORE_CONFIG = { layout: "mix", transpose: 5 };

/** A project stamped current but written before `trackfix-sync` existed: the console's roles and trackfix's marker
 *  and assets, and no sync role. */
function staleProjectJson(romPath: string): string {
  return JSON.stringify({
    schemaVersion: "4",
    settings: {},
    systems: [
      {
        platform: "fixture",
        core: "consolefix",
        romPath,
        roles: [
          { kind: "consolefix", config: STORED_CORE_CONFIG },
          { kind: "trackfix", config: {} },
          { kind: "trackfix-assets", config: {} },
        ],
      },
    ],
  });
}

test("a project saved before trackfix-sync existed loads WITH it, and the DAW can clock it", () => {
  const be = createRealBackend();
  const romPath = __CONFIG_DIR__ + "/stale.rpfix";
  expect(be.writeFile(romPath, be.readFile(ROM_SRC)!)).toBeTruthy();
  const projPath = __CONFIG_DIR__ + "/stale.rplg";
  expect(be.writeFile(projPath, new TextEncoder().encode(staleProjectJson(romPath)))).toBeTruthy();

  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  project.systems.setBatteryFlush(false);
  const outcome = project.load(projPath);
  expect(outcome.kind).toBe("loaded");

  const view = project.systems.view();
  expect(view.length).toBe(1);
  const kinds = view[0].roles.map((r) => r.kind);
  console.log(`[project-role-union] roles after load: ${kinds.join(", ")}`);
  expect(kinds.includes("trackfix")).toBeTruthy(); // the stored one survived...
  expect(kinds.includes("trackfix-sync")).toBeTruthy(); // ...and the missing one was attached
  // With the config the provider suggests, not an empty one.
  expect(view[0].roles.find((r) => r.kind === "trackfix-sync")!.config.note).toBe(60);
  // The stored core config is untouched - the union must not have re-derived over it.
  expect(view[0].roles.find((r) => r.kind === "consolefix")!.config).toEqual(STORED_CORE_CONFIG);

  // --- and it actually syncs ---
  const id = view[0].id;
  const audio = createAudioDriver(project.graph);
  audio.setBpm(120);
  // The load's publish placed the system's trackfix-sync node: idle until the transport runs.
  audio.renderAudio(300); // past the core's boot window
  expect(peak(audio.renderAudio(1000))).toBe(0); // stopped: the node sends nothing

  audio.setTransport(true);
  const sounded = peak(audio.renderAudio(2000));
  console.log(`[project-role-union] peak under transport: ${sounded}`);
  // 2 s at 120 bpm is four beats: the metronome's note-ons sound; before the role was attached it was silent forever.
  expect(sounded > 0.001).toBeTruthy();

  audio.setTransport(false);
  project.systems.removeSystem(id);
});
