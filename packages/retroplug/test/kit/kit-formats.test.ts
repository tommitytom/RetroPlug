// The kit bank formats a product registers (src/kitFormats.ts, docs/modular-graph-phase-f1-design.md section 3).
// Which format an id names is a package's app contribution, so the driver resolves it through the generated list
// rather than importing a cart's assembler; here: the id the driver dispatches LSDj with resolves to LSDj's format, an
// id nothing registers is refused, an id two formats name is refused rather than resolved by luck, and a test-local
// format resolves by its own id beside LSDj's.
import { test, expect } from "@retroplug/testing";
import { kitFormats, kitFormat, resolveKitFormat } from "../../src/kitFormats";
import type { KitFormat } from "@retroplug/dsp/kitContract";
import { LSDJ_KIT_FORMAT } from "@retroplug/lsdj/kitFormat";

const localFormat = (id: string): KitFormat<unknown> => ({
  id,
  compile: async () => ({ bytes: new Uint8Array(), errors: [] }),
});

test("the driver's id for LSDj resolves to LSDj's kit format, and the product registers each id once", () => {
  expect(kitFormat("lsdj") === LSDJ_KIT_FORMAT).toBe(true);
  const ids = kitFormats().map((f) => f.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test("an id no package registers is refused, naming it", () => {
  expect(() => kitFormat("nope")).toThrow('no package registers the kit format "nope"');
});

test("an id two formats name is refused, naming it", () => {
  expect(() => resolveKitFormat("lsdj", [LSDJ_KIT_FORMAT, localFormat("lsdj")])).toThrow(
    'two packages register the kit format "lsdj"',
  );
});

test("a test-local format resolves by its own id beside LSDj's, and neither shadows the other", () => {
  const local = localFormat("localfmt");
  expect(resolveKitFormat("localfmt", [LSDJ_KIT_FORMAT, local]) === local).toBe(true);
  expect(resolveKitFormat("lsdj", [LSDJ_KIT_FORMAT, local]) === LSDJ_KIT_FORMAT).toBe(true);
});
