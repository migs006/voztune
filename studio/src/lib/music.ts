/* Seção Música: padrões, presets e controles dos efeitos para uma música inteira. */
import type { ControlDef } from './controls';
import type { MusicSettings } from './types';

export const MUSIC_DEFAULTS: MusicSettings = {
  bass: 0, bassFreq: 60, treble: 0, eq: [0, 0, 0, 0, 0],
  drive: 0, comp: 0, volume: 0, loud: 'limit',
  speed: 1, semis: 0, keepPitch: false,
  revMix: 0, revSize: 2, echoMix: 0, echoTime: 350, echoFb: 35,
  width: 100, eightD: 0, eightRate: 0.12,
};

/** Ajustes completos a partir de um objeto salvo (campos que faltam recebem o padrão). */
export function normalizeMusic(s: Partial<MusicSettings> | null | undefined): MusicSettings {
  const o = { ...MUSIC_DEFAULTS, ...(s || {}) };
  const eq = Array.isArray(o.eq) ? o.eq.slice(0, 5) : [];
  while (eq.length < 5) eq.push(0);
  o.eq = eq.map((v) => (Number.isFinite(v) ? v : 0));
  o.loud = o.loud === 'clip' ? 'clip' : 'limit';
  o.keepPitch = !!o.keepPitch;
  return o;
}

export interface MusicPreset {
  id: string;
  name: string;
  desc: string;
  settings: Partial<MusicSettings>;
}

/*
 * "Grave estourado" foi calibrado com a música de referência (um remix "bass boosted"): o grave
 * abaixo de 90 Hz fica ~10,5 dB acima da faixa de 90 a 250 Hz e ~18 dB acima de 1 kHz, o volume
 * fica perto de −4 LUFS e cerca de 30% das amostras encostam no teto (o som "estourado").
 * Os números saíram de músicas de trap de teste com equalização típica de música lançada.
 */
export const MUSIC_PRESETS: MusicPreset[] = [
  { id: 'original', name: 'Original', desc: 'Sem efeitos: ponto de partida para ajustar do zero.', settings: {} },
  {
    id: 'estourado', name: 'Grave estourado',
    desc: 'Grave muito forte e o volume no talo, estourando como os remixes "bass boosted".',
    settings: { bass: 14, bassFreq: 40, treble: 3, comp: 20, volume: 5, loud: 'clip' },
  },
  {
    id: 'grave-limpo', name: 'Grave pesado limpo',
    desc: 'Grave forte e encorpado, sem distorcer: o limitador segura os picos em −1 dB.',
    settings: { bass: 11, bassFreq: 45, treble: 2, comp: 35, volume: 6, loud: 'limit' },
  },
  {
    id: 'slowed', name: 'Slowed + reverb',
    desc: 'Mais lenta e mais grave, com um salão grande em volta.',
    settings: { speed: 0.85, bass: 4, bassFreq: 60, treble: -2, revMix: 30, revSize: 3.5 },
  },
  {
    id: 'nightcore', name: 'Acelerada',
    desc: 'Mais rápida e mais aguda, estilo nightcore / sped up.',
    settings: { speed: 1.25, treble: 2, comp: 15 },
  },
  {
    id: '8d', name: 'Áudio 8D',
    desc: 'O som gira em volta da cabeça. Use fone de ouvido.',
    settings: { eightD: 85, eightRate: 0.12, revMix: 18, revSize: 2.5 },
  },
];

export function musicPresetSettings(id: string): MusicSettings | null {
  const p = MUSIC_PRESETS.find((x) => x.id === id);
  return p ? normalizeMusic(p.settings) : null;
}

export function musicPresetName(id: string): string {
  return MUSIC_PRESETS.find((x) => x.id === id)?.name || 'Personalizado';
}

/** Tom que o processador aplica: com "manter o tom", desfaz a mudança de tom da velocidade. */
export function effectiveSemis(s: MusicSettings): number {
  const v = s.semis - (s.keepPitch ? 12 * Math.log2(s.speed) : 0);
  return Math.max(-24, Math.min(24, Math.round(v * 1000) / 1000));
}

/** Mensagens para o 'music-processor' e o 'music-master' (js/dsp-worklet.js). */
export function musicMessages(s: MusicSettings) {
  return {
    main: {
      type: 'params', semis: effectiveSemis(s), bass: s.bass, bassFreq: s.bassFreq, treble: s.treble, eq: s.eq.slice(0, 5),
      drive: s.drive, comp: s.comp, width: s.width, eightD: s.eightD, eightRate: s.eightRate,
      echoMix: s.echoMix, echoTime: s.echoTime, echoFb: s.echoFb,
    },
    master: { type: 'params', volume: s.volume, loud: s.loud },
  };
}

/** Cauda do eco e do reverb no fim do arquivo exportado (s). */
export function musicTail(s: MusicSettings): number {
  let t = 0.05;
  if (s.revMix > 0) t = Math.max(t, Math.min(6, s.revSize * 0.8));
  if (s.echoMix > 0) t = Math.max(t, Math.min(6, (s.echoTime / 1000) * (1 + 4 * (s.echoFb / 100))));
  return t;
}

const signed = (v: number, unit: string, d = 0) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d).replace('.', ',') + unit;
const pct = (v: number) => (v === 0 ? 'desligado' : v + '%');

export type MusicNumKey = Exclude<{ [K in keyof MusicSettings]: MusicSettings[K] extends number ? K : never }[keyof MusicSettings], undefined>;

export const MUSIC_CONTROLS: Record<MusicNumKey, ControlDef> = {
  bass: {
    label: 'Grave', min: -12, max: 24, step: 0.5, fmt: (v) => signed(v, ' dB', v % 1 ? 1 : 0), bipolar: true,
    help: 'Aumenta ou diminui o grave na frequência escolhida ao lado. +10 a +14 dB já é grave de paredão; para o som estourar, use também o teto "Estourado".',
  },
  bassFreq: {
    label: 'Frequência do grave', short: 'Onde', min: 25, max: 150, step: 1, fmt: (v) => v + ' Hz',
    help: 'Onde fica o reforço do grave. 35 a 50 Hz é o subgrave que treme (808, sub); 60 a 100 Hz é a pancada do bumbo; acima disso o som fica embolado.',
  },
  treble: {
    label: 'Agudo', min: -12, max: 12, step: 0.5, fmt: (v) => signed(v, ' dB', v % 1 ? 1 : 0), bipolar: true,
    help: 'Brilho da música (acima de 7 kHz): chimbal, respiração, "ar". Para baixo deixa abafado.',
  },
  drive: {
    label: 'Saturação', min: 0, max: 100, step: 1, fmt: pct,
    help: 'Esquenta e suja o som, como passar por um amplificador forte. O volume médio continua igual. Com muito grave, saturação alta achata o grave: use pouca.',
  },
  comp: {
    label: 'Compressão', min: 0, max: 100, step: 1, fmt: pct,
    help: 'Aproxima as partes baixas das altas: a música fica mais cheia, constante e na cara. Muito deixa sem respiro.',
  },
  volume: {
    label: 'Volume final', short: 'Volume', min: -12, max: 18, step: 0.5, fmt: (v) => signed(v, ' dB', v % 1 ? 1 : 0), bipolar: true,
    help: 'Volume antes do teto. No modo Limpo, o que passa de −1 dB é segurado sem distorcer; no modo Estourado, o que passa de 0 dB é cortado e distorce de propósito. Vai para o arquivo exportado.',
  },
  speed: {
    label: 'Velocidade', min: 0.5, max: 1.5, step: 0.01, fmt: (v) => Math.round(v * 100) + '%',
    help: 'Toca mais devagar ou mais rápido. Como num toca-discos, mais devagar também fica mais grave (slowed) e mais rápido fica mais agudo (nightcore). Ligue "Manter o tom" para mudar só a velocidade.',
  },
  semis: {
    label: 'Tom', min: -12, max: 12, step: 1, fmt: (v) => signed(v, ' st'), bipolar: true,
    help: 'Sobe ou desce a música inteira em semitons sem mudar a velocidade. 12 semitons = uma oitava.',
  },
  revMix: {
    label: 'Reverb', min: 0, max: 100, step: 1, fmt: pct,
    help: 'Ambiente em volta da música, como tocar num salão. Combina com o Slowed.',
  },
  revSize: {
    label: 'Tamanho do reverb', short: 'Tamanho', min: 0.5, max: 8, step: 0.1, fmt: (v) => v.toFixed(1).replace('.', ',') + ' s',
    help: 'Quanto tempo a cauda do reverb dura: pequeno é um quarto, grande é uma igreja.',
  },
  echoMix: {
    label: 'Eco', min: 0, max: 100, step: 1, fmt: pct,
    help: 'Repete o som pulando de um lado para o outro (ping-pong).',
  },
  echoTime: {
    label: 'Tempo do eco', short: 'Tempo', min: 50, max: 1500, step: 10, fmt: (v) => v + ' ms',
    help: 'Distância entre as repetições do eco.',
  },
  echoFb: {
    label: 'Repetições do eco', short: 'Repetições', min: 0, max: 90, step: 1, fmt: (v) => v + '%',
    help: 'Pouco: o eco repete uma vez. Muito: as repetições demoram a sumir.',
  },
  width: {
    label: 'Largura', min: 0, max: 200, step: 1, fmt: (v) => (v === 0 ? 'mono' : v + '%'),
    help: 'Abre ou fecha o estéreo. 100% é o original, 0% deixa mono, acima de 100% espalha mais para os lados.',
  },
  eightD: {
    label: '8D', min: 0, max: 100, step: 1, fmt: pct,
    help: 'Faz o som girar em volta da cabeça (áudio 8D). Use fone de ouvido.',
  },
  eightRate: {
    label: 'Velocidade do 8D', short: 'Giro', min: 0.03, max: 0.5, step: 0.01,
    fmt: (v) => (1 / v).toFixed(1).replace('.', ',') + ' s/volta',
    help: 'Quanto tempo o som leva para dar uma volta completa em volta da cabeça.',
  },
};

export const EQ_BANDS = [
  { f: 60, label: '60 Hz' }, { f: 250, label: '250 Hz' }, { f: 1000, label: '1 kHz' }, { f: 4000, label: '4 kHz' }, { f: 12000, label: '12 kHz' },
];
export const EQ_CONTROL: ControlDef = {
  label: 'Equalizador', min: -12, max: 12, step: 0.5, fmt: (v) => signed(v, ' dB', v % 1 ? 1 : 0), bipolar: true,
  help: 'Ajuste fino por faixa: 60 Hz é o peso do grave, 250 Hz o "embolado", 1 kHz a voz, 4 kHz a definição e 12 kHz o brilho.',
};

export const MUSIC_INFO = {
  loud: 'Teto do volume. Limpo: um limitador segura os picos em −1 dB, sem distorcer. Estourado: o som é cortado em 0 dB e distorce de propósito, como nos remixes "bass boosted" (mais alto e agressivo).',
  keepPitch: 'Manter o tom: a velocidade muda sem deixar a música mais grave ou mais aguda.',
  compare: 'Alterna entre a música original e a processada para comparar (atalho: B).',
  preset: 'Pontos de partida prontos. Depois de escolher, ajuste os controles à vontade.',
  idle: 'Passe o mouse sobre um controle para ver o que ele faz. Use fone de ouvido ou caixa com grave para ouvir o reforço.',
};
