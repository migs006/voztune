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
  // vozes: unison (1..5 por oscilador) e quanto elas se espalham (cents), mono/poli
  uni: number; uds: number; poly: number;
  pe: number; pd: number;                      // envelope de afinação: semitons, queda
  lpw: number;                                 // LFO na largura do pulso (PWM)
  arp: number; ard: number; aro: number;       // arpejador: modo, divisão, oitavas
  chm: number; cho: number;                    // chorus: modo (0, I, II), quantidade
  dly: number; dld: number; dlf: number; dlp: number; // eco: volume, divisão, repetições, pingue-pongue
  rvb: number; rvs: number;                    // reverb: volume, tamanho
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
/** Divisões do tempo (para o eco e o arpejador), em tempos da música. */
export const DIVS: { label: string; beats: number }[] = [
  { label: '1/2', beats: 2 }, { label: '1/4 pontuada', beats: 1.5 }, { label: '1/4', beats: 1 }, { label: '1/4 tercina', beats: 2 / 3 },
  { label: '1/8 pontuada', beats: 0.75 }, { label: '1/8', beats: 0.5 }, { label: '1/8 tercina', beats: 1 / 3 },
  { label: '1/16', beats: 0.25 }, { label: '1/16 tercina', beats: 1 / 6 },
];
const D = (label: string) => DIVS.findIndex((d) => d.label === label);
export const ARP_MODES = ['Desligado', 'Sobe', 'Desce', 'Sobe e desce', 'Aleatório'];
const divBeats = (i: number) => (DIVS[Math.round(i)] || DIVS[5]).beats;

// ---------------------------------------------------------------- conversões
export const cutHz = (v: number) => 20 * Math.pow(1000, v / 100);
export const timeMs = (v: number) => Math.pow(10000, v / 100);           // 1 ms .. 10 s
export const lfoHz = (v: number) => 0.1 * Math.pow(200, v / 100);        // 0,1 .. 20 Hz
export const glideMs = (v: number) => (v <= 0 ? 0 : Math.pow(3000, v / 100)); // 0 .. 3 s

const fmtHz = (hz: number) => (hz >= 1000 ? (hz / 1000).toFixed(hz >= 10000 ? 1 : 2).replace('.', ',') + ' kHz' : Math.round(hz) + ' Hz');
const fmtMs = (ms: number) => (ms >= 1000 ? (ms / 1000).toFixed(ms >= 10000 ? 0 : 1).replace('.', ',') + ' s' : Math.round(ms) + ' ms');
const signed = (v: number, unit: string) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + unit;
const pct = (v: number) => v + '%';

/** Valores que vão para o motor (Hz, ms, tempos da música). `bpm` marca o tempo do eco e do arpejador. */
export function synthToDsp(p: SynthPatch, bpm = 120) {
  return {
    ...p,
    cut: cutHz(p.cut),
    fa: timeMs(p.fa), fd: timeMs(p.fd), fr: timeMs(p.fr),
    aa: timeMs(p.aa), ad: timeMs(p.ad), ar: timeMs(p.ar),
    pd: timeMs(p.pd),
    lfr: lfoHz(p.lfr), glide: glideMs(p.glide),
    arb: divBeats(p.ard), dlb: divBeats(p.dld),
    bpm: bpm > 0 ? bpm : 120,
  };
}

/** Quanto o som continua depois da última nota soltar (soltura + eco + reverb), em s. */
export function synthTail(p: SynthPatch, bpm = 120): number {
  let t = Math.min(6, 2 * timeMs(p.ar) / 1000); // a soltura chega a 95% no tempo do knob; o dobro deixa ~0,3%
  if (p.dly > 0) {
    const d = divBeats(p.dld) * 60 / (bpm > 0 ? bpm : 120);
    const fb = Math.min(0.9, p.dlf / 100);
    t += d * (fb > 0.01 ? Math.min(30, Math.log(0.001) / Math.log(fb)) + 1 : 1);
  }
  if (p.rvb > 0) t += 1 + 3 * p.rvs / 100;
  return Math.min(10, t);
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
  uni: {
    label: 'Vozes de unison', short: 'Unison', min: 1, max: 5, step: 1, fmt: (v) => (v <= 1 ? 'desligado' : v + ' vozes'),
    help: 'Cada oscilador vira várias cópias levemente desafinadas tocando juntas: o som "supersaw", largo e brilhante, dos leads de EDM e dos anos 80.',
  },
  uds: {
    label: 'Espalhamento do unison', short: 'Espalhar', min: 0, max: 50, step: 0.5, fmt: (v) => '±' + String(v).replace('.', ',') + ' c',
    help: 'Quanto as vozes do unison se afastam da nota, em cents. Pouco engorda; muito soa como vários teclados desafinados.',
  },
  pe: {
    label: 'Envelope de afinação', short: 'Afinação', min: -24, max: 24, step: 1, fmt: (v) => (v === 0 ? 'desligado' : signed(v, ' st')), bipolar: true,
    help: 'Cada nota começa esse tanto de semitons acima (ou abaixo) e desliza até a nota certa. É a "pancada" do 808 do trap e o "piu" dos sons de laser.',
  },
  pd: time('Queda da afinação', 'Queda', 'Tempo que a afinação leva para chegar na nota depois do ataque.'),
  lpw: {
    label: 'LFO no pulso (PWM)', short: 'PWM', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'O LFO abre e fecha a largura das ondas de pulso (Quadrada e Pulsos): o som que "gira" e engrossa dos Juno e do SH-101, como em Sweet Dreams. Não muda Triângulo nem Serra.',
  },
  cho: {
    label: 'Chorus', short: 'Chorus', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'Chorus estéreo no estilo do Roland Juno: duas cópias com um atraso curto que oscila, uma em cada lado. Deixa o synth largo e "molhado", como nos anos 80.',
  },
  dly: {
    label: 'Volume do eco', short: 'Eco', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'Repetições no tempo da música (o BPM do projeto). Em I Feel Love o eco de 1/16 faz parte do próprio ritmo do baixo.',
  },
  dlf: {
    label: 'Repetições do eco', short: 'Repete', min: 0, max: 90, step: 1, fmt: (v) => (v === 0 ? 'uma só' : pct(v)),
    help: 'Quanto de cada repetição volta para o eco. Em 0 ele repete uma vez só; mais alto, as repetições vão sumindo devagar.',
  },
  rvb: {
    label: 'Reverb', short: 'Reverb', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'Ambiência do synth (separada do reverb da voz).',
  },
  rvs: {
    label: 'Tamanho do reverb', short: 'Tamanho', min: 0, max: 100, step: 1, fmt: pct,
    help: 'De sala pequena (0) a salão enorme (100).',
  },
  aro: {
    label: 'Oitavas do arpejador', short: 'Oitavas', min: 1, max: 3, step: 1, fmt: (v) => (v === 1 ? '1 oitava' : v + ' oitavas'),
    help: 'Quantas oitavas o arpejador percorre: as notas seguradas e as mesmas notas uma ou duas oitavas acima.',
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
  uni: 1, uds: 15, poly: 0, pe: 0, pd: 40, lpw: 0,
  arp: 0, ard: D('1/16'), aro: 1,
  chm: 0, cho: 50, dly: 0, dld: D('1/8'), dlf: 30, dlp: 0, rvb: 0, rvs: 50,
};

export type Basis = 'fonte' | 'parcial' | 'estimativa';
export interface SynthSound {
  id: string; name: string; desc: string; v: Sound;
  /** Sons de músicas: de onde vem cada valor (como nos presets de voz). */
  famous?: { song: string; gear: string; basis: Basis; sourced: string; sources: { label: string; url: string }[] };
}

const s = (v: Partial<Sound>): Sound => ({ ...BASE, ...v });

export const SYNTH_SOUNDS: SynthSound[] = [
  // ------------------------------------------------------------ sons básicos
  { id: 'lead', name: 'Lead clássico', desc: 'Duas serras levemente desafinadas e uma quadrada uma oitava abaixo, com glide: o solo de Minimoog do funk e do rock progressivo.', v: BASE },
  { id: 'baixo', name: 'Baixo Moog', desc: 'Grave gordo e redondo, com o filtro dando um "toque" no começo de cada nota.', v: s({
    w1: 2, oc1: -1, lv1: 85, w2: 3, oc2: -1, fn2: 5, lv2: 60, w3: 2, oc3: -2, lv3: 50,
    cut: 32, res: 25, env: 50, kbd: 40, drv: 35, fa: 0, fd: 55, fs: 15, fr: 45, aa: 0, ad: 66, as: 75, ar: 40, glide: 0 }) },
  { id: 'sub', name: 'Sub grave', desc: 'Quase uma senoide bem grave com glide, para reforçar o grave por baixo do beat (estilo 808).', v: s({
    w1: 0, oc1: -1, lv1: 100, lv2: 0, lv3: 0, cut: 30, res: 0, env: 10, kbd: 30, drv: 10,
    fa: 0, fd: 60, fs: 50, fr: 60, aa: 10, ad: 75, as: 70, ar: 62, glide: 55 }) },
  { id: 'metais', name: 'Metais', desc: 'Serras com o filtro abrindo devagar no ataque: o naipe de metais sintético dos anos 70 e 80.', v: s({
    lv3: 0, fn2: -8, cut: 38, res: 10, env: 50, fa: 48, fd: 68, fs: 60, fr: 58, aa: 40, ad: 60, as: 85, ar: 58, glide: 0, drv: 15 }) },
  { id: 'flauta', name: 'Assobio', desc: 'Triângulo puro com um pouco de sopro e vibrato: som doce, bom para seguir a voz.', v: s({
    w1: 0, lv1: 90, lv2: 0, lv3: 0, nz: 8, nzc: 1, cut: 70, res: 0, env: 15, kbd: 100, drv: 0,
    fa: 40, fd: 60, fs: 80, fr: 55, aa: 45, ad: 60, as: 95, ar: 55, lfr: 75, lfp: 6, glide: 30 }) },
  { id: 'pad', name: 'Pad lento', desc: 'Três serras abertas que entram e saem devagar, com o filtro respirando no LFO: fundo de acordes.', v: s({
    fn1: -6, lv1: 70, fn2: 6, lv2: 70, w3: 2, oc3: 1, lv3: 40, cut: 52, res: 15, env: 25, drv: 10,
    fa: 80, fd: 80, fs: 60, fr: 80, aa: 75, ad: 70, as: 90, ar: 80, lfr: 35, lff: 20, glide: 0 }) },
  { id: 'acid', name: 'Ácido', desc: 'Uma serra só com muita ressonância e envelope curto: o grave chiado e borbulhante da música eletrônica.', v: s({
    lv2: 0, lv3: 0, lv1: 100, cut: 25, res: 80, env: 75, kbd: 30, drv: 45, fa: 0, fd: 55, fs: 0, fr: 45, aa: 0, ad: 60, as: 100, ar: 35, glide: 35 }) },

  // ------------------------------------------------------------ sons de músicas famosas
  { id: 'jump', name: 'Jump', desc: 'Van Halen (1984): os acordes de metais brilhantes do Oberheim. Polifônico, com serras desafinadas, chorus e reverb.', v: s({
    poly: 1, w1: 2, fn1: -4, lv1: 75, w2: 2, fn2: 5, lv2: 75, lv3: 0, uni: 2, uds: 5,
    cut: 66, res: 25, env: 30, kbd: 50, drv: 10, fa: 42, fd: 70, fs: 45, fr: 48,
    aa: 0, ad: 100, as: 0, ar: 48, glide: 0, chm: 1, cho: 35, rvb: 30, rvs: 50 }),
    famous: { song: 'Jump, Van Halen (1984)', gear: 'Oberheim OB-X / OB-Xa (as fontes divergem)', basis: 'parcial',
      sourced: 'Receita da Syntorial: volume com ataque 0, queda de 10 s, sustentação 0 e soltura de 80 ms (usei esses); filtro passa-baixa com ressonância de 25% (usei 25%); reverb médio a 30% (usei 30%); serras desafinadas. MusicRadar: o envelope do filtro abre um pouco mais devagar que o do volume, e cada uma das 8 vozes do Oberheim soava um pouco diferente (por isso o unison e a desafinação entre osciladores). Reverb.com: um chorus/eco de BBD deixa o som perto da gravação. O corte e a quantidade de envelope são estimativa minha, porque a escala dos knobs muda de synth para synth.',
      sources: [
        { label: 'Syntorial: Van Halen, Jump (brass)', url: 'https://www.syntorial.com/preset-recipe/van-halen-jump-brass/' },
        { label: 'MusicRadar: como fazer o som de Jump', url: 'https://www.musicradar.com/tuition/tech/how-to-make-a-van-halen-jump-style-synth-sound-213604' },
        { label: 'Reverb.com: os synths de Jump', url: 'https://reverb.com/news/the-synth-sounds-of-van-halens-jump' },
      ] } },
  { id: 'countdown', name: 'The Final Countdown', desc: 'Europe (1986): a fanfarra de metais que incha no ataque. Duas serras desafinadas, polifônico.', v: s({
    poly: 1, w1: 2, lv1: 80, w2: 2, fn2: -7, lv2: 70, lv3: 0, uni: 2, uds: 6,
    cut: 48, res: 10, env: 60, kbd: 50, drv: 15, fa: 48, fd: 58, fs: 66, fr: 52,
    aa: 30, ad: 60, as: 90, ar: 52, glide: 0, chm: 1, cho: 30, rvb: 30, rvs: 70 }),
    famous: { song: 'The Final Countdown, Europe (1986)', gear: 'Roland JX-8P + Yamaha TX816 (o riff foi composto num Korg Polysix)', basis: 'parcial',
      sourced: 'MusicRadar cita entrevista do tecladista Mic Michaeli: o som era o Roland JX-8P somado a um Yamaha TX816. A receita da MusicRadar usa corte baixo (37%), envelope alto (75%) e envelope do filtro com ataque 26%, queda 18% e sustentação 66% (usei sustentação 66%). Outras recriações descrevem duas serras levemente desafinadas, ressonância baixa e um ataque do filtro de uns 50 a 100 ms para o metal "inchar" (usei 80 ms). O TX816 é FM, que este synth não faz: a camada FM fica de fora.',
      sources: [
        { label: 'MusicRadar: os 40 maiores sons de synth, nº 19', url: 'https://www.musicradar.com/how-to/the-40-greatest-synth-sounds-of-all-time-no-19-europe-the-final-countdown' },
        { label: 'The Synth Source: os synths de The Final Countdown', url: 'https://thesynthsource.com/what-synths-were-used-in-the-final-countdown/' },
        { label: 'Syntorial: Europe, Final Countdown (lead)', url: 'https://www.syntorial.com/preset-recipe/final-countdown-europe-lead/' },
      ] } },
  { id: 'axelf', name: 'Axel F', desc: 'Harold Faltermeyer (1984): o lead de pulso do tema de Um Tira da Pesada, com eco de 1/8.', v: s({
    w1: 4, lv1: 85, lv2: 0, lv3: 0, uni: 2, uds: 2,
    cut: 75, res: 15, env: 20, kbd: 60, drv: 15, fa: 0, fd: 60, fs: 70, fr: 46,
    aa: 25, ad: 60, as: 100, ar: 46, lfr: 74, lfp: 4, glide: 0, dly: 30, dld: D('1/8'), dlf: 30 }),
    famous: { song: 'Axel F, Harold Faltermeyer (1984)', gear: 'Roland Jupiter-8', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono, uma onda de pulso largo (80%), unison de 2 vozes com 4 cents de diferença (usei ±2), volume com ataque de 10 ms, sustentação 100% e soltura de 70 ms (usei esses); eco de 1/8 com 30% de volume e 30% de repetição (usei esses). MusicRadar: filtro em uns três quartos, pouca ressonância e um pouco de vibrato no LFO. O corte e o vibrato são estimativa minha.',
      sources: [
        { label: 'Syntorial: Harold Faltermeyer, Axel F', url: 'https://www.syntorial.com/preset-recipe/harold-faltermeyer-axel-f-lead/' },
        { label: 'MusicRadar: o som de Axel F', url: 'https://www.musicradar.com/tuition/tech/get-the-sound-of-harold-faltermeyers-axel-f-541573' },
        { label: 'Wikipedia: Axel F', url: 'https://en.wikipedia.org/wiki/Axel_F' },
      ] } },
  { id: 'gfunk', name: 'G-funk (Nuthin\' but a G Thang)', desc: 'Dr. Dre (1992): o lead fininho e chorado do G-funk, com glide curto e o filtro abrindo devagar.', v: s({
    w1: 2, fn1: -1, lv1: 60, w2: 2, fn2: 1, lv2: 60, lv3: 0,
    cut: 66, res: 10, env: 10, kbd: 50, drv: 10, fa: 83, fd: 70, fs: 100, fr: 50,
    aa: 0, ad: 60, as: 100, ar: 32.5, glide: 29 }),
    famous: { song: 'Nuthin\' but a "G" Thang, Dr. Dre (1992)', gear: 'Minimoog', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono com legato e glide de 10 ms; duas serras, uma +1 e outra −1 cent, cada uma a 50%; passa-baixa; envelope do filtro com ataque de 2150 ms e quantidade de 10%; volume com ataque 0, sustentação 100% e soltura de 20 ms (usei todos esses). O corte é estimativa minha. Toque nas notas agudas: o "chorinho" vem do glide entre notas seguradas.',
      sources: [
        { label: 'Syntorial: Dr. Dre, Nuthin\' But a G Thang', url: 'https://www.syntorial.com/preset-recipe/dr-dre-nuthin-but-a-g-thang-lead/' },
        { label: 'Wikipedia: Funky Worm (a origem do som)', url: 'https://en.wikipedia.org/wiki/Funky_Worm' },
      ] } },
  { id: 'ifeellove', name: 'I Feel Love', desc: 'Donna Summer (1977): o baixo pulsante de Giorgio Moroder, curto e com eco de 1/16 do lado direito.', v: s({
    w1: 2, oc1: -1, lv1: 90, lv2: 0, lv3: 0,
    cut: 45, res: 32, env: 50, kbd: 40, drv: 20, fa: 0, fd: 60, fs: 0, fr: 57,
    aa: 0, ad: 70, as: 0, ar: 58.5, glide: 0, chm: 1, cho: 50, dly: 50, dld: D('1/16'), dlf: 0, dlp: 1 }),
    famous: { song: 'I Feel Love, Donna Summer (1977)', gear: 'Moog modular', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono, passa-baixa a 40%, envelope do filtro com 50% e queda de 250 ms, volume com queda de 650 ms, sustentação 0 e soltura de 220 ms, chorus a 50% (usei esses). MusicRadar: serra de 16\', ataque 0 e a queda do filtro um pouco maior que a do volume; ressonância perto de 32 e eco de 1/16 com pouca repetição. O próprio Moroder contou que deixou o baixo original na esquerda e o eco na direita: o eco pingue-pongue faz a repetição sair na direita. A MusicRadar também fala em eco de tercina, então vale testar 1/16 tercina.',
      sources: [
        { label: 'Syntorial: Donna Summer, I Feel Love (bass)', url: 'https://www.syntorial.com/preset-recipe/donna-summer-i-feel-love-bass/' },
        { label: 'MusicRadar: baixo no estilo Giorgio Moroder', url: 'https://www.musicradar.com/tuition/tech/how-to-make-a-giorgio-moroder-style-bassline-209902' },
        { label: 'MusicRadar: os 40 maiores sons de synth, nº 3', url: 'https://www.musicradar.com/news/donna-summer-i-fee-love-best-synth-sound' },
        { label: 'Sound On Sound: Classic Tracks, I Feel Love', url: 'https://www.soundonsound.com/techniques/classic-tracks-donna-summer-feel-love' },
      ] } },
  { id: 'sweetdreams', name: 'Sweet Dreams', desc: 'Eurythmics (1983): o baixo de pulso que "gira" com PWM e chorus lento.', v: s({
    w1: 3, oc1: -1, lv1: 90, lv2: 0, lv3: 0,
    cut: 72, res: 10, env: 20, kbd: 40, drv: 10, fa: 0, fd: 60, fs: 50, fr: 50,
    aa: 0, ad: 60, as: 90, ar: 45, glide: 0, lfw: 0, lfr: 70, lpw: 20,
    chm: 1, cho: 40, dly: 10, dld: D('1/16'), dlf: 0 }),
    famous: { song: 'Sweet Dreams (Are Made of This), Eurythmics (1983)', gear: 'Roland SH-101 + Oberheim OB-X', basis: 'parcial',
      sourced: 'Receita da Syntorial (baixo): onda de pulso a 50%, passa-baixa a 80%, LFO triângulo de 1/8 na largura do pulso com 20%, chorus a 40% lento e eco de 1/16 com 10% e sem repetição (usei esses; o LFO daqui é em Hz, então ajustei para ~4 Hz, que é 1/8 a 125 BPM). MusicRadar e Gearnews: o riff junta um SH-101 com um OB-X, um de cada lado. O corte e o envelope são estimativa minha.',
      sources: [
        { label: 'Syntorial: Eurythmics, Sweet Dreams (bass)', url: 'https://www.syntorial.com/preset-recipe/eurythmics-sweet-dreams-are-made-of-this-bass/' },
        { label: 'MusicRadar: os 40 maiores sons de synth, nº 7', url: 'https://www.musicradar.com/news/the-40-greatest-synth-sounds-of-all-time-no-7-eurythmics-sweet-dreams-are-made-of-this' },
        { label: 'Gearnews: como soar como Eurythmics', url: 'https://www.gearnews.com/how-to-sound-like-eurythmics/' },
      ] } },
  { id: 'takeonme', name: 'Take On Me', desc: 'a-ha (1985): o riff saltitante, curto e brilhante, com chorus de Juno.', v: s({
    w1: 3, lv1: 70, w2: 2, oc2: -1, lv2: 45, lv3: 0, uni: 2, uds: 5,
    cut: 45, res: 25, env: 70, kbd: 50, drv: 10, fa: 0, fd: 55, fs: 45, fr: 50,
    aa: 0, ad: 65, as: 60, ar: 59.5, glide: 0, chm: 1, cho: 45, rvb: 10, rvs: 40 }),
    famous: { song: 'Take On Me, a-ha (1985)', gear: 'Roland Juno-60 (dobrado por outro synth, talvez um DX7)', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono, onda de pulso a 50% (quadrada), volume com ataque 0, sustentação 100% e soltura de 240 ms, reverb a 10% (usei a quadrada, a soltura e o reverb). Receita da Synthsounds: quadrada + serra uma oitava abaixo, unison de 2, corte baixo com envelope perto do máximo, envelope do filtro com sustentação de 45% e chorus (usei esses). A sustentação do volume (60%) é um meio-termo meu entre as duas receitas.',
      sources: [
        { label: 'Syntorial: a-ha, Take On Me', url: 'https://www.syntorial.com/preset-recipe/a-ha-take-on-me-lead/' },
        { label: 'Synthsounds: o lead de Take On Me', url: 'https://www.synthsounds.co/patch/a-ha/take-on-me/synth-lead' },
        { label: 'MusicRadar: os 40 maiores sons de synth, nº 8', url: 'https://www.musicradar.com/how-to/the-40-greatest-synth-sounds-of-all-time-no-8-a-ha-take-on-me' },
      ] } },
  { id: 'blinding', name: 'Blinding Lights', desc: 'The Weeknd (2019): lead oitentista largo, serra + pulso com unison e chorus.', v: s({
    w1: 2, lv1: 70, w2: 4, fn2: 4, lv2: 55, lv3: 0, uni: 4, uds: 12,
    cut: 70, res: 15, env: 25, kbd: 50, drv: 10, fa: 0, fd: 62, fs: 70, fr: 55,
    aa: 20, ad: 60, as: 95, ar: 55, glide: 0, chm: 2, cho: 50, dly: 15, dld: D('1/4'), dlf: 25, rvb: 25, rvs: 60 }),
    famous: { song: 'Blinding Lights, The Weeknd (2019)', gear: 'Nunca confirmado (a aposta mais comum é um Roland Juno-60)', basis: 'estimativa',
      sourced: 'O synth do lead nunca foi confirmado. Reverb Machine: a onda é uma mistura de pulso e serra, e a largura vem do unison e do chorus. Soundfly: unison de 4 vozes e chorus. Recriações em Serum usam serras com 4 vozes levemente desafinadas. Usei serra + pulso, unison de 4 e chorus II. O eco e o reverb são estimativa minha. A música é rápida (~171 BPM): acerte o BPM do projeto para o eco cair no tempo.',
      sources: [
        { label: 'Reverb Machine: como The Weeknd fez Blinding Lights', url: 'https://reverbmachine.com/blog/how-the-weeknd-created-blinding-lights/' },
        { label: 'Soundfly: o lead de Blinding Lights no Analog', url: 'https://flypaper.soundfly.com/produce/how-to-build-the-weeknds-blinding-lights-synth-lead-in-abletons-analog/' },
        { label: 'Notetracks: análise de Blinding Lights', url: 'https://notetracks.com/blog/behind-the-track-the-weeknds-blinding-lights-production-and-arrangement-breakdown' },
      ] } },
  { id: 'levels', name: 'Levels (supersaw)', desc: 'Avicii (2011): o lead gordo de EDM, com várias vozes desafinadas por oscilador, polifônico e com eco.', v: s({
    poly: 1, w1: 4, lv1: 60, w2: 4, oc2: 1, lv2: 38, lv3: 0, uni: 4, uds: 6.5,
    cut: 78, res: 10, env: 15, kbd: 50, drv: 10, fa: 0, fd: 60, fs: 80, fr: 52,
    aa: 0, ad: 60, as: 100, ar: 52, glide: 0, dly: 25, dld: D('1/8'), dlf: 30, rvb: 30, rvs: 70 }),
    famous: { song: 'Levels, Avicii (2011)', gear: 'Não confirmado (provavelmente um synth de software, como o Sylenth1)', basis: 'parcial',
      sourced: 'Receita da Syntorial: ondas de pulso, todos os osciladores com unison de 4 vozes e 13 cents de diferença (usei 4 vozes, ±6,5 cents), passa-baixa e eco. Guias de supersaw (Attack Magazine) usam 7 a 8 vozes: aqui o máximo é 5, então o som fica um pouco mais fino. A segunda camada uma oitava acima, o eco e o reverb são estimativa minha.',
      sources: [
        { label: 'Syntorial: Avicii, Levels', url: 'https://www.syntorial.com/preset-recipe/avicii-levels-lead/' },
        { label: 'Attack Magazine: supersaw no Sylenth', url: 'https://www.attackmagazine.com/technique/synth-secrets/sylenth-supersaw/' },
      ] } },
  { id: 'dafunk', name: 'Da Funk', desc: 'Daft Punk (1995): a serra ácida e rasgada do TB-303 passando por um pedal de distorção.', v: s({
    w1: 2, lv1: 100, lv2: 0, lv3: 0,
    cut: 45, res: 70, env: 55, kbd: 30, drv: 90, fa: 0, fd: 55, fs: 10, fr: 45,
    aa: 0, ad: 60, as: 90, ar: 40, glide: 30 }),
    famous: { song: 'Da Funk, Daft Punk (1995)', gear: 'Roland TB-303 + pedal de distorção', basis: 'estimativa',
      sourced: 'Reverb Machine (citando entrevista de 1997) e Wikipedia: a linha é de um TB-303 passando por um pedal de distorção. Uma análise de estudante cita serra, corte e ressonância altos e acento leve. Não há valores publicados: corte, ressonância, saturação e glide são estimativa minha. O TB-303 só tem um oscilador, por isso os outros dois ficam desligados.',
      sources: [
        { label: 'Reverb Machine: os synths de Homework', url: 'https://reverbmachine.com/blog/daft-punk-homework-synth-sounds/' },
        { label: 'Wikipedia: Da Funk', url: 'https://en.wikipedia.org/wiki/Da_Funk' },
        { label: 'Attack Magazine: os baixos do Daft Punk', url: 'https://www.attackmagazine.com/technique/passing-notes/daft-punk-basslines-the-ultimate-guide/' },
      ] } },
  { id: 'luckyman', name: 'Lucky Man', desc: 'Emerson, Lake & Palmer (1970): o solo de Moog que desliza entre as notas, com unison largo.', v: s({
    w1: 3, lv1: 70, w2: 0, lv2: 60, lv3: 0, uni: 2, uds: 8.5,
    cut: 80, res: 5, env: 0, kbd: 50, drv: 15, fa: 0, fd: 60, fs: 100, fr: 50,
    aa: 0, ad: 60, as: 100, ar: 32.5, glide: 53, rvb: 20, rvs: 40 }),
    famous: { song: 'Lucky Man, Emerson, Lake & Palmer (1970)', gear: 'Moog modular', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono com legato e glide de 70 ms; oscilador 1 de pulso e oscilador 2 senoide; unison de 2 vozes com 17 cents de diferença (usei ±8,5); passa-baixa a 85%; volume com ataque 0, sustentação 100% e soltura de 20 ms; reverb a 20% (usei todos esses; no lugar da senoide uso o triângulo, a forma mais próxima daqui). Fóruns lembram que o glide é o centro do som e que o original era o Moog modular, não o Minimoog.',
      sources: [
        { label: 'Syntorial: ELP, Lucky Man', url: 'https://www.syntorial.com/preset-recipe/emerson-lake-and-palmer-lucky-man-lead/' },
        { label: 'Digital Trends: o Moog de Lucky Man', url: 'https://www.digitaltrends.com/music/the-late-greg-lake-and-the-synth-of-lucky-man/' },
      ] } },
  { id: 'popcorn', name: 'Popcorn', desc: 'Hot Butter (1972): a quadrada aguda e curtinha, quase um "ploc" a cada nota.', v: s({
    w1: 3, oc1: 1, lv1: 85, lv2: 0, lv3: 0,
    cut: 50, res: 45, env: 55, kbd: 50, drv: 10, fa: 0, fd: 50, fs: 0, fr: 40,
    aa: 0, ad: 55, as: 0, ar: 42, glide: 0 }),
    famous: { song: 'Popcorn, Hot Butter (1972)', gear: 'Moog', basis: 'parcial',
      sourced: 'Syntorial: onda quadrada tocada nas oitavas agudas, com envelope de volume curto que dá o som de "pluck". ToneDB: ataque rápido, queda curta e sustentação baixa no filtro e no volume; passa-baixa com ressonância média para alta. MusicRadar: ataque, sustentação e soltura em zero, e a queda só o suficiente para ouvir a nota. Os tempos exatos são estimativa minha.',
      sources: [
        { label: 'Syntorial: Hot Butter, Popcorn', url: 'https://www.syntorial.com/preset-recipe/hot-butter-popcorn-lead/' },
        { label: 'ToneDB: o synth de Popcorn', url: 'https://www.tonedb.co/tones/hot-butter/popcorn/synth' },
        { label: 'MusicRadar: como recriar sons clássicos', url: 'https://www.musicradar.com/how-to/how-to-recreate-classic-synth-sounds-on-hardware-or-softsynths' },
      ] } },
  { id: 'cars', name: 'Cars', desc: 'Gary Numan (1979): o riff grave e aberto do Minimoog, com ondas de pulso.', v: s({
    w1: 4, oc1: -1, lv1: 60, w2: 3, oc2: -1, fn2: 6, lv2: 55, lv3: 0,
    cut: 92, res: 0, env: 10, kbd: 50, drv: 20, fa: 0, fd: 60, fs: 80, fr: 50,
    aa: 10, ad: 60, as: 100, ar: 50, glide: 0, chm: 1, cho: 25, rvb: 20, rvs: 50 }),
    famous: { song: 'Cars, Gary Numan (1979)', gear: 'Minimoog (e um Polymoog nas camadas de cima)', basis: 'parcial',
      sourced: 'MusicRadar: os osciladores 1 e 2 em 16\', filtro quase todo aberto e sem ressonância (usei esses); o Minimoog não tem PWM, então o som usa as formas de pulso fixas; o riff foi gravado duas vezes, uma em cada lado (aqui um chorus leve faz esse papel, estimativa minha). Numan contou que não sabia regular o Minimoog e tocou no som que estava nele. O reverb é estimativa minha.',
      sources: [
        { label: 'MusicRadar: como recriar o som de Cars', url: 'https://www.musicradar.com/artists/gary-numan-cars-sound-of-repub' },
        { label: 'MusicRadar: Gary Numan e o Minimoog', url: 'https://www.musicradar.com/news/gary-numan-pleasure-principle' },
        { label: 'Wikipedia: Cars', url: 'https://en.wikipedia.org/wiki/Cars_(song)' },
      ] } },
  { id: 'stranger', name: 'Stranger Things (arpejo)', desc: 'Tema da série (2016): o arpejo de semicolcheias que sobe e desce. Segure as notas do acorde (Dó, Mi, Sol, Si) e ele toca sozinho.', v: s({
    w1: 2, lv1: 80, w2: 2, fn2: 8, lv2: 60, lv3: 0,
    cut: 50, res: 25, env: 10, kbd: 50, drv: 15, fa: 0, fd: 42.5, fs: 0, fr: 45,
    aa: 0, ad: 55, as: 0, ar: 50, glide: 0, arp: 3, ard: D('1/16'), aro: 1,
    chm: 1, cho: 25, dly: 30, dld: D('1/8'), dlf: 35, rvb: 35, rvs: 75 }),
    famous: { song: 'Tema de Stranger Things, Kyle Dixon e Michael Stein (2016)', gear: 'Oberheim Two-Voice (arpejo), Roland SH-2 (baixo)', basis: 'parcial',
      sourced: 'Splice: 84 BPM, Mi menor, arpejo de Dó com sétima maior (Dó, Mi, Sol, Si) subindo e descendo em semicolcheias (usei o arpejador Sobe e desce em 1/16; acerte o BPM do projeto para 84). Roland: o arpejo foi tocado num Oberheim. Syntorial: som curto e "plucado", envelope do filtro com ataque 0, queda de 50 ms, sustentação 0 e quantidade de 10% (usei esses). Guias: muito eco e reverb escuro, e um pouco de chorus. Duas serras (o Two-Voice tem dois osciladores), o corte e as quantidades de eco e reverb são estimativa minha.',
      sources: [
        { label: 'Splice: recriando o tema de Stranger Things', url: 'https://splice.com/blog/recreating-stranger-things-theme/' },
        { label: 'Roland: o som por trás de Stranger Things', url: 'https://articles.roland.com/stranger-things-kyle-dixon-and-michael-stein/' },
        { label: 'Syntorial: Survive, Stranger Things (arp)', url: 'https://www.syntorial.com/preset-recipe/survive-stranger-things-theme-arp/' },
      ] } },
  { id: 'trap808', name: '808 do trap', desc: 'O grave do trap: quase uma senoide com uma "pancada" de afinação no ataque, cauda longa, glide entre notas ligadas e um pouco de distorção.', v: s({
    w1: 0, oc1: -1, lv1: 100, lv2: 0, lv3: 0,
    cut: 43, res: 0, env: 20, kbd: 100, drv: 20, fa: 0, fd: 40, fs: 0, fr: 50,
    aa: 0, ad: 85, as: 0, ar: 60, glide: 50, pe: 12, pd: 40 }),
    famous: { song: 'O 808 de quase todo trap (Travis Scott, Future, Metro Boomin…)', gear: 'Roland TR-808 (bumbo afinado, hoje tocado como synth)', basis: 'parcial',
      sourced: 'Guias de produção concordam na receita: uma senoide em mono, ataque quase zero, queda longa, um envelope de afinação que começa até uma oitava acima e cai em dezenas de ms (usei +12 semitons em ~40 ms), glide de 20 a 200 ms nas notas ligadas (usei ~55 ms) e distorção leve de 15 a 25% (usei 20%). Aqui não há senoide pura: uso o triângulo com o filtro acompanhando a nota, o que tira quase todos os harmônicos.',
      sources: [
        { label: 'MusicProductionWiki: 808 do trap do zero', url: 'https://musicproductionwiki.com/articles/how-to-make-trap-808s-from-scratch' },
        { label: 'Virzy Guns: anatomia de um 808', url: 'https://www.virzyguns.com/blog/trap-beats-anatomy-of-the-perfect-808' },
        { label: 'MusicProductionWiki: recriando o 808', url: 'https://musicproductionwiki.com/articles/how-to-recreate-the-808-bass' },
      ] } },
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
