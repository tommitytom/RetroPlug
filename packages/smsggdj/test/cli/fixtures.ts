// The synthetic smsggdj images RetroPlug's cart fixtures built, moved with the cart's tests, flat beside them and
// import-free: a ROM as the providers and the version gate see it, and the work RAM a test wants the cart to hold.

/** An smsggdj build's ROM as the providers and the version gate see it: a "TMR SEGA" header whose region
 *  nibble says SMS (4) or Game Gear (6), the SMSGGDJ marker at $3640 and a `V<version>` string at $367B -
 *  where the real v0.45 build puts them (the version is NOT adjacent to the marker; the UI string table sits
 *  between). A supported version (0.45 / 0.46 / 0.47) resolves a work-RAM layout, so the live song path is
 *  open. */
export function smsggdjRom(version = "0.45", regionNibble = 4): Uint8Array {
  const b = new Uint8Array(0x8200);
  b.set([0x54, 0x4d, 0x52, 0x20, 0x53, 0x45, 0x47, 0x41], 0x7ff0); // "TMR SEGA"
  b[0x7ff0 + 0xf] = regionNibble << 4; // 4 -> SMS, 5-7 -> Game Gear
  for (let i = 0; i < "SMSGGDJ".length; i++) b[0x3640 + i] = "SMSGGDJ".charCodeAt(i);
  const v = `V${version}`;
  for (let i = 0; i < v.length; i++) b[0x367b + i] = v.charCodeAt(i);
  return b;
}

/** The offsets of a supported build's work RAM the fixtures write (the app half's resolveSmsggdjLayout). */
export interface RamLayout {
  song: number;
  name: number;
  nameLen: number;
  edited: number;
  booted: number;
}

/** smsggdj work RAM (the 8 KB region readRam serves) as a test wants the cart to hold it: the working-song
 *  `block` at the base, the cart's own `song_name` (space-padded, as `rle_name_default` pads it), its
 *  `song_edited` flag, and `ints_on` - the "boot finished" latch. `booted` defaults to TRUE, a cart that
 *  is up, because that is what nearly every test means by "a cart"; `booted: false` is the boot window,
 *  in which the block, the name and the flags are the boot sequence's and not yet the cart's. */
export function smsggdjRam(
  layout: RamLayout,
  opts: { block?: Uint8Array; name?: string; edited?: boolean; booted?: boolean } = {},
): Uint8Array {
  const ram = new Uint8Array(0x2000);
  if (opts.block) ram.set(opts.block, layout.song);
  if (opts.name !== undefined) {
    for (let i = 0; i < layout.nameLen; i++) {
      ram[layout.name + i] = i < opts.name.length ? opts.name.charCodeAt(i) : 0x20;
    }
  }
  ram[layout.edited] = opts.edited ? 1 : 0;
  ram[layout.booted] = (opts.booted ?? true) ? 1 : 0;
  return ram;
}
