// The store picks a system's node from the platform it detects in the ROM's bytes, not from the file's extension
// (a Game Boy ROM under a .nes name still builds a SameBoy core). The NES, GBA, SMS and Game Gear boot cases
// (a published framebuffer through the stores, with the SMS and GG geometry) run in the Mesen repo
// (packages/mesen/test/cli/app-cores).
import { test, expect } from "@retroplug/testing";
import { createRealBackend } from "../src/realBackend";
import { createAudioDriver } from "../src/audioDriver";
import { RecentStore } from "../src/recentStore";
import { ProjectStore } from "../src/projectStore";
import { buildAppRegistry } from "../src/appHost";

declare const __CONFIG_DIR__: string;
declare const __MGB_ROM__: string;

// The store picks a system's node from the platform it detects in the ROM's bytes, not from the file's extension. A
// file whose name lies still reaches the console its content says (platform.ts detectPlatform), and that platform
// picks the node type the engine builds that console's core from (systemNodeTypeFor). This is what the resource path
// replaced `core` with: there is no wire field to omit, so the guard is the mapping itself. The vehicle is the
// committed mGB Game Boy ROM under a .nes name, so a Game Boy core (SameBoy, in the host) is what must be built.
test("the store picks a system's node type from the ROM it detects, not the file's extension", () => {
  const be = createRealBackend();
  const lying = `${__CONFIG_DIR__}/app-cores/lies.nes`; // a Game Boy ROM under a NES extension
  expect(be.writeFileAtomic(lying, be.readFile(__MGB_ROM__)!)).toBeTruthy();
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  const audio = createAudioDriver(project.graph);
  const res = project.systems.loadRom(lying);
  expect(res != null && "system" in res).toBeTruthy();
  const id = (res as { system: number }).system;
  const system = project.systems.graphSystems()[0];
  expect(system.platform).toBe("gb"); // the content says Game Boy, the extension says .nes
  expect(system.type).toBe("rp.sameboy.gb"); // and the platform, not the extension, picks the node
  audio.renderAudio(500);
  expect(be.getFrame(id)?.published ?? false).toBeTruthy(); // a real SameBoy core, not a refused build
  project.systems.removeSystem(id);
  be.deleteFile(lying);
});
