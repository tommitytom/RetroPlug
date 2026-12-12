// risa song-payload record codec: the length checks on a synthetic record, and the encode/decode round trip at every
// record version the codec reads. The cases that compare a decoded record with risa's own parser output, and its
// byte-identical re-encode of risa's own records, are ./oracle.test.ts.
// Moved from packages/risa/ts/test/record.test.ts (part 6d-1).
import { test, expect } from "retroplug-cli";
import { app } from "./rig.js";
import { extraRecord, songRecord } from "./saves.js";

const { decodeRecord, encodeRecord, expandRecordToWorking } = await app();

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

test("decodeRecord rejects a length-header / buffer-size mismatch", () => {
  // The header says the record's whole length; hand it a 100-byte slice.
  expect(() => decodeRecord(extraRecord().slice(0, 100))).toThrow();
});

test("decodeRecord rejects a record whose payload does not consume its declared length", () => {
  const bytes = extraRecord();
  const grown = new Uint8Array(bytes.length + 1);
  grown.set(bytes);
  grown[0] = (bytes.length + 1) & 0xff; // bump the length header to match the buffer...
  grown[1] = ((bytes.length + 1) >> 8) & 0xff; // ...so the walk stops one byte short of the end
  expect(() => decodeRecord(grown)).toThrow();
});

test("every record version 2 to 7 round-trips through encodeRecord/decodeRecord byte for byte", () => {
  for (let version = 2; version <= 7; version++) {
    const bytes = songRecord(`V${version}`, 5, version);
    const rec = decodeRecord(bytes);
    expect(rec.recordVersion, `v${version}: the decoded version`).toBe(version);
    expect(rec.name, `v${version}: the name`).toBe(`V${version}`);
    expect(sameBytes(encodeRecord(rec), bytes), `v${version}: re-encoded identical`).toBe(true);
    expect(expandRecordToWorking(bytes).length, `v${version}: the working image`).toBe(0x8000);
  }
});
