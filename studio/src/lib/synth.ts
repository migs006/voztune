/*
 * Synth estilo Minimoog: ajustes guardados no projeto, conversão para o motor de
 * áudio (js/dsp-worklet.js, MoogVoice) e os sons prontos.
 *
 * Os knobs de frequência e de tempo guardam uma posição 0..100 e a conversão para
 * Hz/ms é exponencial (como nos potenciômetros logarítmicos do aparelho).
 */
import type { ControlDef } from './controls';

export interface SynthPatch {
  // osciladores: forma, oitava (−2..+2), semitom, ajuste fino (cents), volume
  w1: number; oc1: number; st1: number; fn1: number; lv1: number;
  w2: number; oc2: number; st2: number; fn2: number; lv2: number;
  w3: number; oc3: number; st3: number; fn3: number; lv3: number;
  nz: number; nzc: number;                     // ruído: volume, cor (0 branco, 1 rosa)
  cut: number; res: number; env: number; kbd: number; drv: number; // filtro
  fa: number; fd: number; fs: number; fr: number;                  // envelope do filtro
  aa: number; ad: number; as: number; ar: number;                  // envelope do volume
  lfr: number; lfw: number; lfp: number; lff: number;              // LFO
  glide: number;
  voice: number;   // synth tocando a nota corrigida junto com a voz (0 = desligado)
  keys: number;    // volume do synth do teclado e da faixa gravada
}

/** Nota gravada na faixa do synth (tempo e duração em s na linha do tempo do projeto). */
export interface SynthNote { t: number; d: number; n: number }

export type SynthKey = keyof SynthPatch;

export const WAVES = ['Triângulo', 'Tri-serra', 'Serra', 'Quadrada', 'Pulso largo', 'Pulso estreito'];
export const WAVES_SHORT = ['Tri', 'Tri-serra', 'Serra', 'Quadr.', 'Pulso L', 'Pulso E'];
/** Oitavas com a marcação de pés do órgão, como no painel do Minimoog. */
export const OCTAVES: { v: number; label: string }[] = [
  { v: -2, label: "32'" }, { v: -1, label: "16'" }, { v: 0, label: "8'" }, { v: 1, label: "4'" }, { v: 2, label: "2'" },
];
export const LFO_WAVES = ['Triângulo', 'Quadrada', 'Aleatória'];

// ---------------------------------------------------------------- conversões
export const cutHz = (v: number) => 20 * Math.pow(1000, v / 100);
export const timeMs = (v: number) => Math.pow(10000, v / 100);           // 1 ms .. 10 s
export const lfoHz = (v: number) => 0.1 * Math.pow(200, v / 100);        // 0,1 .. 20 Hz
export const glideMs = (v: number) => (v <= 0 ? 0 : Math.pow(3000, v / 100)); // 0 .. 3 s

const fmtHz = (hz: number) => (hz >= 1000 ? (hz / 1000).toFixed(hz >= 10000 ? 1 : 2).replace('.', ',') + ' kHz' : Math.round(hz) + ' Hz');
const fmtMs = (ms: number) => (ms >= 1000 ? (ms / 1000).toFixed(ms >= 10000 ? 0 : 1).replace('.', ',') + ' s' : Math.round(ms) + ' ms');
const signed = (v: number, unit: string) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + unit;
const pct = (v: number) => v + '%';

/** Valores que vão para o motor (Hz, ms). */
export function synthToDsp(p: SynthPatch) {
  return {
    ...p,
    cut: cutHz(p.cut),
    fa: timeMs(p.fa), fd: timeMs(p.fd), fr: timeMs(p.fr),
    aa: timeMs(p.aa), ad: timeMs(p.ad), ar: timeMs(p.ar),
    lfr: lfoHz(p.lfr), glide: glideMs(p.glide),
  };
}
export type DspPatch = ReturnType<typeof synthToDsp>;

// ---------------------------------------------------------------- knobs
const lvl = (n: number): ControlDef => ({
  label: `Volume do oscilador ${n}`, short: 'Volume', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
  help: `Quanto do oscilador ${n} entra no mixer. Em 0 ele fica desligado. Somar vários osciladores no máximo satura o filtro, como no Minimoog.`,
});
const semi = (n: number): ControlDef => ({
  label: `Semitom do oscilador ${n}`, short: 'Semitom', min: -12, max: 12, step: 1, fmt: (v) => signed(v, ' st'), bipolar: true,
  help: `Afina o oscilador ${n} em semitons. +7 (quinta) e +12 (oitava) dão sons cheios; +3 e +4 formam acordes.`,
});
const fine = (n: number): ControlDef => ({
  label: `Ajuste fino do oscilador ${n}`, short: 'Fino', min: -50, max: 50, step: 1, fmt: (v) => signed(v, ' c'), bipolar: true,
  help: `Desafina o oscilador ${n} em cents (centésimos de semitom). Uns 5 a 10 cents de diferença entre os osciladores dão o batimento gordo típico do Moog.`,
});
const time = (label: string, short: string, help: string): ControlDef => ({ label, short, min: 0, max: 100, step: 0.5, fmt: (v) => fmtMs(timeMs(v)), help });

export const SYNTH_CONTROLS: Partial<Record<SynthKey, ControlDef>> = {
  lv1: lvl(1), lv2: lvl(2), lv3: lvl(3),
  st1: semi(1), st2: semi(2), st3: semi(3),
  fn1: fine(1), fn2: fine(2), fn3: fine(3),
  nz: {
    label: 'Ruído', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'Ruído no mixer: sopro em flautas, ataque em percussão, vento com o filtro fechado. Branco é mais brilhante, rosa mais grave.',
  },
  cut: {
    label: 'Corte do filtro', short: 'Corte', min: 0, max: 100, step: 0.5, fmt: (v) => fmtHz(cutHz(v)),
    help: 'Frequência de corte do filtro ladder de 24 dB/oitava, o coração do som Moog. Para baixo o som fica escuro e redondo; para cima, brilhante.',
  },
  res: {
    label: 'Ressonância (ênfase)', short: 'Ressonância', min: 0, max: 100, step: 1, fmt: pct,
    help: 'Realça as frequências em volta do corte: som mais "molhado" e chiado. Perto de 100% o filtro começa a assobiar sozinho, como no aparelho.',
  },
  env: {
    label: 'Quantidade do envelope', short: 'Envelope', min: 0, max: 100, step: 1, fmt: pct,
    help: 'Quanto o envelope do filtro abre o corte a cada nota (até 5 oitavas). É o que dá o "uau" no começo das notas.',
  },
  kbd: {
    label: 'Teclado no filtro', short: 'Teclado', min: 0, max: 100, step: 1, fmt: pct,
    help: 'Faz o filtro acompanhar a nota: em 100% ele sobe uma oitava a cada oitava tocada e o brilho fica igual no grave e no agudo.',
  },
  drv: {
    label: 'Saturação do mixer', short: 'Saturação', min: 0, max: 100, step: 1, fmt: pct,
    help: 'Empurra o sinal no filtro até saturar, como os músicos faziam no Minimoog ligando a saída de volta na entrada. Engorda e suja o som.',
  },
  fa: time('Ataque do filtro', 'Ataque', 'Tempo para o filtro abrir até o máximo do envelope depois de cada nota.'),
  fd: time('Queda do filtro', 'Queda', 'Tempo para o filtro voltar do máximo até o nível de sustentação.'),
  fs: { label: 'Sustentação do filtro', short: 'Sustentação', min: 0, max: 100, step: 1, fmt: pct, help: 'Quanto o filtro fica aberto enquanto a nota continua soando.' },
  fr: time('Soltura do filtro', 'Soltura', 'Tempo para o filtro fechar depois que a nota termina.'),
  aa: time('Ataque do volume', 'Ataque', 'Tempo para o som subir até o máximo. Curto = som percussivo; longo = entra devagar, como cordas.'),
  ad: time('Queda do volume', 'Queda', 'Tempo para o volume cair do máximo até a sustentação.'),
  as: { label: 'Sustentação do volume', short: 'Sustentação', min: 0, max: 100, step: 1, fmt: pct, help: 'Volume enquanto a nota continua. Em 0 o som some mesmo segurando a tecla (pluck).' },
  ar: time('Soltura do volume', 'Soltura', 'Tempo para o som sumir depois de soltar a nota.'),
  lfr: {
    label: 'Velocidade do LFO', short: 'Velocidade', min: 0, max: 100, step: 0.5, fmt: (v) => { const hz = lfoHz(v); return (hz < 10 ? hz.toFixed(1) : Math.round(hz).toString()).replace('.', ',') + ' Hz'; },
    help: 'Velocidade da oscilação lenta (LFO), de 0,1 a 20 Hz. Uns 5 Hz soam como vibrato de cantor.',
  },
  lfp: {
    label: 'LFO na afinação (vibrato)', short: 'Vibrato', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : '±' + (v * 2) + ' c'),
    help: 'Quanto o LFO mexe na afinação. Pouco (5 a 15%) dá vibrato; muito dá sirene.',
  },
  lff: {
    label: 'LFO no filtro', short: 'No filtro', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'Quanto o LFO abre e fecha o filtro (até 2 oitavas): o efeito "wah-wah" ou o grave que respira.',
  },
  glide: {
    label: 'Glide (portamento)', short: 'Glide', min: 0, max: 100, step: 0.5, fmt: (v) => (v <= 0 ? 'desligado' : fmtMs(glideMs(v))),
    help: 'Desliza de uma nota para a outra em vez de pular. Marca registrada dos solos de Minimoog. Só desliza quando a nota anterior ainda está soando.',
  },
  voice: {
    label: 'Synth na voz', short: 'Na voz', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'O synth toca a nota que você canta, já corrigida pelo Auto-Tune, junto com a voz: ao vivo, na gravação e na exportação. Em 100% fica com o mesmo volume da voz. Use as oitavas dos osciladores para tocar abaixo ou acima de você.',
  },
  keys: {
    label: 'Volume do teclado', short: 'Teclado', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'mudo' : pct(v)),
    help: 'Volume do synth tocado pelo teclado (do computador ou da tela) e da faixa gravada.',
  },
};

// ---------------------------------------------------------------- sons prontos
type Sound = Omit<SynthPatch, 'voice' | 'keys'>;

const BASE: Sound = {
  w1: 2, oc1: 0, st1: 0, fn1: 0, lv1: 80,
  w2: 2, oc2: 0, st2: 0, fn2: 7, lv2: 70,
  w3: 3, oc3: -1, st3: 0, fn3: 0, lv3: 35,
  nz: 0, nzc: 0,
  cut: 45, res: 30, env: 55, kbd: 50, drv: 25,
  fa: 20, fd: 62, fs: 40, fr: 58,
  aa: 15, ad: 60, as: 90, ar: 55,
  lfr: 74, lfw: 0, lfp: 0, lff: 0,
  glide: 45,
};

export const SYNTH_SOUNDS: { id: string; name: string; desc: string; v: Sound }[] = [
  { id: 'lead', name: 'Lead clássico', desc: 'Duas serras levemente desafinadas e uma quadrada uma oitava abaixo, com glide: o solo de Minimoog do funk e do rock progressivo.', v: BASE },
  { id: 'baixo', name: 'Baixo Moog', desc: 'Grave gordo e redondo, com o filtro dando um "toque" no começo de cada nota.', v: {
    ...BASE, w1: 2, oc1: -1, lv1: 85, w2: 3, oc2: -1, fn2: 5, lv2: 60, w3: 2, oc3: -2, lv3: 50,
    cut: 32, res: 25, env: 50, kbd: 40, drv: 35, fa: 0, fd: 55, fs: 15, fr: 45, aa: 0, ad: 66, as: 75, ar: 40, glide: 0 } },
  { id: 'sub', name: 'Sub grave', desc: 'Quase uma senoide bem grave com glide, para reforçar o grave por baixo do beat (estilo 808).', v: {
    ...BASE, w1: 0, oc1: -1, lv1: 100, lv2: 0, lv3: 0, cut: 30, res: 0, env: 10, kbd: 30, drv: 10,
    fa: 0, fd: 60, fs: 50, fr: 60, aa: 10, ad: 75, as: 70, ar: 62, glide: 55 } },
  { id: 'metais', name: 'Metais', desc: 'Serras com o filtro abrindo devagar no ataque: o naipe de metais sintético dos anos 70 e 80.', v: {
    ...BASE, lv3: 0, fn2: -8, cut: 38, res: 10, env: 50, fa: 48, fd: 68, fs: 60, fr: 58, aa: 40, ad: 60, as: 85, ar: 58, glide: 0, drv: 15 } },
  { id: 'flauta', name: 'Assobio', desc: 'Triângulo puro com um pouco de sopro e vibrato: som doce, bom para seguir a voz.', v: {
    ...BASE, w1: 0, lv1: 90, lv2: 0, lv3: 0, nz: 8, nzc: 1, cut: 70, res: 0, env: 15, kbd: 100, drv: 0,
    fa: 40, fd: 60, fs: 80, fr: 55, aa: 45, ad: 60, as: 95, ar: 55, lfr: 75, lfp: 6, glide: 30 } },
  { id: 'pad', name: 'Pad lento', desc: 'Três serras abertas que entram e saem devagar, com o filtro respirando no LFO: fundo de acordes.', v: {
    ...BASE, fn1: -6, lv1: 70, fn2: 6, lv2: 70, w3: 2, oc3: 1, lv3: 40, cut: 52, res: 15, env: 25, drv: 10,
    fa: 80, fd: 80, fs: 60, fr: 80, aa: 75, ad: 70, as: 90, ar: 80, lfr: 35, lff: 20, glide: 0 } },
  { id: 'acid', name: 'Ácido', desc: 'Uma serra só com muita ressonância e envelope curto: o grave chiado e borbulhante da música eletrônica.', v: {
    ...BASE, lv2: 0, lv3: 0, lv1: 100, cut: 25, res: 80, env: 75, kbd: 30, drv: 45, fa: 0, fd: 55, fs: 0, fr: 45, aa: 0, ad: 60, as: 100, ar: 35, glide: 35 } },
];

export function defaultSynth(): SynthPatch {
  return { ...BASE, voice: 0, keys: 80 };
}

/** Completa um patch salvo (ou ausente) com os valores padrão. */
export function normalizeSynth(p: Partial<SynthPatch> | undefined | null): SynthPatch {
  const d = defaultSynth();
  if (!p) return d;
  const out = { ...d };
  for (const k of Object.keys(d) as SynthKey[]) {
    const v = p[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

export function soundOf(p: SynthPatch): string {
  const s = SYNTH_SOUNDS.find((x) => (Object.keys(x.v) as (keyof Sound)[]).every((k) => Math.abs(x.v[k] - p[k]) < 1e-6));
  return s ? s.id : '';
}

// ---------------------------------------------------------------- teclado do computador
/** Teclas do computador -> semitons acima do Dó da oitava escolhida (como nas DAWs). */
export const KEYMAP: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11,
  KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16,
};
