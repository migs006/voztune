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
  fsl: number;                                 // inclinação do filtro: 0 = 24 dB (ladder do Moog), 1 = 12 dB
  fa: number; fd: number; fs: number; fr: number;                  // envelope do filtro
  aa: number; ad: number; as: number; ar: number;                  // envelope do volume
  lfr: number; lfw: number; lfp: number; lff: number;              // LFO
  glide: number;
  // vozes: unison (1..5 por oscilador) e quanto elas se espalham (cents), mono/poli
  uni: number; uds: number; poly: number;
  pe: number; pd: number;                      // envelope de afinação: semitons, queda
  lpw: number;                                 // LFO na largura do pulso (PWM)
  pr: number; prd: number;                     // queda da afinação ao soltar a nota: semitons, tempo
  bn1: number; bn2: number; bn3: number;       // dobra da onda de cada oscilador (−100..100)
  ana: number;                                 // "Analógico": desafinação sorteada a cada nota
  pbr: number;                                 // alcance do pitch bend (semitons)
  eqg: number; eqa: number;                    // EQ do synth: grave e agudo (dB)
  arp: number; ard: number; aro: number;       // arpejador: modo, divisão, oitavas
  chm: number; cho: number;                    // chorus: modo (0, I, II), quantidade
  dly: number; dld: number; dlf: number; dlp: number; // eco: volume, divisão, repetições, pingue-pongue
  rvb: number; rvs: number;                    // reverb: volume, tamanho
  voice: number;   // synth tocando a nota corrigida junto com a voz (0 = desligado)
  keys: number;    // volume do synth do teclado e da faixa gravada
}

/** Nota gravada na faixa do synth (tempo e duração em s na linha do tempo do projeto). */
export interface SynthNote { t: number; d: number; n: number }
/** Posição do pitch bend gravada na faixa: a partir do instante t (s), bend em v (−1..1). */
export interface SynthBend { t: number; v: number }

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
    pd: timeMs(p.pd), prd: timeMs(p.prd),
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
  label: `Volume do oscilador ${n}`, short: 'Volume', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'mudo' : pct(v)),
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
const bend = (n: number): ControlDef => ({
  label: `Dobra da onda do oscilador ${n}`, short: 'Dobra', min: -100, max: 100, step: 1, fmt: (v) => (v === 0 ? 'reta' : signed(v, '%')), bipolar: true,
  help: `Entorta a forma de onda do oscilador ${n} sem mudar a nota, como o "Bend +/-" do Serum: o timbre fica mais anasalado ou mais oco. Usado no lead 2 de 20 Min.`,
});
const time = (label: string, short: string, help: string): ControlDef => ({ label, short, min: 0, max: 100, step: 0.5, fmt: (v) => fmtMs(timeMs(v)), help });

export const SYNTH_CONTROLS: Partial<Record<SynthKey, ControlDef>> = {
  lv1: lvl(1), lv2: lvl(2), lv3: lvl(3),
  st1: semi(1), st2: semi(2), st3: semi(3),
  fn1: fine(1), fn2: fine(2), fn3: fine(3),
  bn1: bend(1), bn2: bend(2), bn3: bend(3),
  nz: {
    label: 'Ruído', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'Ruído no mixer: sopro em flautas, ataque em percussão, vento com o filtro fechado. Branco é mais brilhante, rosa mais grave.',
  },
  cut: {
    label: 'Corte do filtro', short: 'Corte', min: 0, max: 100, step: 0.5, fmt: (v) => fmtHz(cutHz(v)),
    help: 'Frequência de corte do filtro passa-baixa (o ladder de 24 dB/oitava do Moog, ou o de 12 dB, mais suave). Para baixo o som fica escuro e redondo; para cima, brilhante.',
  },
  res: {
    label: 'Ressonância (ênfase)', short: 'Ressonância', min: 0, max: 100, step: 1, fmt: pct,
    help: 'Realça as frequências em volta do corte: som mais "molhado" e chiado. Perto de 100% o filtro de 24 dB começa a assobiar sozinho, como no aparelho; o de 12 dB fica com um pico forte, mas não assobia sozinho.',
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
  pr: {
    label: 'Afinação ao soltar', short: 'Ao soltar', min: -24, max: 24, step: 1, fmt: (v) => (v === 0 ? 'desligado' : signed(v, ' st')), bipolar: true,
    help: 'Quando você solta a tecla, a nota escorrega esse tanto de semitons enquanto some. Com −12, cai uma oitava no fim de cada nota, como no lead de 20 Min. Use com a soltura do volume longa o bastante para ouvir.',
  },
  prd: time('Tempo da queda ao soltar', 'Tempo', 'Quanto tempo a nota leva para escorregar depois que você solta a tecla.'),
  ana: {
    label: 'Analógico', short: 'Analógico', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : pct(v)),
    help: 'A cada nota, cada oscilador sai um pouco desafinado, diferente da nota anterior (até ±15 cents), como os synths analógicos. Igual ao knob Analog do ES2 do Logic. Deixa acordes mais vivos.',
  },
  pbr: {
    label: 'Alcance do pitch bend', short: 'Alcance', min: 1, max: 12, step: 1, fmt: (v) => v + ' st',
    help: 'Quantos semitons a faixa de pitch bend sobe ou desce no extremo. 2 é o padrão dos teclados; 12 é uma oitava.',
  },
  eqg: {
    label: 'Grave do synth', short: 'Grave', min: -12, max: 12, step: 0.5, fmt: (v) => (v === 0 ? '0 dB' : signed(v, ' dB').replace('.', ',')), bipolar: true,
    help: 'Prateleira de grave (abaixo de uns 250 Hz). Tirar um pouco limpa o synth para não brigar com o 808.',
  },
  eqa: {
    label: 'Agudo do synth', short: 'Agudo', min: -12, max: 12, step: 0.5, fmt: (v) => (v === 0 ? '0 dB' : signed(v, ' dB').replace('.', ',')), bipolar: true,
    help: 'Prateleira de agudo (acima de uns 3 kHz). Subir deixa o synth mais brilhante e na frente, como no tutorial de FE!N.',
  },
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
  cut: 45, res: 30, env: 55, kbd: 50, drv: 25, fsl: 0,
  fa: 20, fd: 62, fs: 40, fr: 58,
  aa: 15, ad: 60, as: 90, ar: 55,
  lfr: 74, lfw: 0, lfp: 0, lff: 0,
  glide: 45,
  uni: 1, uds: 15, poly: 0, pe: 0, pd: 40, lpw: 0,
  pr: 0, prd: 47, bn1: 0, bn2: 0, bn3: 0, ana: 0, pbr: 2, eqg: 0, eqa: 0,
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
  { id: '20min', name: '20 Min (lead)', desc: 'Lil Uzi Vert (2017): o lead principal. Serra, filtro suave (12 dB) e sem efeitos; cada nota sobe uma oitava no ataque e cai uma oitava ao soltar. Mono com legato.', v: s({
    w1: 2, oc1: 0, lv1: 100, lv2: 0, lv3: 0, uni: 1, uds: 0,
    cut: 60.5, res: 0, env: 0, kbd: 0, drv: 30, fsl: 1, fa: 0, fd: 60, fs: 100, fr: 50,
    aa: 0, ad: 60, as: 100, ar: 42, glide: 65, pe: -12, pd: 37, pr: -12, prd: 47 }),
    famous: { song: '20 Min, Lil Uzi Vert (2017, prod. Honorable C.N.O.T.E.)', gear: 'Recriação no Serum (tutorial em vídeo)', basis: 'parcial',
      sourced: 'Fonte: o tutorial em vídeo de Ron Garrison, feito no Serum (o produtor da música, Honorable C.N.O.T.E., comentou na prévia do vídeo que estava bem perto). O que o vídeo diz: uma serra com unison quase sem desafinar (0,02); volume com ataque bem curto e soltura de 76 ms; filtro passa-baixa em 1 kHz com um pouco de drive; mono com legato e portamento; e o truque da personalidade: a afinação começa uma oitava abaixo e sobe no ataque (um LFO em modo envelope na afinação) e cai no fim da nota (o envelope de volume também mexe na afinação). Sem efeitos. Aqui a subida é o Envelope de afinação (−12 st) e a queda é o novo knob Afinação ao soltar (−12 st em 76 ms). Medi no áudio do vídeo: a nota sobe uma oitava em uns 30 ms e cai uma oitava logo depois de soltar. Ajustado por medição: toquei as mesmas notas do trecho final do lead e comparei espectro e volume; a diferença média do espectro caiu de 9,7 para 2,4 dB. Usa o filtro de 12 dB/oitava, como o padrão do Serum; com ele o corte medido ficou em 1,3 kHz, perto do 1 kHz do vídeo (com o filtro de 24 dB do Moog a medição pedia 2,2 kHz). A medição também pediu uma voz só (com o desafino de 0,02 o unison quase não aparece), glide de ~180 ms e soltura de ~48 ms.',
      sources: [
        { label: 'Tutorial em vídeo: How to Recreate the Synths from 20 Min (Serum)', url: 'https://www.youtube.com/watch?v=rz2WigQ9ChA' },
        { label: 'Complex: entrevista com Honorable C Note', url: 'https://www.complex.com/music/a/eric-diep/honorable-c-note-interview-on-producing-for-lil-uzi-vert-gucci-mane-trippie-redd' },
        { label: 'Karaoke Version: 20 Min (tempo e tom)', url: 'https://www.karaoke-version.com/custombackingtrack/lil-uzi-vert/20-min.html' },
      ] } },
  { id: '20min2', name: '20 Min (lead 2)', desc: 'Lil Uzi Vert (2017): o lead secundário. Pulso largo dobrado, com unison, filtro suave bem fechado que abre a cada nota com o envelope, e reverb. Mono.', v: s({
    w1: 4, oc1: 0, lv1: 100, lv2: 0, lv3: 0, uni: 3, uds: 5, bn1: 50,
    cut: 26, res: 0, env: 90, kbd: 0, drv: 100, fsl: 1, fa: 0, fd: 70, fs: 20, fr: 50,
    aa: 0, ad: 84, as: 0, ar: 47, glide: 0, chm: 0, cho: 30, rvb: 60, rvs: 70 }),
    famous: { song: '20 Min, Lil Uzi Vert (2017, prod. Honorable C.N.O.T.E.)', gear: 'Recriação no Serum (tutorial em vídeo)', basis: 'parcial',
      sourced: 'Fonte: o tutorial em vídeo de Ron Garrison, feito no Serum (o produtor da música, Honorable C.N.O.T.E., comentou na prévia do vídeo que estava bem perto). O que o vídeo diz: uma forma de onda das "analog basic shapes" do Serum (o próprio autor não sabe qual), com unison e um pouco de desafino e o Bend +/- em 83; o envelope 1 (volume) com queda longa; o filtro passa-baixa bem fechado, com um pouco de ressonância e drive, aberto a cada nota pelo envelope 2 (em 63%); mono; chorus e um pouco de reverb. Aqui o Bend +/- é o novo knob Dobra. Ajustado por medição: toquei as mesmas notas do trecho do vídeo em que o filtro abre a cada nota (ainda sem efeitos) e comparei espectro e volume; a diferença média do espectro caiu de 11,2 para 4,7 dB. A forma que mais se aproximou foi o Pulso largo com dobra de 50%; filtro de 12 dB/oitava (o do Serum) com corte em ~120 Hz, envelope em 90%, queda de ~2,5 s e saturação no máximo. Depois ajustei chorus e reverb no trecho final, com efeitos: o vídeo diz "um pouco de reverb", mas a medição pediu 60%, e com o chorus daqui (estilo Juno, diferente do chorus do Serum) a diferença ficava maior, então ele ficou desligado (a diferença caiu de 13,4 para 6,5 dB). O reverb e o chorus daqui não são os do vídeo.',
      sources: [
        { label: 'Tutorial em vídeo: How to Recreate the Synths from 20 Min (Serum)', url: 'https://www.youtube.com/watch?v=rz2WigQ9ChA' },
        { label: 'Complex: entrevista com Honorable C Note', url: 'https://www.complex.com/music/a/eric-diep/honorable-c-note-interview-on-producing-for-lil-uzi-vert-gucci-mane-trippie-redd' },
        { label: 'Karaoke Version: 20 Min (tempo e tom)', url: 'https://www.karaoke-version.com/custombackingtrack/lil-uzi-vert/20-min.html' },
      ] } },
  { id: '20min3', name: '20 Min (hit de serra)', desc: 'Lil Uzi Vert (2017): a serra curta que aparece antes da frase. Serra com duas vozes de unison quase sem desafinar, filtro aberto e saturação.', v: s({
    w1: 2, oc1: 0, lv1: 100, lv2: 0, lv3: 0, uni: 2, uds: 4,
    cut: 67.5, res: 0, env: 0, kbd: 0, drv: 30, fsl: 1, fa: 0, fd: 60, fs: 100, fr: 50,
    aa: 0, ad: 44, as: 55, ar: 27, glide: 0 }),
    famous: { song: '20 Min, Lil Uzi Vert (2017, prod. Honorable C.N.O.T.E.)', gear: 'Recriação no Serum (tutorial em vídeo)', basis: 'parcial',
      sourced: 'Fonte: o tutorial em vídeo de Ron Garrison, feito no Serum (o produtor da música, Honorable C.N.O.T.E., comentou na prévia do vídeo que estava bem perto). O que o vídeo diz: a serra curta que toca antes da frase; ataque curto, filtro passa-baixa em 1,6 kHz, um pouco de drive, unison de 2 vozes quase sem desafinar. Ajustado por medição: toquei as mesmas 4 notas do trecho do vídeo e comparei espectro e volume; a diferença média do espectro caiu de 9,3 para 3,7 dB. Usa o filtro de 12 dB/oitava, como o Serum; o corte medido ficou em ~2,1 kHz (o vídeo diz 1,6 kHz). A medição também pediu a nota mais curta (queda de ~60 ms até 55%).',
      sources: [
        { label: 'Tutorial em vídeo: How to Recreate the Synths from 20 Min (Serum)', url: 'https://www.youtube.com/watch?v=rz2WigQ9ChA' },
        { label: 'Complex: entrevista com Honorable C Note', url: 'https://www.complex.com/music/a/eric-diep/honorable-c-note-interview-on-producing-for-lil-uzi-vert-gucci-mane-trippie-redd' },
        { label: 'Karaoke Version: 20 Min (tempo e tom)', url: 'https://www.karaoke-version.com/custombackingtrack/lil-uzi-vert/20-min.html' },
      ] } },
  { id: 'xotour', name: 'XO Tour Llif3', desc: 'Lil Uzi Vert (2017): a melodia triste e espacial de TM88. Triângulo com um pulso uma oitava acima, ataque macio e muito reverb.', v: s({
    poly: 1, w1: 0, lv1: 90, w2: 4, oc2: 1, fn2: 5, lv2: 25, lv3: 0,
    cut: 58, res: 10, env: 30, kbd: 70, drv: 5, fa: 0, fd: 62, fs: 40, fr: 60,
    aa: 10, ad: 72, as: 50, ar: 68, glide: 0,
    chm: 1, cho: 30, dly: 15, dld: D('1/4'), dlf: 30, rvb: 40, rvs: 80 }),
    famous: { song: 'XO Tour Llif3, Lil Uzi Vert (2017, prod. TM88)', gear: 'FL Studio (o plugin do synth não foi confirmado)', basis: 'estimativa',
      sourced: 'Os valores do som são estimativa minha, sem comparação com o original: não achei fonte confiável para o synth da melodia nem um trecho do som para medir. O que tem fonte (Wikipedia, HotNewHipHop): TM88 fez o beat no FL Studio, a partir de um beat de uns três anos antes que ele acelerou e picotou, com o Gross Beat mexendo no volume e no tempo; a música está em Si menor, a 155 BPM, com os acordes Sol com sétima maior, Mi menor, Si menor e Lá. O Gross Beat não existe aqui: o "picote" fica por sua conta no teclado.',
      sources: [
        { label: 'Wikipedia: XO Tour Llif3', url: 'https://en.wikipedia.org/wiki/XO_Tour_Llif3' },
        { label: 'HotNewHipHop: TM88 explica como fez XO Tour Llif3', url: 'https://hotnewhiphop.com/64463-tm88-breaks-down-the-making-of-lil-uzi-verts-xo-tour-life-news' },
      ] } },
  { id: 'runitup', name: 'Run It Up (808 sujo)', desc: 'Lil Uzi Vert (2016): o 808 mais brilhante e distorcido que o normal, serra + senoide com queda longa e saturação.', v: s({
    w1: 2, oc1: -1, lv1: 30, w2: 0, oc2: -1, fn2: 0, lv2: 50, lv3: 0,
    cut: 53, res: 20, env: 35, kbd: 50, drv: 59, fa: 0, fd: 59, fs: 0, fr: 0,
    aa: 0, ad: 84.5, as: 0, ar: 74.5, glide: 0 }),
    famous: { song: 'Run It Up, Lil Uzi Vert (2016)', gear: 'Não divulgado (a receita é para qualquer synth subtrativo)', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono; volume com ataque 0, queda longa, sustentação 0 e soltura de 950 ms; serra e senoide; filtro passa-baixa com envelope curto; distorção de 59%. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). A gravação toca Fá#1 e Mi1. A medição pediu o filtro mais aberto (corte 53%) com menos ressonância (20%), envelope de 35% com queda de ~230 ms, a serra mais baixa que a senoide (30% e 50%) e queda do volume de ~2,4 s. A diferença média do espectro caiu de 12,1 para 1,5 dB.',
      sources: [
        { label: 'Syntorial: Lil Uzi Vert, Run It Up (bass)', url: 'https://www.syntorial.com/preset-recipe/lil-uzi-vert-run-it-up-bass/' },
      ] } },
  { id: 'sicko', name: 'Sicko Mode (baixo rasgado)', desc: 'Travis Scott (2018): o baixo "rosnado" que entra perto de 1:01. Serra com uma quadrada uma oitava abaixo, ressonância e saturação no máximo.', v: s({ w1: 2, oc1: -1, lv1: 100, w2: 3, oc2: -2, fn2: 0, lv2: 15, lv3: 0,
    cut: 63, res: 45, env: 85, kbd: 50, drv: 100, fa: 0, fd: 75, fs: 0, fr: 45,
    aa: 0, ad: 60, as: 100, ar: 32.5, glide: 0 }),
    famous: { song: 'SICKO MODE, Travis Scott (2018)', gear: 'Não divulgado (a receita é para qualquer synth subtrativo)', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono; volume com ataque 0, sustentação 100% e soltura de 20 ms; uma serra e um sub-oscilador de pulso uma oitava abaixo; envelope do filtro com ataque 0 e sustentação 0; distorção no máximo; filtro passa-banda com ressonância de 45%. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). O filtro precisou abrir bem mais do que eu tinha posto (corte 63%, envelope 85%, queda de 1 s) para o rosnado aparecer, e o sub ficou em 15%. A diferença média do espectro caiu de 21,1 para 2,8 dB. O que não dá para igualar: o passa-banda da receita tira a fundamental, e o filtro daqui só corta agudos, então a nota fundamental fica uns 8 dB mais forte que na referência.',
      sources: [
        { label: 'Syntorial: Travis Scott, Sicko Mode (bass)', url: 'https://www.syntorial.com/preset-recipe/travis-scott-sicko-mode-bass/' },
      ] } },
  { id: 'stargazing', name: 'STARGAZING (sino)', desc: 'Travis Scott (2018): o sino sujo do começo da música. Polifônico, com o brilho uma oitava acima, ruído, queda e soltura longas e reverb grande.', v: s({
    poly: 1, w1: 0, oc1: 0, lv1: 20, w2: 3, oc2: 1, st2: 0, fn2: 0, lv2: 73, lv3: 0, uni: 2, uds: 10, nz: 45, nzc: 0,
    cut: 60, res: 95, env: 30, kbd: 50, drv: 0, fa: 0, fd: 50, fs: 0, fr: 80,
    aa: 40, ad: 86.5, as: 0, ar: 85.5, glide: 0, rvb: 30, rvs: 85 }),
    famous: { song: 'STARGAZING, Travis Scott (2018)', gear: 'Não divulgado (a Syntorial acha que pode ser um sample)', basis: 'parcial',
      sourced: 'Receita da Syntorial: polifônico; volume com ataque de 40 ms, sustentação 0 e queda e soltura longas; 2 vozes de unison; ruído a 35%; filtro passa-banda com ressonância de 70%; sino feito com FM; tremolo (LFO no volume); reverb grande. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). Este synth não tem FM nem passa-banda, então o som foi montado pela medição: um triângulo baixo (20%) na nota tocada e uma quadrada forte (73%) uma oitava acima, que imitam a fundamental fraca da gravação; ruído branco a 45% para a sujeira do FM; ressonância de 95%. A nota que você toca continua sendo a nota que soa (testei deixar a busca mudar a oitava e recusei, porque o som ficava afinado errado). A diferença média do espectro caiu de 9,8 para 4,5 dB. O tremolo da receita não existe aqui.',
      sources: [
        { label: 'Syntorial: Travis Scott, Stargazing (keys)', url: 'https://www.syntorial.com/preset-recipe/travis-scott-stargazing-keys/' },
      ] } },
  { id: 'astrothunder', name: 'ASTROTHUNDER (sino)', desc: 'Travis Scott (2018): o "blip" vítreo e espacial da introdução. Tri-serra com o filtro quase assobiando, glide curto, chorus e reverb.', v: s({
    w1: 1, oc1: 0, lv1: 100, lv2: 0, lv3: 0,
    cut: 39, res: 95, env: 15, kbd: 90, drv: 0, fa: 0, fd: 50, fs: 0, fr: 50,
    aa: 0, ad: 71.5, as: 0, ar: 54.5, glide: 46, chm: 1, cho: 35, rvb: 20, rvs: 25 }),
    famous: { song: 'ASTROTHUNDER, Travis Scott (2018)', gear: 'Não divulgado', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono com legato e portamento de 40 ms; volume com ataque 0, sustentação 0 e queda longa; um pulso estreito; filtro passa-baixa com ressonância de 95% e teclado no filtro; chorus lento e reverb pequeno. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). A gravação desliza entre notas (Fá#5 para Mi5, Mi4 para Dó#4), o que aqui sai com o glide em notas ligadas. A medição pediu a onda Tri-serra no lugar do pulso, corte mais baixo (39%) com 90% de teclado, queda de ~0,7 s e soltura de ~150 ms. A diferença média do espectro caiu de 17,2 para 7,7 dB, mas continua a maior entre os presets: nas notas agudas a gravação é quase uma senoide pura, e o filtro daqui, com a ressonância alta, assobia por volta de 2 kHz.',
      sources: [
        { label: 'Syntorial: Travis Scott, Astrothunder (bells)', url: 'https://www.syntorial.com/preset-recipe/travis-scott-astrothunder-bells/' },
      ] } },
  { id: 'highest', name: 'HIGHEST IN THE ROOM', desc: 'Travis Scott (2019): o lead de teremim que abre a música, quase uma senoide com vibrato rápido e glide.', v: s({
    w1: 0, oc1: 0, lv1: 80, w2: 0, oc2: 1, fn2: 0, lv2: 30, lv3: 0,
    cut: 59, res: 0, env: 0, kbd: 80, drv: 48, fa: 0, fd: 60, fs: 100, fr: 50,
    aa: 37, ad: 60, as: 100, ar: 32.5, lfw: 0, lfr: 87, lfp: 10, glide: 46,
    dly: 5, dld: D('1/4'), dlf: 50, rvb: 10, rvs: 20 }),
    famous: { song: 'HIGHEST IN THE ROOM, Travis Scott (2019)', gear: 'Não divulgado', basis: 'parcial',
      sourced: 'Receita da Syntorial: mono com legato e portamento de 40 ms; volume com ataque de 30 ms, sustentação 100% e soltura de 20 ms; duas senoides, uma oitava acima mais baixa; LFO triangular na afinação; um pouco de distorção, eco de 1/4 e reverb pequeno. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). A melodia da gravação é Mi, Fá, Sol, Mi, Ré, Dó, Ré, Si (quinta oitava). A medição pediu o oscilador de cima a 30%, o filtro com 80% de teclado e mais saturação (48%). O vibrato da gravação tem ~10 Hz e ~37 cents de pico a pico: os "42 cents" da receita são de pico a pico, então usei ±20 cents (antes eu tinha posto o dobro). A diferença média do espectro caiu de 3,5 para 0,9 dB.',
      sources: [
        { label: 'Syntorial: Travis Scott, Highest In The Room (lead)', url: 'https://www.syntorial.com/preset-recipe/travis-scott-highest-in-the-room-lead/' },
        { label: 'Wikipedia: Highest in the Room', url: 'https://en.wikipedia.org/wiki/Highest_in_the_Room' },
      ] } },
  { id: 'fein', name: 'FE!N', desc: 'Travis Scott e Playboi Carti (2023): o synth largo do começo da música. Duas serras (uma oitava acima, no mesmo volume), unison, filtro aberto e uma leve oscilação na afinação. Polifônico.', v: s({
    poly: 1, w1: 2, oc1: 0, lv1: 60, w2: 2, oc2: 1, fn2: 0, lv2: 50, lv3: 0, uni: 2, uds: 10,
    cut: 100, res: 0, env: 0, kbd: 100, drv: 0, fa: 0, fd: 60, fs: 100, fr: 50,
    aa: 0, ad: 74, as: 60, ar: 32.5, lfw: 0, lfr: 60, lfp: 9, glide: 0,
    ana: 30, chm: 1, cho: 20, eqg: -2, eqa: -1, pbr: 2 }),
    famous: { song: 'FE!N, Travis Scott e Playboi Carti (2023)', gear: 'Não divulgado', basis: 'parcial',
      sourced: 'Receita da Syntorial: polifônico; volume com ataque 0, sustentação 60% e soltura de 20 ms; duas serras, a segunda uma oitava acima; 2 vozes de unison; sem filtro; LFO triangular na afinação, em 1/4 da música. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). O erro principal era o filtro: a receita não tem filtro e eu tinha deixado em 85%, o que escurecia o som (agora está todo aberto). A medição também pediu a segunda serra no mesmo volume da primeira, unison de ±8 cents e queda de ~0,9 s. Vibrato: a velocidade bate com a gravação (~2,5 Hz); a profundidade medida na gravação é de uns 30 cents de pico a pico, então usei ±18 cents. A diferença média do espectro caiu de 7,7 para 1,9 dB. Tutorial em vídeo (imamusicmogul, no ES2 do Logic): o som padrão do ES2 com o filtro todo aberto, pouco drive, o knob Analog para desafinar os osciladores, um pouco de chorus e um EQ que tira grave e sobe o agudo. Daqui entraram o Analógico (30%), o chorus I (20%) e o EQ (−2 dB no grave, +2 dB no agudo); com esse EQ a diferença para a recriação da Syntorial, que não usa EQ, sobe de 1,9 para 2,2 dB, então fiquei no meio do caminho entre as duas. O vídeo também mostra o mergulho de afinação antes de cada troca de acorde, feito com pitch bend; medi no áudio do vídeo e ele desce e sobe por volta de 1 a 2 semitons. Para tocar: segure a seta ↓ (ou arraste a faixa de bend para baixo) um pouco antes de trocar de acorde, e na troca seguinte use a seta ↑. Os acordes do vídeo: Mi bemol menor e Si bemol com quarta suspensa (Si♭, Mi♭, Fá). Medido na música original: baixei a prévia oficial de 30 s da loja, separei o synth do resto (voz, bateria e baixo) com o separador de faixas Demucs e comparei 11 s do synth isolado com este som tocando as mesmas notas. Na prévia o synth alterna dois acordes a cada ~1,6 s em que só a nota do meio muda: Lá♭, Si e Mi♭ com Lá♭, Si♭ e Mi♭; no fim da prévia entram os acordes do vídeo (Mi♭, Sol♭, Si♭ e Si♭, Mi♭, Fá), o que confirma o tutorial. A medição pediu o teclado do filtro em 100%, a primeira serra um pouco mais alta (60%), unison de ±10 cents e o agudo do EQ em −1 dB em vez de +2: o original é menos brilhante do que eu tinha deixado. A diferença média do espectro para a música caiu de 2,4 para 1,5 dB (abaixo de 180 Hz não dá para comparar, porque sobra 808 no synth separado). O sub e o chorus quase não mudam o resultado, então ficaram como no tutorial.',
      sources: [
        { label: 'Syntorial: Travis Scott e Playboi Carti, FE!N (keys)', url: 'https://www.syntorial.com/preset-recipe/travis-scott-playboy-carti-fen-keys/' },
        { label: 'Tutorial em vídeo: Making the SYNTH from FE!N (ES2 do Logic)', url: 'https://www.youtube.com/watch?v=vmsxL-rp1r0' },
        { label: 'Música original (prévia oficial na Apple Music)', url: 'https://music.apple.com/us/album/fe-n-feat-playboi-carti/1708274558' },
      ] } },
  { id: 'razor', name: 'I No Longer Fear the Razor (pad)', desc: '$uicideboy$ (2015): o pad enorme e lavado que abre a música. Serra e senoide, entrada lenta, chorus e reverb gigante.', v: s({
    poly: 1, w1: 2, oc1: 0, lv1: 31, w2: 0, oc2: 0, fn2: 0, lv2: 79, lv3: 0, uni: 2, uds: 8,
    cut: 93.5, res: 0, env: 0, kbd: 100, drv: 0, fa: 0, fd: 60, fs: 100, fr: 60,
    aa: 70.5, ad: 60, as: 100, ar: 74, glide: 0, chm: 1, cho: 7, rvb: 50, rvs: 99 }),
    famous: { song: 'I No Longer Fear the Razor Guarding My Heel, $uicideboy$ (2015)', gear: 'Não divulgado (a receita é para o Vital)', basis: 'parcial',
      sourced: 'Receita da Syntorial (feita no Vital): polifônico; uma serra com 2 vozes de unison e uma senoide; filtro passa-baixa de 24 dB com 100% de teclado; volume com ataque de 659 ms e soltura de 895 ms; chorus; reverb grande. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). A medição pediu a serra mais baixa e a senoide mais alta (31% e 79%), o filtro mais aberto que os 3,7 kHz da receita, unison de ±8 cents, chorus bem leve (7%) e reverb a 50%. A diferença média do espectro caiu de 8,1 para 5,4 dB. O que não dá para igualar: o compressor multibanda, o equalizador e o pré-atraso de 300 ms do reverb da receita não existem aqui, e o reverb daqui é diferente do Vital.',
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
