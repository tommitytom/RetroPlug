// The ROM extensions the cached pack index's console rules name, kept for the open dialogs' filter: a ROM no installed
// pack registers is still pickable, and the pick raises the offer for the pack that would open it. Pure module state,
// on the src side so src/fileSelection.ts reads it without importing ui/; ui/app/packIndex.ts sets it.

let held: readonly string[] = [];

/** Replace the extensions (each with its dot, e.g. ".gb"); an empty list clears them. */
export function setOfferExtensions(list: readonly string[]): void {
  held = [...list];
}

/** The extensions the index offers, in the order they were set. */
export function offerExtensions(): readonly string[] {
  return held;
}
