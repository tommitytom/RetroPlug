// The WAV codec: the pure functions live in @retroplug/dsp/wav, the streaming writer in the shared render library,
// which re-exports both. This shim is the "../wav" the CLI's sessions import.
export * from "../src/render/wav";
