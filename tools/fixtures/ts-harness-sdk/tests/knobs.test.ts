// The shell's knob answers, public so a console pack's repo can record them for its own node types: systemKnobs splits
// a core config into the live settings, the construct-time fields and the params a system node carries, and
// droppedKnobs names the fields the node would refuse as written. Called on the Game Boy's node type, whose descriptor
// (packages/sameboy/ts/consoles.ts) has live settings and no construct-time field or param of its own.
import { test, expect, systemKnobs, droppedKnobs, type SystemKnobs } from "retroplug-cli";

test("systemKnobs splits a Game Boy's core config as its descriptor declares it", () => {
  const knobs: SystemKnobs = systemKnobs({
    type: "rp.sameboy.gb",
    coreConfig: { model: "cgbE", fastBoot: true, lightTemperature: 0.5, nope: 1 },
    gainDb: -6,
  });
  expect(knobs).toEqual({
    settings: { model: "cgbE", fastBoot: true, lightTemperature: 0.5 },
    construct: {},
    params: { gain: -6 },
  });
});

test("a value the node would refuse is left out, and droppedKnobs names it with its value", () => {
  const config = { model: "nope", fastBoot: "yes", lightTemperature: 2, nope: 1 };
  expect(systemKnobs({ type: "rp.sameboy.gb", coreConfig: config }).settings).toEqual({});
  expect(droppedKnobs("rp.sameboy.gb", config)).toEqual([
    ["model", "nope"],
    ["fastBoot", "yes"],
    ["lightTemperature", 2],
  ]);
});
