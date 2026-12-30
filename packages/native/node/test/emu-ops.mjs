// The shared emulator matrix for the Node-vs-QuickJS host parity test. Unlike ops.mjs (which pokes
// __rpcSend directly), this drives the REAL control plane: bootSession, the project/systems store,
// the protocol script nodes and the audio driver. Both hosts import the SAME built SDK bundle
// (build/cli-sdk/retroplug-cli.js), so the only difference between the two runs is the codec and the
// JS runtime underneath.
//
// Must run on plain QuickJS as well as Node: no node: imports, no Buffer.

import { fnv1a } from "./ops.mjs";

/** FNV-1a over the raw bytes of a Float32Array, so rendered PCM can be compared exactly. */
export function hashPcm(f32) {
    return fnv1a(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength));
}

/** Peak absolute sample, rounded, so "did it actually make sound" is checkable without a golden. */
export function peak(f32) {
    let m = 0;
    for (let i = 0; i < f32.length; i++) {
        const a = f32[i] < 0 ? -f32[i] : f32[i];
        if (a > m) m = a;
    }
    return Math.round(m * 1000) / 1000;
}

/**
 * Boot the control plane and drive two systems. `sdk` is the built SDK bundle's namespace; `gbRom`
 * is a path to a Game Boy ROM (mGB), loaded from the file as a second system beside the embedded one.
 * Returns [label, value] pairs in a fixed order.
 *
 * Coverage: bootSession (backend + registry + stores), the embedded Game Boy core,
 * an on-disk Game Boy ROM as a second SameBoy system, audio rendering and snapshot reads (binary out).
 * (The addon loads no pack, so a NES, which a console pack runs, cannot run here, and neither can the debug
 * facet's NES-only APU read.)
 */
export function runEmu(sdk, gbRom) {
    const s = sdk.bootSession();
    const out = [];
    const rec = (label, value) => out.push([label, value]);

    rec("sampleRate", s.audio.sampleRate());

    // --- the embedded Game Boy core (mGB, no external file) ---
    const gb = s.project.systems.loadEmbedded("mgb");
    if (gb == null) throw new Error("loadEmbedded failed");
    rec("gb:id", gb);

    // Render past the splash, then drive a note. mGB is a synth: it is SILENT until MIDI arrives, and
    // comparing two buffers of zeroes would prove nothing, so the note-on is load-bearing for the test.
    s.audio.renderAudio(2000);
    s.audio.stageMidiIn([0x90, 60, 100]); // note on, ch1 -> mGB pulse 1
    const gbPcm = s.audio.renderAudio(250);
    rec("gb:pcmLen", gbPcm.length);
    rec("gb:pcmHash", hashPcm(gbPcm));
    rec("gb:peak", peak(gbPcm));

    // Snapshot reads: binary out through the emulator facet. LENGTH only, deliberately.
    //
    // readState is NOT byte-stable run to run, and that is CORRECT, not a defect: SameBoy models
    // unpredictable power-on RAM by filling WRAM / HRAM / OAM / extra-OAM / wave RAM with GB_random()
    // at reset (Core/gb.c:1460-1630), and Core/random.c seeds that generator from time(NULL) in a
    // library constructor. Two runs in the same wall-clock second agree; runs a second apart do not.
    // (Confirmed by pinning time() via LD_PRELOAD: the savestate then repeats exactly.)
    //
    // It does NOT reach the audio or the battery - across five widely separated forced seeds the
    // rendered PCM and readSram were byte-identical, which is why the hashes below are safe to assert
    // and why SRAM auto-save does not spuriously dirty. Only whole-savestate and whole-WRAM reads
    // carry the randomness, so never hash those in a regression test.
    const gbState = s.backend.readState(gb);
    rec("gb:stateLen", gbState ? gbState.length : null);

    // --- a second mGB, from a file on disk ---
    if (!s.backend.fileExists(gbRom)) throw new Error(`rom not found: ${gbRom}`);
    const gb2 = s.project.systems.addSystem(gbRom);
    if (gb2 == null) throw new Error(`could not load ${gbRom}`);
    rec("gb2:id", gb2);

    s.audio.renderAudio(2000); // past the second mGB's own boot, which ignores MIDI until it is done
    // One note on each of two MIDI channels: measured on the addon, the first system sounds for the channel-2 note and
    // the second for the channel-1 one, so both systems are made to sing and the per-system buffers below are two
    // sounding systems, not one and near-silence.
    s.audio.stageMidiIn([0x90, 64, 100]); // note on, ch1
    s.audio.stageMidiIn([0x91, 67, 100]); // note on, ch2
    const mixPcm = s.audio.renderAudio(250);
    rec("mix:pcmLen", mixPcm.length);
    rec("mix:pcmHash", hashPcm(mixPcm));
    rec("mix:peak", peak(mixPcm));

    // Per-system rendering: one interleaved buffer per system (two loaded by now).
    const perSystem = s.audio.renderAudioPerSystem(100);
    rec("perSystem:count", perSystem.length);
    rec("perSystem:hashes", perSystem.map(hashPcm).join(","));
    rec("perSystem:peaks", perSystem.map(peak));

    return out;
}
