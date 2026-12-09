// The carts' half of the generic role registry (system-settings/registry.test.ts holds the shell's): the product's role
// kinds with the carts among them, the order the carts' ROM providers fix a system's roles in, and which of the carts'
// roles have a protocol node. Their subjects are the carts' own roles and providers, so they stay with the carts.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { RoleRegistry, type RoleType } from "@retroplug/core/systemRoles";
import { buildAppRegistry } from "../../src/appHost";
import { rolesRegistry } from "../../src/contributions/app";
import { protocolNodeOf } from "../../src/graph/protocolNodes";
import { gbRom, gbaRom, lsdjRom, nesRom } from "../systems/fixtures";
import { blipToasterRom, risaRom, smsggdjRom } from "../systems/cartFixtures";

// risa's host-sync capability tag ("RISA230") in the header prefix, which a real 2.3.0+ build carries.
function risaRomWithSyncMarker(): Uint8Array {
  const rom = risaRom();
  const marker = "RISA230";
  for (let i = 0; i < marker.length; i++) rom[0x10 + i] = marker.charCodeAt(i);
  return rom;
}

// Every role kind `register` registers, in order.
function kindsRegisteredBy(register: () => void): RoleType[] {
  const types: RoleType[] = [];
  const registerRole = RoleRegistry.prototype.registerRole;
  RoleRegistry.prototype.registerRole = function (t) {
    types.push(t);
    registerRole.call(this, t);
  };
  try {
    register();
  } finally {
    RoleRegistry.prototype.registerRole = registerRole;
  }
  return types;
}

test("the app's roles are the product's kinds, and a duplicate is what the generated module refuses", () => {
  // The registry holds roles in a Map keyed by kind and never iterates it, so the order the app registers them in is
  // unobservable: the generated module checks that each kind appears once, and that is the property this pins. A kind
  // lost by a package's app contribution would still show here, whatever order the list is in.
  expect(rolesRegistry.items().map((role) => role.kind).sort()).toEqual([
    "bliptoaster", "bliptoaster-assets", "lsdj-assets", "lsdj-sync", "mesen", "mgb", "nes-n8-midi",
    "risa", "risa-assets", "risa-sync", "sameboy", "sms-sync",
  ]);
});

test("the product's ROM providers fix a system's role-list order", () => {
  // A ROM provider's place in the product list IS behaviour: defaultRoles walks the providers in that order, and the
  // first to match a ROM fixes its feature roles' order. The n8 package's always-on NES provider stands before the
  // carts' (risa's and BlipToaster's), so a NES gets the MIDI passthrough ahead of whatever the cart contributes.
  const reg = buildAppRegistry();
  const kinds = (core: string, platform: string, rom: Uint8Array): string[] =>
    reg.defaultRoles(core as never, platform as never, rom).map((role) => role.kind);

  expect(kinds("mesen", "nes", nesRom())).toEqual(["mesen", "nes-n8-midi"]);
  expect(kinds("mesen", "nes", blipToasterRom())).toEqual([
    "mesen", "nes-n8-midi", "bliptoaster", "bliptoaster-assets",
  ]);
  expect(kinds("mesen", "nes", risaRom())).toEqual(["mesen", "nes-n8-midi", "risa", "risa-assets"]);
  // A sync-capable build adds risa-sync after the two roles risa's provider attaches first.
  expect(kinds("mesen", "nes", risaRomWithSyncMarker())).toEqual([
    "mesen", "nes-n8-midi", "risa", "risa-assets", "risa-sync",
  ]);
  expect(kinds("sameboy", "gb", lsdjRom())).toEqual(["sameboy", "lsdj-sync", "lsdj-assets"]);
  expect(kinds("sameboy", "gb", gbRom())).toEqual(["sameboy"]);
  expect(kinds("mesen", "sms", smsggdjRom())).toEqual(["mesen", "sms-sync"]);
  expect(kinds("mesen", "gba", gbaRom())).toEqual(["mesen"]);
});

test("the protocol-node table names a node for the carts' sync roles and for none of their other roles", () => {
  // The stores place what graph/protocolNodes.ts says, not what a registry says: risa's and smsggdj's sync roles have a
  // node (their work is the audio thread's), and the carts' marker and asset roles have none.
  const app = kindsRegisteredBy(() => buildAppRegistry());
  const cartKinds = ["bliptoaster", "bliptoaster-assets", "risa", "risa-assets", "risa-sync", "sms-sync"];
  for (const kind of cartKinds) {
    expect(app.some((t) => t.kind === kind && t.category === "feature"), kind).toBe(true);
    expect(protocolNodeOf(kind) !== undefined, kind).toBe(kind === "risa-sync" || kind === "sms-sync");
  }
});
