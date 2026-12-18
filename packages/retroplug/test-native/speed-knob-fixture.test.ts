// A speed knob through the real engine (docs/handheld-perf-design.md section 3): the fixture console's `pace`, which
// its core reports as the counter consolefix.pace (0 exact, 1 fast). The graph build resolves the role's `auto` per
// host, so the node, built from the pack on this tier, only ever sees exact or fast.
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { RecentStore } from "../src/recentStore";
import { ProjectStore } from "../src/projectStore";
import { buildAppRegistry } from "../src/appHost";

declare const __CONSOLEFIX_ROMS__: string;

function session() {
  const be = createRealBackend();
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  project.systems.setBatteryFlush(false);
  return { be, audio: createAudioDriver(project.graph), project };
}

test("auto runs exact, then fast under the host's performance defaults; an explicit value wins either way", () => {
  const s = session();
  const id = s.project.systems.addSystem(__CONSOLEFIX_ROMS__ + "/tone.rpfix");
  if (id == null) throw new Error("the fixture console did not boot");
  const pace = (): number => {
    s.audio.renderAudio(20);
    return s.be.getCoreCounters(id)["consolefix.pace"];
  };
  try {
    expect(s.project.systems.setRoleConfig(id, "consolefix", { pace: "auto" })).toBeTruthy();
    expect(pace()).toBe(0);
    expect(s.project.graph.setPerfDefaults(true)).toBe(true);
    expect(pace()).toBe(1);
    expect(s.project.systems.setRoleConfig(id, "consolefix", { pace: "exact" })).toBeTruthy();
    expect(pace()).toBe(0);
    expect(s.project.systems.setRoleConfig(id, "consolefix", { pace: "auto" })).toBeTruthy();
    expect(pace()).toBe(1);
    expect(s.project.graph.setPerfDefaults(false)).toBe(true);
    expect(pace()).toBe(0);
  } finally {
    s.project.graph.setPerfDefaults(false);
    s.project.systems.removeSystem(id);
  }
});

test("a config naming no pace goes fast with the defaults and back to exact once they are off", () => {
  const s = session();
  const id = s.project.systems.addSystem(__CONSOLEFIX_ROMS__ + "/tone.rpfix");
  if (id == null) throw new Error("the fixture console did not boot");
  const pace = (): number => {
    s.audio.renderAudio(20);
    return s.be.getCoreCounters(id)["consolefix.pace"];
  };
  try {
    expect(pace()).toBe(0);
    expect(s.project.graph.setPerfDefaults(true)).toBe(true);
    expect(pace()).toBe(1);
    expect(s.project.graph.setPerfDefaults(false)).toBe(true);
    expect(pace()).toBe(0); // written as exact, not omitted, so the node switches the core back
  } finally {
    s.project.graph.setPerfDefaults(false);
    s.project.systems.removeSystem(id);
  }
});
