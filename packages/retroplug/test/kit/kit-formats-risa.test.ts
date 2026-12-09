// risa's half of the kit bank formats a product registers (kit/kit-formats.test.ts holds the shell's, over LSDj's
// format and a test-local one): the id the driver dispatches risa's DMC kits with resolves to risa's format, and an id
// risa's format and another name together is refused. Their subject is the cart's registration, so they stay with the
// cart.
import { test, expect } from "@retroplug/testing";
import { kitFormats, kitFormat, resolveKitFormat } from "../../src/kitFormats";
import type { KitFormat } from "@retroplug/dsp/kitContract";
import { LSDJ_KIT_FORMAT } from "@retroplug/lsdj/kitFormat";
import { RISA_KIT_FORMAT } from "@retroplug/risa/kitFormat";

test("the driver's two ids resolve to the shell's kit formats", () => {
  expect(kitFormats().length).toBe(2);
  expect(kitFormat("lsdj") === LSDJ_KIT_FORMAT).toBe(true);
  expect(kitFormat("risa") === RISA_KIT_FORMAT).toBe(true);
});

test("an id two formats name is refused, naming it", () => {
  const format: KitFormat<unknown> = {
    id: "risa",
    compile: async () => ({ bytes: new Uint8Array(), errors: [] }),
  };
  expect(() => resolveKitFormat("risa", [RISA_KIT_FORMAT, format])).toThrow(
    'two packages register the kit format "risa"',
  );
});
