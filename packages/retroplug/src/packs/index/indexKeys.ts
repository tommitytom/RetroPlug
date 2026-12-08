// The index keys this RetroPlug trusts (docs/downloadable-packs-part4-design.md section 2): base64 of each 32-byte raw
// Ed25519 public key. A list, so a new key can ship before the old one is retired.
//
// The first key is the one for tommitytom/retroplug-packs: its private half is that repo's github-pages environment
// secret INDEX_SIGNING_KEY. Rotation: ship the new key in this list first, switch the repo's secret once that release
// is out, and retire the old key only after the releases that carry only it are no longer supported.
export const PACK_INDEX_KEYS: readonly string[] = ["wt3Ue4B5OzYwtbhzrrh6Zz+KJR6G4HLb/VK1fyYBlD8="];

declare const tjs: { env: Record<string, string | undefined> } | undefined;

/** RETROPLUG_PACK_INDEX_KEY replaces the list when set: no weaker than RETROPLUG_PACK_PATH, which loads any code. */
export function trustedKeys(): readonly string[] {
  const k = typeof tjs !== "undefined" ? tjs.env.RETROPLUG_PACK_INDEX_KEY : undefined;
  return k ? [k.trim()] : PACK_INDEX_KEYS;
}
