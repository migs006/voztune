import type { SynthNote, SynthPatch } from './synth';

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
  autotuneOn: boolean;
  fxOn: boolean;
  beatId?: string | null;  // instrumental para cantar por cima (fica na Biblioteca)
  beatVol?: number;        // dB do beat no fone e na exportação
  saved?: boolean;         // false = rascunho (só fica se você clicar em Salvar); ausente = salvo
  synth?: SynthPatch;      // synth estilo Moog (som + volumes "na voz" e "teclado")
  synthNotes?: SynthNote[]; // faixa gravada no teclado
  harmNotes?: SynthNote[];  // faixa de acordes do coro (harmonizador no modo Teclado)
  noteEdits?: NoteEdit[];   // notas arrastadas no gráfico (modo Arquivo e exportação)
}

/** Nota arrastada no gráfico: no trecho [t0, t1) do áudio (s) a voz vai para a nota MIDI `to`. */
export interface NoteEdit {
  t0: number;
  t1: number;
  to: number;
}

export type AudioKind = 'import' | 'take' | 'demo' | 'beat';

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
  callDeviceId: string;    // saída virtual usada para mandar a voz para chamadas
}
