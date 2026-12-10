// The cart ROM fixtures the cart tests and the not-yet-rewritten shell tests ride: a synthetic image of a cart's ROM
// is that cart's own knowledge (its theme table, bank geometry, markers), so this module imports the carts and
// test/systems/fixtures.ts imports none. A cart helper, listed under every cart's `helpers` in cart-tests.json.

// The risa ROM fixtures are @retroplug/risa's (a synthetic risa image is that cart's own knowledge: its theme table,
// kit bank and version marker), re-exported here so this tree's store, menu and registry tests keep one import.
export { risaRom, risaRomFull, setRisaVersionMarker } from "@retroplug/risa/testFixtures";

