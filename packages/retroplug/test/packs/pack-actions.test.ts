// Settings > Packs' actions (docs/downloadable-packs-m4b-design.md section 3) over fake hooks and a fake picker: each
// async action ends in a notice, a cancelled picker does nothing, a folder is saved before it loads, and a refusal of
// remove, keep or the config write is the only time the synchronous ones speak.
import { test, expect } from "@retroplug/testing";
import { packActions, type PackActionHost } from "../../ui/app/packActions";
import type { Notice } from "../../src/packs/packSettings";
import type { FileBrowserOpts } from "@retroplug/core/host";

const g = globalThis as Record<string, unknown>;

function host(picked: string | null, saved: "written" | "unchanged" | "refused" = "written") {
  const notices: Notice[] = [];
  const asked: FileBrowserOpts[] = [];
  const config: string[] = [];
  const h: PackActionHost = {
    browse: async (opts) => {
      asked.push(opts);
      return picked;
    },
    notify: (n) => notices.push(n),
    userConfig: {
      addDevelopmentPack: (dir) => (config.push(`+${dir}`), saved),
      removeDevelopmentPack: (dir) => (config.push(`-${dir}`), saved),
    },
  };
  return { h, notices, asked, config };
}

test("Install from File... asks for a .rppack and says what the install did", async () => {
  g.__rp_packInstall = (file: string) =>
    JSON.stringify({ id: "pa", version: "1.0.1", dir: `/d/pa/1.0.1`, takesEffect: "restart", loadedVersion: file });
  const { h, notices, asked } = host("/in/pa.rppack");
  await packActions(h).installFromFile();
  expect(asked).toEqual([{ title: "Install Pack", patterns: ["*.rppack"] }]);
  expect(notices).toEqual([
    { title: "Pack Installed", body: "pa 1.0.1 takes effect at the next launch (/in/pa.rppack is loaded)." },
  ]);
  delete g.__rp_packInstall;
});

test("a cancelled picker installs and saves nothing", async () => {
  const { h, notices, config } = host(null);
  await packActions(h).installFromFile();
  await packActions(h).addFolder();
  expect(notices).toEqual([]);
  expect(config).toEqual([]);
});

test("Add Folder... saves the folder, loads it now and says so; a picked pack.json names its folder", async () => {
  g.__rp_packLoadNow = (dir: string) => JSON.stringify({ refused: `nothing at ${dir}` });
  const one = host("/work/pa/1.0.0");
  await packActions(one.h).addFolder();
  expect(one.asked[0]).toEqual({ title: "Add Development Pack", patterns: ["pack.json"], directory: true });
  expect(one.config).toEqual(["+/work/pa/1.0.0"]);
  expect(one.notices).toEqual([
    {
      title: "Pack Not Loaded",
      body: "/work/pa/1.0.0 stays on the list, and did not load: nothing at /work/pa/1.0.0",
    },
  ]);
  const two = host("C:\\work\\pb\\1.0.0\\pack.json");
  await packActions(two.h).addFolder();
  expect(two.config).toEqual(["+C:\\work\\pb\\1.0.0"]);
  delete g.__rp_packLoadNow;
});

test("a folder config.json will not take is not loaded", async () => {
  let loads = 0;
  g.__rp_packLoadNow = () => (loads++, JSON.stringify({ loaded: "pa" }));
  const { h, notices } = host("/work/pa/1.0.0", "refused");
  await packActions(h).addFolder();
  expect(loads).toBe(0);
  expect(notices[0].title).toBe("Not Saved");
  delete g.__rp_packLoadNow;
});

test("remove, keep and Remove from List speak only when refused", () => {
  g.__rp_packRemove = (id: string) =>
    JSON.stringify(id === "pa" ? { removed: id } : { refused: `pack ${id} is not installed` });
  g.__rp_packKeep = (id: string) => JSON.stringify({ refused: `pack ${id} is not marked for removal` });
  const { h, notices, config } = host(null);
  const act = packActions(h);
  act.remove("pa");
  expect(notices).toEqual([]);
  act.remove("zz");
  act.keep("pa");
  act.removeFolder("/work/pa/1.0.0");
  expect(notices).toEqual([
    { title: "Remove Failed", body: "pack zz is not installed" },
    { title: "Keep Failed", body: "pack pa is not marked for removal" },
  ]);
  expect(config).toEqual(["-/work/pa/1.0.0"]);
  delete g.__rp_packRemove;
  delete g.__rp_packKeep;
});
