declare module 'demucs-web' {
  interface Spec { leftReal: Float32Array; leftImag: Float32Array; rightReal: Float32Array; rightImag: Float32Array }
  export const CONSTANTS: { SAMPLE_RATE: number; TRAINING_SAMPLES: number; MODEL_SPEC_BINS: number; MODEL_SPEC_FRAMES: number };
  export function prepareModelInput(l: Float32Array, r: Float32Array): { waveform: Float32Array; magSpec: Float32Array };
  export function standaloneIspec(s: Spec, len: number): { left: Float32Array; right: Float32Array };
}
