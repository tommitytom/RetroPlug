// Verifying a pack index: the Ed25519 signature is checked over the exact bytes BEFORE anything parses them, so no
// unverified index is ever read.
import { parseIndex, type ParseOptions, type ParseResult } from "./indexFormat";

function fromBase64(text: string, length: number): Uint8Array | undefined {
  try {
    const bin = atob(text.trim());
    if (bin.length !== length) return undefined;
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return undefined;
  }
}

/** `sig` is index.json.sig's text (base64, an optional trailing newline); `keys` are base64 raw public keys. */
export async function verifyIndex(
  bytes: Uint8Array,
  sig: string,
  keys: readonly string[],
  opts: ParseOptions,
): Promise<ParseResult> {
  if (keys.length === 0)
    return { refused: "this RetroPlug trusts no index key yet (set RETROPLUG_PACK_INDEX_KEY to use a test index)" };
  const signature = fromBase64(sig, 64);
  if (!signature) return { refused: "the index's signature is not an Ed25519 signature" };
  let verified = false;
  for (const k of keys) {
    const raw = fromBase64(k, 32);
    if (!raw) return { refused: "a trusted index key is not an Ed25519 public key" };
    const key = await crypto.subtle.importKey("raw", raw, { name: "Ed25519" }, false, ["verify"]);
    if (await crypto.subtle.verify("Ed25519", key, signature, bytes)) {
      verified = true;
      break;
    }
  }
  if (!verified) return { refused: "the index's signature does not verify" };
  return parseIndex(bytes, opts);
}
