// A saved system's backend "system"-role config reaches its node's settings, in the labels the node reads
// (docs/modular-graph-phase-c3-design.md section 6): the construct-time fields among them, which are what the node
// builds its core with, so a loaded non-default model/highpass is applied AT the boot (not via a post-construct restart
// that would nuke a just-restored savestate). The store stays generic: it forwards whichever role's kind === the core.
// A fresh add sends the same defaults, which are the core's own.
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { RoleRegistry } from "@retroplug/core/systemRoles";
import { registerCoreRoles } from "../_coreRoles";
import "../_trackfix";
import { gbRom, toneRom } from "../systems/fixtures";
import { canonicalJson } from "@retroplug/core/canonicalJson";

// `v` as a document carries it: canonical JSON, its keys sorted.
const canon = (v: unknown): unknown => JSON.parse(canonicalJson(v));

function makeStore() {
  const be = new MockBackend("/cfg");
  const reg = new RoleRegistry();
  registerCoreRoles(reg); // the sameboy system role (model/highpass/linkGroupId/fastBoot)
  return { be, store: new SystemsStore(be, () => {}, reg) };
}

test("adopt gives the node the saved sameboy role config as its settings", () => {
  const { be, store } = makeStore();
  be.seed("/roms/a.gb", gbRom());

  // A saved system whose sameboy role carries a NON-default model (DmgB) + highpass (RemoveDcOffset).
  const roles = [{ kind: "sameboy", config: { model: "dmgB", highpass: "removeDcOffset", linkGroupId: 0, fastBoot: true } }];
  store.adopt({ romPath: "/roms/a.gb", roles });

  const id = store.view()[0].id;
  const boot = be.bootOf(id);
  expect(boot?.type).toBe("rp.sameboy.gb");
  // The settings are the stored config in the labels the node reads: the fields the file carried, and only those (a
  // field it omits leaves the node's own default, which is the core's).
  expect(canon(boot?.settings)).toEqual(canon({
    system: id,
    rom: "res:1",
    romName: "a",
    model: "dmgB",
    highpass: "removeDcOffset",
    fastBoot: true,
    serialOutCapture: "off",
  }));
});

test("adopt gives the node the saved consolefix role config, its construct-time fields included", () => {
  const { be, store } = makeStore();
  be.seed("/roms/a.rpfix", toneRom());

  // A saved fixture system whose consolefix role carries a non-default live field (transpose) and a construct-time
  // one (sdRoot). The store finds the role via r.kind === core, and a fixture system's core is "consolefix".
  const roles = [{ kind: "consolefix", config: { transpose: 5, sdRoot: "/sd" } }];
  store.adopt({ romPath: "/roms/a.rpfix", roles });

  const id = store.view()[0].id;
  const boot = be.bootOf(id);
  expect(boot?.type).toBe("rp.consolefix.tone");
  expect(canon(boot?.settings)).toEqual(canon({
    system: id,
    rom: "res:1",
    romName: "a",
    transpose: 5,
    sdRoot: "/sd",
    // Every construct-time field the stored config leaves out is written at the node's default: an absent field and
    // one at its default are different rebuild keys, so a document must never depend on which it held.
    layout: "mix",
  }));
  expect("level" in (boot?.settings ?? {})).toBe(false); // a param rides the node's params, not its settings
});

test("a fresh add gives its node the role schema's defaults, which are the core's own", () => {
  const { be, store } = makeStore();
  be.seed("/roms/b.gb", gbRom());

  store.addSystem("/roms/b.gb");
  const settings = be.bootOf(store.view()[0].id)?.settings ?? {};
  // A fresh system's role is its schema's parse, whose defaults are the core's own.
  expect(settings.model).toBe("cgbC");
  expect(settings.highpass).toBe("accurate");
  expect(settings.fastBoot).toBe(true);
  expect(settings.colorCorrection).toBe("disabled");
});
