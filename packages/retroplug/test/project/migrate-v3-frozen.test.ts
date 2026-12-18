// @rp-test-product desktop
// The v2 to v3 step rewrites integer enum values to their string spellings, and it must go on doing that from the lists
// the v2 writers had, not from today's packages: a rename in a cart's enum would otherwise migrate an old project to a
// DEFAULT. This asserts every frozen value of a package this tree holds is still one its schema accepts (the Mesen
// pack's repo holds its own two lists to its schema), and runs the step for every ordinal so the file's own integer
// still means the value its writer meant. An append or a reorder in a package passes (the frozen ordinals have not
// moved); a rename fails here, which is the case the freeze exists to catch.
import { test, expect } from "@retroplug/testing";
import { parseConfig, V3_ROLE_ENUMS } from "../../src/projectConfig";
import { MODEL_VALUES, HIGHPASS_VALUES } from "@retroplug/sameboy/enums";
import { LSDJ_MODE_VALUES } from "@retroplug/lsdj/enums";

/** A v2 file carrying one role, so the step's role-config half runs for its ordinal fields. */
function v2(platform: string, core: string, kind: string, config: Record<string, unknown>): string {
  return JSON.stringify({
    schemaVersion: "2",
    settings: {},
    systems: [{ platform, core, romPath: "/rom", roles: [{ kind, config }] }],
  });
}

const CASES: { platform: string; core: string; kind: string; field: string; current: readonly string[] }[] = [
  { platform: "gb", core: "sameboy", kind: "sameboy", field: "model", current: MODEL_VALUES },
  { platform: "gb", core: "sameboy", kind: "sameboy", field: "highpass", current: HIGHPASS_VALUES },
  { platform: "gb", core: "sameboy", kind: "lsdj-sync", field: "mode", current: LSDJ_MODE_VALUES },
];

test("the frozen v2 lists hold the v2 writer's values, in its order, as literals", () => {
  // Independent of V3_ROLE_ENUMS itself: the cases below iterate the frozen lists, so a reorder or a truncation would
  // move the test and the step together. These are the values a v2 file's ordinal means, and a frozen list may not move
  // at all - that is what makes an old project load the same way forever. A deliberate change here is a change to what
  // every v2 file in the world means, and is not a test to update.
  expect(V3_ROLE_ENUMS).toEqual({
    sameboy: {
      model: ["auto", "dmgB", "mgb", "sgb", "sgbPal", "sgb2", "cgb0", "cgbA", "cgbB", "cgbC", "cgbD", "cgbE", "agb", "gbp"],
      highpass: ["off", "accurate", "removeDcOffset"],
    },
    mesen: {
      region: ["auto", "ntsc", "pal", "dendy", "ntscJapan"],
      channelExportMode: ["mix", "stereoModPins", "pinsPlusRef", "individualMono"],
    },
    "lsdj-sync": {
      mode: [
        "off",
        "midiSync",
        "midiSyncArduinoboy",
        "midiMap",
        "keyboard",
        "keyboardMidi",
        "midiPassthrough",
        "midiOut",
        "masterSync",
      ],
    },
  });
});

for (const { platform, core, kind, field, current } of CASES) {
  // The frozen values the package no longer accepts: a renamed member leaves its old spelling here, and the step would
  // write a value the schema does not know.
  test(`every frozen ${kind}.${field} value is still one the package accepts`, () => {
    const frozen = V3_ROLE_ENUMS[kind][field];
    expect(frozen.filter((value) => !current.includes(value))).toEqual([]);
  });

  test(`v2→v3 maps every ${kind}.${field} ordinal to the value the v2 writer had`, () => {
    for (const [index, value] of V3_ROLE_ENUMS[kind][field].entries()) {
      const cfg = parseConfig(v2(platform, core, kind, { [field]: index }));
      const role = cfg.systems[0]?.roles?.find((r) => r.kind === kind);
      expect(role?.config[field], `${kind}.${field} ordinal ${index}`).toBe(value);
    }
  });
}

// The v2 writer's `mesen` lists: no package of this tree registers the platform, core or role, so a v2 NES system loads
// as a placeholder, and the step's rewrite is read off the placeholder's raw (migrated) entry.
for (const field of ["region", "channelExportMode"]) {
  test(`v2→v3 maps every mesen.${field} ordinal on a system no package registers`, () => {
    for (const [index, value] of V3_ROLE_ENUMS.mesen[field].entries()) {
      const cfg = parseConfig(v2("nes", "mesen", "mesen", { [field]: index }));
      const roles = cfg.placeholders?.[0]?.raw.roles as { kind: string; config: Record<string, unknown> }[] | undefined;
      expect(roles?.find((r) => r.kind === "mesen")?.config[field], `mesen.${field} ordinal ${index}`).toBe(value);
    }
  });
}
