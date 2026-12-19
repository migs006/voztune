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
    help: 'O LFO abre e fecha a largura das ondas de pulso (Quadrada e Pulsos): o som que "gira" e engrossa dos Juno e do SH-101. Não muda Triângulo nem Serra.',
  },
  cho: {
    label: 'Chorus', short: 'Chorus', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'Chorus estéreo no estilo do Roland Juno: duas cópias com um atraso curto que oscila, uma em cada lado. Deixa o synth largo e "molhado", como nos anos 80.',
  },
  dly: {
    label: 'Volume do eco', short: 'Eco', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'Repetições no tempo da música (o BPM do projeto). Um eco baixinho de 1/4 ou 1/8 pontuada deixa leads e sinos de trap mais espaçosos.',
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

  // ------------------------------------------------------------ sons de músicas de trap
  { id: '20min', name: '20 Min', desc: 'Lil Uzi Vert (2017): o loop brilhante e saltitante do synth. Quadrada com uma serra uma oitava acima, notas curtas com um pouco de sustentação, chorus e eco pontuado.', v: s({
    w1: 3, oc1: 0, lv1: 75, w2: 2, oc2: 1, fn2: 6, lv2: 35, lv3: 0,
    cut: 55, res: 20, env: 45, kbd: 60, drv: 10, fa: 0, fd: 55, fs: 30, fr: 50,
    aa: 0, ad: 65, as: 45, ar: 55, glide: 0,
    chm: 1, cho: 40, dly: 15, dld: D('1/8 pontuada'), dlf: 25, rvb: 25, rvs: 60 }),
    famous: { song: '20 Min, Lil Uzi Vert (2017, prod. Honorable C.N.O.T.E.)', gear: 'Não divulgado', basis: 'estimativa',
      sourced: 'Ninguém publicou o patch desse synth, então os valores do som são estimativa minha, de ouvido. O que tem fonte: o produtor contou à Complex que a música é praticamente um loop que ele mandou para o Uzi, e o Uzi quis deixar do jeito que estava; a faixa saiu na versão deluxe de Luv Is Rage 2 (Wikipedia). Para tocar junto: uns 123 BPM, em Sol sustenido menor (listagem da Karaoke Version).',
      sources: [
        { label: 'Complex: entrevista com Honorable C Note', url: 'https://www.complex.com/music/a/eric-diep/honorable-c-note-interview-on-producing-for-lil-uzi-vert-gucci-mane-trippie-redd' },
        { label: 'Wikipedia: 20 Min', url: 'https://en.wikipedia.org/wiki/20_Min' },
        { label: 'Karaoke Version: 20 Min (tempo e tom)', url: 'https://www.karaoke-version.com/custombackingtrack/lil-uzi-vert/20-min.html' },
      ] } },
  { id: 'xotour', name: 'XO Tour Llif3', desc: 'Lil Uzi Vert (2017): a melodia triste e espacial de TM88. Triângulo com um pulso uma oitava acima, ataque macio e muito reverb.', v: s({
    poly: 1, w1: 0, lv1: 90, w2: 4, oc2: 1, fn2: 5, lv2: 25, lv3: 0,
    cut: 58, res: 10, env: 30, kbd: 70, drv: 5, fa: 0, fd: 62, fs: 40, fr: 60,
    aa: 10, ad: 72, as: 50, ar: 68, glide: 0,
    chm: 1, cho: 30, dly: 15, dld: D('1/4'), dlf: 30, rvb: 40, rvs: 80 }),
    famous: { song: 'XO Tour Llif3, Lil Uzi Vert (2017, prod. TM88)', gear: 'FL Studio (o plugin do synth não foi confirmado)', basis: 'estimativa',
      sourced: 'Os valores do som são estimativa minha, de ouvido: não achei fonte confiável para o synth da melodia. O que tem fonte (Wikipedia, HotNewHipHop): TM88 fez o beat no FL Studio, a partir de um beat de uns três anos antes que ele acelerou e picotou, com o Gross Beat mexendo no volume e no tempo; a música está em Si menor, a 155 BPM, com os acordes Sol com sétima maior, Mi menor, Si menor e Lá. O Gross Beat não existe aqui: o "picote" fica por sua conta no teclado.',
      sources: [
        { label: 'Wikipedia: XO Tour Llif3', url: 'https://en.wikipedia.org/wiki/XO_Tour_Llif3' },
        { label: 'HotNewHipHop: TM88 explica como fez XO Tour Llif3', url: 'https://hotnewhiphop.com/64463-tm88-breaks-down-the-making-of-lil-uzi-verts-xo-tour-life-news' },
      ] } },
  { id: 'runitup', name: 'Run It Up (808 sujo)', desc: 'Lil Uzi Vert (2016): o 808 mais brilhante e distorcido que o normal, serra + senoide com queda longa e saturação.', v: s({
    w1: 2, oc1: -1, lv1: 50, w2: 0, oc2: -1, fn2: 0, lv2: 50, lv3: 0,
    cut: 36, res: 40, env: 20, kbd: 50, drv: 59, fa: 0, fd: 49, fs: 0, fr: 0,
    aa: 0, ad: 89.5, as: 0, ar: 74.5, glide: 0 }),
    famous: { song: 'Run It Up, Lil Uzi Vert (2016)', gear: 'Não divulgado (a receita é para qualquer synth subtrativo)', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono; volume com ataque 0, queda de 3,75 s, sustentação 0 e soltura de 950 ms (usei esses); serra e senoide a 50% cada (usei 50/50, com o triângulo no lugar da senoide); filtro passa-baixa com ressonância de 50% e envelope de 20% com queda de 90 ms e sustentação 0 (usei esses); distorção de 59% (usei 59%). A Syntorial também observa que o bumbo da música quase não tem grave: o 808 carrega o grave sozinho. O corte e a ressonância foram traduzidos de ouvido, porque a escala dos knobs muda de synth para synth.',
      sources: [
        { label: 'Syntorial: Lil Uzi Vert, Run It Up (bass)', url: 'https://www.syntorial.com/preset-recipe/lil-uzi-vert-run-it-up-bass/' },
      ] } },
  { id: 'sicko', name: 'Sicko Mode (baixo rasgado)', desc: 'Travis Scott (2018): o baixo "rosnado" que entra perto de 1:01. Serra com uma quadrada uma oitava abaixo, ressonância e saturação no máximo.', v: s({
    w1: 2, oc1: -1, lv1: 100, w2: 3, oc2: -2, fn2: 0, lv2: 55, lv3: 0,
    cut: 33, res: 45, env: 35, kbd: 50, drv: 100, fa: 0, fd: 80, fs: 0, fr: 45,
    aa: 0, ad: 60, as: 100, ar: 32.5, glide: 0 }),
    famous: { song: 'SICKO MODE, Travis Scott (2018)', gear: 'Não divulgado (a receita é para qualquer synth subtrativo)', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono; volume com ataque 0, sustentação 100% e soltura de 20 ms (usei esses); uma serra a 100% e um sub-oscilador de pulso uma oitava abaixo a 55% (usei a Quadrada, uma oitava abaixo, a 55%); envelope do filtro de 35% com ataque 0, queda de 1,55 s e sustentação 0 (usei esses); distorção no máximo (usei 100%). A receita usa um filtro passa-banda com ressonância de 45%; este synth só tem o passa-baixa do Moog, então usei ressonância de 45% com o corte baixo, que chega perto. O corte foi traduzido de ouvido.',
      sources: [
        { label: 'Syntorial: Travis Scott, Sicko Mode (bass)', url: 'https://www.syntorial.com/preset-recipe/travis-scott-sicko-mode-bass/' },
      ] } },
  { id: 'stargazing', name: 'STARGAZING (sino)', desc: 'Travis Scott (2018): o sino sujo do começo da música. Polifônico, com queda e soltura longas, ruído e reverb grande.', v: s({
    poly: 1, w1: 0, oc1: 0, lv1: 100, w2: 3, oc2: 1, st2: 7, fn2: 0, lv2: 18, lv3: 0, uni: 2, uds: 6, nz: 25, nzc: 0,
    cut: 60, res: 60, env: 10, kbd: 80, drv: 10, fa: 0, fd: 70, fs: 0, fr: 80,
    aa: 40, ad: 86.5, as: 0, ar: 85.5, glide: 0, rvb: 30, rvs: 85 }),
    famous: { song: 'STARGAZING, Travis Scott (2018)', gear: 'Não divulgado (a Syntorial acha que pode ser um sample)', basis: 'parcial',
      sourced: 'Receita da Syntorial: polifônico; volume com ataque de 40 ms, queda de 2,9 s, sustentação 0 e soltura de 2,6 s (usei esses); 2 vozes de unison espalhadas em 12 cents (usei 2 vozes, ±6 cents); ruído a 35%; filtro com ressonância de 70% e 80% de teclado (usei 80%); reverb grande a 30% (usei 30%, tamanho 85%). A receita faz o sino com FM (uma senoide modulada por um pulso 19 semitons acima), que este synth não tem: no lugar coloquei um triângulo e uma quadrada baixinha uma oitava e uma quinta acima (os mesmos 19 semitons), o que dá um brilho de sino parecido mas não igual. O tremolo da receita (LFO no volume) também não existe aqui. Filtro passa-banda virou passa-baixa; corte, ressonância e ruído foram ajustados de ouvido.',
      sources: [
        { label: 'Syntorial: Travis Scott, Stargazing (keys)', url: 'https://www.syntorial.com/preset-recipe/travis-scott-stargazing-keys/' },
      ] } },
  { id: 'astrothunder', name: 'ASTROTHUNDER (sino)', desc: 'Travis Scott (2018): o "blip" vítreo e espacial da introdução. Pulso estreito com o filtro quase assobiando, glide curto, chorus e reverb.', v: s({
    w1: 5, oc1: 0, lv1: 100, lv2: 0, lv3: 0,
    cut: 50, res: 88, env: 0, kbd: 40, drv: 5, fa: 0, fd: 60, fs: 0, fr: 50,
    aa: 0, ad: 84.5, as: 0, ar: 69.5, glide: 46, chm: 1, cho: 35, rvb: 20, rvs: 25 }),
    famous: { song: 'ASTROTHUNDER, Travis Scott (2018)', gear: 'Não divulgado', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono com legato e portamento de 40 ms (usei glide de 40 ms); volume com ataque 0, queda de 2,45 s, sustentação 0 e soltura de 600 ms (usei esses); um pulso de largura 90% (equivale ao pulso estreito, que usei); filtro passa-baixa a 50% com ressonância de 95% e 40% de teclado (usei 40% de teclado e 88% de ressonância, porque perto de 100% o filtro daqui começa a assobiar sozinho); chorus lento a 35% e reverb pequeno a 20% (usei esses).',
      sources: [
        { label: 'Syntorial: Travis Scott, Astrothunder (bells)', url: 'https://www.syntorial.com/preset-recipe/travis-scott-astrothunder-bells/' },
      ] } },
  { id: 'highest', name: 'HIGHEST IN THE ROOM', desc: 'Travis Scott (2019): o lead de teremim que abre a música, quase uma senoide com vibrato rápido e glide.', v: s({
    w1: 0, oc1: 0, lv1: 80, w2: 0, oc2: 1, fn2: 0, lv2: 20, lv3: 0,
    cut: 52, res: 0, env: 0, kbd: 100, drv: 3, fa: 0, fd: 60, fs: 100, fr: 50,
    aa: 37, ad: 60, as: 100, ar: 32.5, lfw: 0, lfr: 87, lfp: 21, glide: 46,
    dly: 5, dld: D('1/4'), dlf: 50, rvb: 10, rvs: 20 }),
    famous: { song: 'HIGHEST IN THE ROOM, Travis Scott (2019)', gear: 'Não divulgado', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono com legato e portamento de 40 ms (usei glide de 40 ms); volume com ataque de 30 ms, sustentação 100% e soltura de 20 ms (usei esses); duas senoides, uma a 80% e outra uma oitava acima a 20% (usei triângulos com o filtro acompanhando o teclado, o que tira quase todos os harmônicos); LFO triangular na afinação de 42 cents (usei ±42 cents); distorção de 3%, eco de 1/4 a 5% com 50% de repetição e reverb pequeno a 10% (usei esses). A receita sincroniza o LFO em 1/32 da música; aqui o LFO é em Hz, então usei uns 10 Hz (estimativa minha).',
      sources: [
        { label: 'Syntorial: Travis Scott, Highest In The Room (lead)', url: 'https://www.syntorial.com/preset-recipe/travis-scott-highest-in-the-room-lead/' },
        { label: 'Wikipedia: Highest in the Room', url: 'https://en.wikipedia.org/wiki/Highest_in_the_Room' },
      ] } },
  { id: 'fein', name: 'FE!N', desc: 'Travis Scott e Playboi Carti (2023): o synth largo do começo da música. Duas serras (uma oitava acima, baixinha), unison e uma leve oscilação na afinação. Polifônico.', v: s({
    poly: 1, w1: 2, oc1: 0, lv1: 80, w2: 2, oc2: 1, fn2: 0, lv2: 20, lv3: 0, uni: 2, uds: 2,
    cut: 85, res: 0, env: 0, kbd: 50, drv: 0, fa: 0, fd: 60, fs: 100, fr: 50,
    aa: 0, ad: 78, as: 60, ar: 32.5, lfw: 0, lfr: 60, lfp: 14, glide: 0 }),
    famous: { song: 'FE!N, Travis Scott e Playboi Carti (2023)', gear: 'Não divulgado', basis: 'parcial',
      sourced: 'Receita da Syntorial: polifônico; volume com ataque 0, queda de 1,3 s, sustentação 60% e soltura de 20 ms (usei esses); serra a 80% e outra serra uma oitava acima a 20% (usei esses); 2 vozes de unison espalhadas em 4 cents (usei 2 vozes, ±2 cents); sem filtro (deixei o filtro aberto); LFO triangular na afinação de 28 cents (usei ±28 cents). A receita sincroniza o LFO em 1/4 da música; aqui o LFO é em Hz, então usei uns 2,4 Hz (estimativa minha). O espalhamento estéreo de 10% do unison não existe aqui.',
      sources: [
        { label: 'Syntorial: Travis Scott e Playboi Carti, FE!N (keys)', url: 'https://www.syntorial.com/preset-recipe/travis-scott-playboy-carti-fen-keys/' },
      ] } },
  { id: 'razor', name: 'I No Longer Fear the Razor (pad)', desc: '$uicideboy$ (2015): o pad enorme e lavado que abre a música. Serra e senoide, entrada lenta, chorus e reverb gigante.', v: s({
    poly: 1, w1: 2, oc1: 0, lv1: 71, w2: 0, oc2: 0, fn2: 0, lv2: 69, lv3: 0, uni: 2, uds: 2,
    cut: 75.5, res: 0, env: 0, kbd: 100, drv: 0, fa: 0, fd: 60, fs: 100, fr: 60,
    aa: 70.5, ad: 60, as: 100, ar: 74, glide: 0, chm: 1, cho: 27, rvb: 60, rvs: 99 }),
    famous: { song: 'I No Longer Fear the Razor Guarding My Heel, $uicideboy$ (2015)', gear: 'Não divulgado (a receita é para o Vital)', basis: 'parcial',
      sourced: 'Receita da Syntorial (feita no Vital): polifônico; uma serra a 71% com 2 vozes de unison levemente desafinadas e uma senoide a 69% (usei a serra e um triângulo nesses volumes, com o filtro acompanhando o teclado); filtro passa-baixa de 24 dB em ~3,7 kHz, sem ressonância e com 100% de teclado (usei esses); volume com ataque de 659 ms, sustentação 100% e soltura de 895 ms (usei esses); chorus a 27% (usei 27%); reverb a 60% com tamanho de 99% (usei esses). O compressor multibanda, o equalizador e o pré-atraso de 300 ms do reverb da receita não existem aqui.',
      sources: [
        { label: 'Syntorial: $uicideboy$, I No Longer Fear the Razor (pad)', url: 'https://www.syntorial.com/preset-recipe/uicideboy-i-no-longer-fear-the-razor-guarding-my-heel-pad/' },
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
