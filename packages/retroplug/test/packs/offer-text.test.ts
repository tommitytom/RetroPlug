// src/packs/resolve/offerText.ts: the UI's texts for a set.
import { test, expect } from "@retroplug/testing";
import { setLines } from "../../src/packs/resolve/setText";
import { choiceLead, memberRows, romOfferLead, setInstallNotice } from "../../src/packs/resolve/offerText";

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
  expect(n.title).toBe("Install Incomplete");
  expect(n.body).toBe("a 1.0.0 is installed and loaded.\nb's download failed");
});

test("nothing installed", () => {
  const n = setInstallNotice({ installed: [], refused: "no network" });
  expect(n).toEqual({ title: "Install Failed", body: "no network" });
  expect(setInstallNotice({ refused: "check for packs first" }).title).toBe("Install Failed");
});

test("a load refusal that stopped the set reads once", () => {
  const refused = { ...live, takesEffect: "now" as const, load: { refused: "no room" } };
  const msg = "a 1.0.0 is installed, and did not load: no room";
  const n = setInstallNotice({ installed: [refused], refused: msg });
  expect(n.body).toBe(msg);
  expect(n.title).toBe("Install Incomplete");
  // a refusal that is not the last member's body still follows it
  expect(setInstallNotice({ installed: [refused], refused: "other" }).body).toBe(`${msg}\nother`);
});

test("only the asked pack, installed already: not Install Failed", () => {
  const n = setInstallNotice({ installed: [] }, { id: "q", version: "3.0.0" });
  expect(n).toEqual({
    title: "Pack Installed Already",
    body: "q 3.0.0 is installed already; it loads at the next launch.",
  });
});

test("installedAsked adds its line", () => {
  const n = setInstallNotice({ installed: [later] }, { id: "q", version: "3.0.0" });
  expect(n.body).toBe(
    "b 2.0.0 takes effect at the next launch.\nq 3.0.0 is installed already; it loads at the next launch.",
  );
});

test("member rows and set lines carry the ROMs' licences", () => {
  const m = {
    id: "a", name: "A Pack", version: "1.2.0", license: "MIT", source: "https://x/y",
    roms: [{ name: "Cart", license: "MIT" }, { name: "Cart (battery)", license: "GPL-3.0" }],
  };
  expect(memberRows(m)).toEqual([
    "A Pack 1.2.0", "License: MIT", "Source: https://x/y", "ROM: Cart (MIT)", "ROM: Cart (battery) (GPL-3.0)",
  ]);
  expect(setLines({ members: [m, { ...m, id: "b", roms: undefined }] })).toEqual([
    "a 1.2.0  MIT  https://x/y",
    "  ROM: Cart (MIT)",
    "  ROM: Cart (battery) (GPL-3.0)",
    "b 1.2.0  MIT  https://x/y",
  ]);
});

test("member rows, choice lead and ROM offer lead", () => {
  const m = { id: "a", name: "A Pack", version: "1.2.0", license: "MIT", source: "https://x/y" };
  expect(memberRows(m)).toEqual(["A Pack 1.2.0", "License: MIT", "Source: https://x/y"]);
  expect(choiceLead("gb")).toBe("gb is provided by more than one pack:");
  expect(romOfferLead("a.rom", "matches")).toEqual(["No installed pack opens a.rom."]);
  expect(romOfferLead("a.rom", "noIndex")).toEqual(["No installed pack opens a.rom.", "No pack index is cached yet."]);
  expect(romOfferLead("a.rom", "noMatch")[1]).toBe("No pack in the index opens this file.");
});
