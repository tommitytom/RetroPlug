// src/packs/resolve/offerText.ts: the UI's texts for a set.
import { test, expect } from "@retroplug/testing";
import { setInstallNotice } from "../../src/packs/resolve/offerText";

const live = { id: "a", version: "1.0.0", dir: "/d/a", takesEffect: "now" as const, load: { loaded: "a" } };
const later = { id: "b", version: "2.0.0", dir: "/d/b", takesEffect: "restart" as const };

test("every member loaded", () => {
  const n = setInstallNotice({ installed: [live, { ...live, id: "c" }] });
  expect(n.title).toBe("Packs Installed");
  expect(setInstallNotice({ installed: [live] }).title).toBe("Pack Installed");
  expect(n.body).toBe("a 1.0.0 is installed and loaded.\nc 1.0.0 is installed and loaded.");
});

test("one taking effect at the next launch", () => {
  const n = setInstallNotice({ installed: [live, later] });
  expect(n.body).toBe("a 1.0.0 is installed and loaded.\nb 2.0.0 takes effect at the next launch.");
});

test("a refusal after one installed", () => {
  const n = setInstallNotice({ installed: [live], refused: "b's download failed" });
  expect(n.title).toBe("Pack Installed");
  expect(n.body).toBe("a 1.0.0 is installed and loaded.\nb's download failed");
});

test("nothing installed", () => {
  const n = setInstallNotice({ installed: [], refused: "no network" });
  expect(n).toEqual({ title: "Install Failed", body: "no network" });
  expect(setInstallNotice({ refused: "check for packs first" }).title).toBe("Install Failed");
});

test("installedAsked adds its line", () => {
  const n = setInstallNotice({ installed: [later] }, { id: "q", version: "3.0.0" });
  expect(n.body).toBe(
    "b 2.0.0 takes effect at the next launch.\nq 3.0.0 is installed already; it loads at the next launch.",
  );
});
