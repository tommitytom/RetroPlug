// The smsggdj half of the render baseline's cases (render-baseline's four smsggdj renders, render-chunks' two smsggdj
// cases): a cart helper, listed under smsggdj in scripts/cart-tests.json, which leaves with smsggdj. The cases, the
// battery they author and their records are the ones the baseline held when they lived in render-cases.ts (at
// 58ca24aa7^); smsggdj-render-baseline.test.ts runs them through the same engine-job path (render-cases.ts's
// renderCase).
//
// What sounds. smsggdj boots to a blank song, so these cases play songs this file authors into a battery (smsSyncSong's
// metronome, an octave up, and a three-channel chord) and loads by index or by name, one of them clocked by the host's
// running transport. The ROMs are the repo's own (resources/roms), so the cases need no fixture tree. The battery is
// generated here, as it always was; tools/fixtures/render-smsggdj.sav, the CLI leg's copy of it, went with that leg.
import { buildSav } from "@retroplug/smsggdj/codec/sav";
import {
  buildMetronomeBlock,
  buildConfigBlock,
  SMS_SYNC_OFF,
  SMS_SYNC_IN24,
  CHAIN_ENTRIES,
  HIT_NOTE,
  P_CHAINS,
  P_PHRASES,
  P_SONG,
  STEPS_PER_PHRASE,
} from "./smsSyncSong";
import { type Backend, type RenderSpec } from "./render-cases";

declare const __REPO_RESOURCES_DIR__: string;

const SMS = __REPO_RESOURCES_DIR__ + "/roms/smsggdj_v0_45.sms";
const GG = __REPO_RESOURCES_DIR__ + "/roms/smsggdj_v0_45.gg";

const smsSav = (scratch: string) => `${scratch}-smsggdj.sav`;
const smsSyncSav = (scratch: string) => `${scratch}-smsggdj-sync.sav`;

export const SMSGGDJ_CASES: RenderSpec[] = [
  {
    name: "smsggdj/sms/index-0/mix",
    spec: (d) => ({ rom: SMS, sav: smsSav(d), songIndex: 0, durationMs: 4000 }),
    outputs: [""],
  },
  {
    name: "smsggdj/sms/name-chord/mix-48000",
    spec: (d) => ({ rom: SMS, sav: smsSav(d), song: "chord", durationMs: 3000, sampleRate: 48000 }),
    outputs: [""],
  },
  {
    name: "smsggdj/gg/index-1/mix",
    spec: (d) => ({ rom: GG, sav: smsSav(d), songIndex: 1, durationMs: 3000 }),
    outputs: [""],
  },
  {
    // The cart clocked by the host: its sync node turns the running transport into the cart's clock, block by block.
    name: "smsggdj/sms/sync-in24/transport-120bpm",
    spec: (d) => ({
      rom: SMS,
      sav: smsSyncSav(d),
      songIndex: 0,
      durationMs: 4000,
      transport: true,
      bpm: 120,
      roles: [{ kind: "sms-sync", config: { machine: "sms" } }],
    }),
    outputs: [""],
  },
];

export const smsggdjCaseNamed = (name: string): RenderSpec => {
  const c = SMSGGDJ_CASES.find((k) => k.name === name);
  if (!c) throw new Error(`no smsggdj render case named ${name}`);
  return c;
};

/** The ROMs the smsggdj cases need, or why they are not all there. */
export function missingSmsggdjRoms(be: Backend): string | null {
  const missing = [SMS, GG].filter((p) => !be.fileExists(p));
  return missing.length ? `missing ${missing.join(", ")}` : null;
}

// smsggdj's battery: three songs. METRO is smsSyncSong's metronome (a note a beat on the first tone channel), HIGH
// the same an octave up, CHORD a major triad on the three tone channels (the metronome's phrase through chains 1 and
// 2, transposed 4 and 7 semitones).
function smsggdjSav(): Uint8Array {
  const metro = buildMetronomeBlock();
  const high = buildMetronomeBlock();
  for (let i = P_PHRASES; i < P_PHRASES + STEPS_PER_PHRASE * 4; i += 4) if (high[i] === HIT_NOTE) high[i] += 12;
  const chord = buildMetronomeBlock();
  for (const [chain, transpose] of [[1, 4], [2, 7]])
    for (let i = 0; i < CHAIN_ENTRIES; i++) chord.set([0x00, transpose], P_CHAINS + chain * 32 + i * 2);
  for (let row = 0; row < 8; row++) chord.set([0x00, 0x01, 0x02, 0xff], P_SONG + row * 4);
  const songs = [
    { block: metro, name: "METRO" },
    { block: high, name: "HIGH" },
    { block: chord, name: "CHORD" },
  ];
  return buildSav(songs, 32 * 1024, buildConfigBlock(SMS_SYNC_OFF))!;
}

/** Write the batteries the smsggdj cases read under `scratch` (a path prefix of this run's own). */
export function writeSmsggdjScratch(be: Backend, scratch: string): void {
  if (!be.writeFile(smsSav(scratch), smsggdjSav())) throw new Error(`cannot write ${smsSav(scratch)}`);
  // The metronome alone, its OPTIONS block set to IN24: the cart waits for the host's clock, 24 a quarter note.
  const sync = buildSav([{ block: buildMetronomeBlock(), name: "METRO" }], 32 * 1024, buildConfigBlock(SMS_SYNC_IN24))!;
  if (!be.writeFile(smsSyncSav(scratch), sync)) throw new Error(`cannot write ${smsSyncSav(scratch)}`);
}
