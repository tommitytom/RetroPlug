// Verifying a pack index: the Ed25519 signature is checked over the exact bytes BEFORE anything parses them, so no
// unverified index is ever read.
import { parseVerifiedIndex, type ParseOptions, type ParseResult } from "./indexFormat";

export const NO_KEY_REFUSAL =
  "this RetroPlug trusts no index key yet (set RETROPLUG_PACK_INDEX_KEY to use a test index)";
const BAD_KEY = "a trusted index key is not an Ed25519 public key";
export const DOES_NOT_VERIFY = "the index's signature does not verify";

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

/** `sig` is index.json.sig's text (base64, an optional trailing newline); `keys` are base64 raw public keys. Never
 *  throws: every failure is a refusal. */
export async function verifyIndex(
  bytes: Uint8Array,
  sig: string,
  keys: readonly string[],
  opts: ParseOptions,
): Promise<ParseResult> {
  if (keys.length === 0) return { refused: NO_KEY_REFUSAL };
  const signature = fromBase64(sig, 64);
  if (!signature) return { refused: "the index's signature is not an Ed25519 signature" };
  const raws: Uint8Array[] = [];
  for (const k of keys) {
    const raw = fromBase64(k, 32);
    if (!raw) return { refused: BAD_KEY };
    raws.push(raw);
  }
  let verified = false;
  try {
    for (const raw of raws) {
      const key = await crypto.subtle.importKey("raw", raw, { name: "Ed25519" }, false, ["verify"]);
      if (await crypto.subtle.verify("Ed25519", key, signature, bytes)) {
        verified = true;
        break;
      }
    }
  } catch {
    return { refused: DOES_NOT_VERIFY };
  }
  if (!verified) return { refused: DOES_NOT_VERIFY };
  return parseVerifiedIndex(bytes, opts);
}
