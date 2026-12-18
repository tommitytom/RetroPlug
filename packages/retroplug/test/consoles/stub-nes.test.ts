// @rp-test-product desktop
// test/_stubNes.ts, the pure tier's console claiming `nes`, wakes what RetroPlug's N8 packages register for that
// platform, as a NES pack's console does: the real cart (rp.n8.nes) is offered for it, and its descriptor classifies,
// places and reads the battery of an iNES ROM. The counterpart of product-without-console.test.ts, where nothing
// claims `nes` and the cart is dormant. Bundled against the desktop product, so no other console claims `nes`.
import { test, expect } from "@retroplug/testing";
import { STUB_NES_CORE, STUB_NES_NODE_TYPE, stubNesRom } from "../_stubNes";
import {
  defaultCoreFor,
  detectPlatform,
  realCartOf,
  registeredCores,
  registeredRealCarts,
  romHasBattery,
  systemNodeTypeFor,
} from "../../src/consoles";

test("the bundle is the desktop product's: the stub is the one console besides the Game Boy", () => {
  expect([...registeredCores()]).toEqual(["sameboy", STUB_NES_CORE]);
});

test("an iNES ROM classifies as nes, places the stub's node and reads its battery bit", () => {
  expect(detectPlatform(stubNesRom())).toBe("nes");
  expect(systemNodeTypeFor("nes")).toBe(STUB_NES_NODE_TYPE);
  expect(defaultCoreFor("nes")).toBe(STUB_NES_CORE);
  expect(romHasBattery(stubNesRom({ battery: true }), "nes")).toBe(true);
  expect(romHasBattery(stubNesRom(), "nes")).toBe(false);
});

test("with a console claiming nes, the N8's real cart is active for it", () => {
  expect(realCartOf("nes")).toEqual({ platform: "nes", cartNode: "rp.n8.nes" });
  expect(registeredRealCarts().some((cart) => cart.platform === "nes")).toBe(true);
});
