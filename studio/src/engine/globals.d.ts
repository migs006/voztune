/*
 * Tipos do motor de áudio. Esses nomes vêm dos scripts comuns em /js
 * (carregados antes da interface no index.html), não de imports.
 */
export {};

declare global {
  type DelayDivision = '1/2' | '1/4D' | '1/4' | '1/4T' | '1/8D' | '1/8' | '1/8T' | '1/16';

  interface EngineSettings {
    retune: number; humanize: number; mix: number;
    transpose: number; formant: number; octave: number;
    harm: number; harmMode: number; dist: number; distStyle: number;
    vibDepth: number; vibRate: number; vibDelay: number;
    hp: number; body: number; presence: number; air: number; lp: number; drive: number;
    gate: number; deess: number;
    dblAmount: number; dblDetune: number; dblWidth: number;
    delayDiv: DelayDivision; delayFb: number; delayTone: number; delayMix: number;
    revSize: number; revDamp: number; revPredelay: number; revMix: number;
  }

  interface FactoryPreset {
    id: string; name: string; desc: string;
    basis: 'fonte' | 'parcial' | 'estimativa';
    sourced: string;
    songKey?: { key: number; scale: string }; // tom da música do preset: palpite até ouvir a voz
    sources: { label: string; url: string }[];
    settings: Partial<EngineSettings>;
  }

  const NOTE_NAMES: string[];
  const NOTE_NAMES_PT: string[];
  const SCALES: Record<string, { label: string; steps: number[] | null }>;
  function scaleNotes(key: number, scaleId: string): boolean[];
  function midiToNoteName(midi: number): { name: string; pc: number; cents: number };
  function detectKey(hist: number[]): { key: number; mode: 'major' | 'minor'; score: number };
  interface RankedKey { key: number; mode: 'major' | 'minor'; inside: number; confidence: number }
  function sameNotes(keyA: number, scaleA: string, keyB: number, scaleB: string): boolean;
  function rankKeys(hist: number[]): RankedKey[];
  function addPitch(hist: number[], midi: number, weight: number): void;
  function voiceHist(midi: ArrayLike<number>, hop: number): { hist: number[]; seconds: number };
  function detectBeatKey(x: Float32Array, sr: number): RankedKey[] | null;
  function detectTempo(x: Float32Array, sr: number): { bpm: number; confidence: number } | null;
  function detectGrid(x: Float32Array, sr: number): { bpm: number; offset: number } | null;
  function djWorkletSource(): void;

  const DEFAULT_SETTINGS: EngineSettings;
  const FACTORY_PRESETS: FactoryPreset[];
  function presetSettings(p: FactoryPreset): EngineSettings;
  const DELAY_DIVISIONS: Record<DelayDivision, { label: string; beats: number }>;

  function autotuneWorkletSource(): void;
  function encodeWav(left: Float32Array, right: Float32Array | null, sampleRate: number): Blob;
  function encodeMp3(L: Float32Array, R: Float32Array, sampleRate: number, onProgress?: (f: number) => void, signal?: AbortSignal): Promise<Blob>;

  class VocalChain {
    constructor(ctx: BaseAudioContext);
    input: GainNode;
    out: AudioNode;
    setEQ(v: Partial<Pick<EngineSettings, 'hp' | 'body' | 'presence' | 'air' | 'lp'>>): void;
    setDrive(drive: number): void;
    setClean(v: { gate: number; deess: number }): void;
    setDoubler(v: { amount?: number; detune?: number; width?: number }): void;
    setDelay(v: { time?: number; feedback?: number; tone?: number; mix?: number }): void;
    setReverb(v: { size?: number; damp?: number; predelay?: number; mix?: number }): void;
    setOutput(db: number): void;
  }
}

