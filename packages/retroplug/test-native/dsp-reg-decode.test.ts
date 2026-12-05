// F6 (cli/reg-decode.ts): decodeExpansionWrites reconstructs expansion-audio registers from a write log,
// here from synthetic writes. The case that decodes a real VRC6 ROM's drainEvents log and checks freqReg
// against the live decoded state runs in the Mesen repo (packages/mesen/test/cli/dsp-reg-decode).
import { test, expect } from "@retroplug/testing";
import { decodeExpansionWrites } from "../cli/reg-decode";
import { type DebugEvent } from "../src/backend";

// Synthetic register writes: deterministic unit coverage for the VRC7 / S5B / N163 decoders (which have no
// dedicated ROM on the RetroPlug side) and the VRC6 masked-address routing, straight from known bytes.
let seq = 0;
function mkWrites(pairs: [number, number][]): DebugEvent[] {
  return pairs.map(([address, value]) => ({ type: 0, operationType: 1, address, value, programCounter: 0x8000 + seq, scanline: 0, cycle: seq++, frame: 1 }));
}

test("decodeExpansionWrites(vrc6) honors the masked $9003 mirror ($9007 -> shift/halt)", () => {
  // $9007 masks to $9003 in Mesen (addr & 0xF003); an exact-address decode would miss the frequency shift.
  const d = decodeExpansionWrites(mkWrites([[0x9000, 0x3f], [0x9001, 0xfd], [0x9002, 0x80], [0x9007, 0x02]]), "vrc6").vrc6!;
  expect(d[0].freqReg === 253 && d[0].enabled && d[0].duty === 3 && d[0].volume === 15).toBeTruthy();
  expect(d[0].freqShift === 4).toBeTruthy(); // $9007 (=$9003 mirror) bit1 -> shift 4
});

test("decodeExpansionWrites(vrc7) decodes fnum/block/key and honors the $E000 mute", () => {
  // reg 0x10=fnum lo, reg 0x20=(fnum hi | block | key). 0x22 | (0x11&1)<<8 = 0x122 = 290; block 0; key on.
  const d = decodeExpansionWrites(mkWrites([[0x9010, 0x10], [0x9030, 0x22], [0x9010, 0x20], [0x9030, 0x11]]), "vrc7").vrc7!;
  expect(d[0].fnum === 0x122 && d[0].block === 0 && d[0].key).toBeTruthy();
  // While muted ($E000 bit6) the OPLL register writes are disregarded, so nothing lands.
  const m = decodeExpansionWrites(mkWrites([[0xe000, 0x40], [0x9010, 0x10], [0x9030, 0x22]]), "vrc7").vrc7!;
  expect(m[0].fnum === 0 && !m[0].key).toBeTruthy();
});

test("decodeExpansionWrites(s5b) reconstructs a 12-bit period + active-low tone enable", () => {
  // reg0/1 = period lo/hi, reg7 = mixer (tone enable active-low). period ch0 = 0x7f | (0x01<<8) = 0x17f.
  const d = decodeExpansionWrites(mkWrites([[0xc000, 0x00], [0xe000, 0x7f], [0xc000, 0x01], [0xe000, 0x01], [0xc000, 0x07], [0xe000, 0x3e]]), "s5b").s5b!;
  expect(d[0].period === 0x17f && d[0].toneEnabled).toBeTruthy(); // reg7 bit0 = 0 -> enabled
});

test("decodeExpansionWrites(n163) replays the RAM pointer to the channel-7 sound registers", () => {
  // Program channel 7 (base 0x78): freq 0x3E7, wave length 16, volume 0x0F, numChannels 1 (reg 0x7F).
  const d = decodeExpansionWrites(mkWrites([
    [0xf800, 0x78], [0x4800, 0xe7],  // ram[0x78] = freq lo
    [0xf800, 0x7a], [0x4800, 0x03],  // ram[0x7a] = freq mid
    [0xf800, 0x7c], [0x4800, 0xf0],  // ram[0x7c] = freq hi(low2) + wave length (256 - 0xF0 = 16)
    [0xf800, 0x7f], [0x4800, 0x0f],  // ram[0x7f] = numChannels(hi nibble 0 -> 1) + vol ch7 0x0F
  ]), "n163").n163!;
  expect(d[7].freqReg === 0x3e7 && d[7].waveLen === 16 && d[7].numChannels === 1 && d[7].enabled).toBeTruthy();
});
