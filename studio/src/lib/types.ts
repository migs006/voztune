import type { SynthBend, SynthNote, SynthPatch } from './synth';

export interface TuneSettings extends EngineSettings {
  flex: number;            // Flex-Tune 0..100
  key: number;             // 0 = C
  scale: string;           // id em SCALES
  customNotes: boolean[] | null;
  bpm: number;             // para o delay no tempo
  voiceRange?: VoiceRange; // nota mais grave que o autotune acompanha (define o atraso)
}

export type VoiceRange = 'grave' | 'media' | 'aguda';

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  audioId: string | null;
  preset: string;          // id do preset de origem ('' = nenhum)
  settings: TuneSettings;
  autoKey?: boolean;       // tom escolhido sozinho pelo beat ou pela voz; ausente = escolhido à mão
  autotuneOn: boolean;
  fxOn: boolean;
  beatId?: string | null;  // instrumental para cantar por cima (fica na Biblioteca)
  beatVol?: number;        // dB do beat no fone e na exportação
  draftAudio?: string;     // áudio que nasceu neste rascunho (some junto se ele for descartado)
  saved?: boolean;         // false = rascunho (só fica se você clicar em Salvar); ausente = salvo
  synth?: SynthPatch;      // synth estilo Moog (som + volumes "na voz" e "teclado")
  synthNotes?: SynthNote[]; // faixa gravada no teclado
  synthBends?: SynthBend[]; // pitch bend gravado junto com a faixa
  harmNotes?: SynthNote[];  // faixa de acordes do coro (harmonizador no modo Teclado)
  noteEdits?: NoteEdit[];   // notas arrastadas no gráfico (modo Arquivo e exportação)
}

/** Nota arrastada no gráfico: no trecho [t0, t1) do áudio (s) a voz vai para a nota MIDI `to`. */
export interface NoteEdit {
  t0: number;
  t1: number;
  to: number;
}

export type AudioKind = 'import' | 'take' | 'demo' | 'beat' | 'music' | 'sound';

export interface AudioItem {
  id: string;
  name: string;
  kind: AudioKind;
  mime: string;
  size: number;
  duration: number;
  sampleRate: number;
  channels: number;
  createdAt: number;
  updatedAt?: number;      // renomeado (para juntar com outra aba aberta)
  peaks: number[];         // ~120 valores 0..1 para miniaturas
  bpm?: number;            // andamento detectado (só beats)
  dj?: DjTrack;            // batidas e cues marcados na mesa de DJ
}

/** O que a mesa de DJ guarda de cada música. */
export interface DjTrack {
  bpm: number;             // 0 = sem batida detectada
  off: number;             // s da primeira batida de um compasso
  cue: number;             // s do ponto de CUE
  hot: (number | null)[];  // 8 hot cues (s)
}

/** Ajustes de uma música na seção Música (lib/music.ts tem os padrões e os presets). */
export interface MusicSettings {
  bass: number;            // dB de reforço do grave (sino em bassFreq)
  bassFreq: number;        // Hz
  treble: number;          // dB acima de 7 kHz
  eq: number[];            // 5 faixas (60, 250, 1k, 4k, 12k Hz), dB
  drive: number;           // saturação 0..100
  comp: number;            // compressão 0..100
  volume: number;          // dB antes do teto
  loud: 'limit' | 'clip';  // teto: limitador limpo (−1 dBFS) ou estourado (clipper, 0 dBFS)
  speed: number;           // 0,5..1,5 (1 = normal)
  semis: number;           // tom, semitons
  keepPitch: boolean;      // velocidade sem mudar o tom
  revMix: number;          // reverb 0..100
  revSize: number;         // s
  echoMix: number;         // eco 0..100
  echoTime: number;        // ms
  echoFb: number;          // repetições 0..90
  width: number;           // largura estéreo 0..200 (%)
  eightD: number;          // 8D 0..100
  eightRate: number;       // voltas por segundo
}

export interface MusicProject {
  id: string;              // 'm_…'
  name: string;
  audioId: string | null;
  preset: string;          // id do preset de origem ('' = personalizado)
  settings: MusicSettings;
  createdAt: number;
  updatedAt: number;
}

export interface HistoryItem {
  id: string;
  projectId: string;
  projectName: string;
  fileName: string;
  format: 'wav' | 'mp3';
  size: number;
  duration: number;
  preset: string;
  createdAt: number;
  blobId: string;
}

export interface UserPreset {
  id: string;
  name: string;
  settings: Partial<EngineSettings> & { flex?: number };
  createdAt: number;
}

export interface Prefs {
  userName: string;
  deviceId: string;
  monitor: boolean;        // ouvir o microfone no fone
  monitorVol: number;      // dB da voz no fone ao vivo (não afeta gravação nem chamadas)
  inputGain: number;       // dB
  volume: number;          // dB do retorno (não afeta exportação)
  defaultPreset: string;
  exportFormat: 'wav' | 'mp3';
  reverbTail: boolean;
  showInfo: boolean;       // painel de ajuda no editor
  followPlayhead: boolean;
  theme: 'dark' | 'light' | 'system';
  synthPage: { patch: SynthPatch; bpm: number } | null;   // último som usado na página Synths
  djSounds: (string | null)[];   // sons da pessoa nos 4 últimos pads da aba Sons da mesa de DJ (ids da Biblioteca)
  djStock: (string | null)[];    // sons da pessoa no lugar dos que já vêm na mesa (null = o original)
  stems: '' | 'no' | 'manual' | 'auto';   // separar voz na mesa de DJ: ainda não perguntou, não quis, só no clique, sozinha
  callDeviceId: string;    // saída virtual usada para mandar a voz para chamadas
}
