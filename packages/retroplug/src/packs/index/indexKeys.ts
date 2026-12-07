// The index keys this RetroPlug trusts (docs/downloadable-packs-part4-design.md section 2): base64 of each 32-byte raw
// Ed25519 public key. A list, so a new key can ship before the old one is retired. Empty until part 4c makes the key.
export const PACK_INDEX_KEYS: readonly string[] = [];

declare const tjs: { env: Record<string, string | undefined> } | undefined;

/** RETROPLUG_PACK_INDEX_KEY replaces the list when set: no weaker than RETROPLUG_PACK_PATH, which loads any code. */
export function trustedKeys(): readonly string[] {
  const k = typeof tjs !== "undefined" ? tjs.env.RETROPLUG_PACK_INDEX_KEY : undefined;
  return k ? [k.trim()] : PACK_INDEX_KEYS;
}
