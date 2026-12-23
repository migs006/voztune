/* Ponte entre as configurações do projeto e o motor de áudio em /js. */
import { synthToDsp, type SynthBend, type SynthNote, type SynthPatch } from '../lib/synth';
import type { NoteEdit, TuneSettings, VoiceRange } from '../lib/types';

/** Nota mais grave acompanhada em cada faixa de voz (Hz). Menor = mais atraso. */
export const RANGE_FMIN: Record<VoiceRange, number> = { grave: 70, media: 100, aguda: 150 };
export const fminOf = (s: { voiceRange?: VoiceRange }) => RANGE_FMIN[s.voiceRange || 'grave'] || 70;

export function allowedNotes(s: TuneSettings): boolean[] {
  if (s.scale === 'custom') {
    return Array.isArray(s.customNotes) && s.customNotes.length === 12 ? s.customNotes.map(Boolean) : new Array(12).fill(true);
  }
  return scaleNotes(s.key, s.scale);
}

/** Escalas maiores: a tônica menor (relativa) fica 9 semitons acima da tônica maior. */
const MAJOR_LIKE = new Set(['major', 'majorPent', 'mixolydian']);

/**
 * Tônica menor que o modo Instant Crush usa para escolher os acordes. Num tom maior
 * vale a relativa menor (Dó maior -> Lá menor), que tem as mesmas notas.
 */
export function harmKeyOf(s: Pick<TuneSettings, 'key' | 'scale'>): number {
  const k = ((s.key % 12) + 12) % 12;
  return MAJOR_LIKE.has(s.scale) ? (k + 9) % 12 : k;
}

export function tunerMessage(s: TuneSettings, bypass: boolean, synth?: SynthPatch | null) {
  return {
    synth: synth ? synth.voice : 0,
    synthPatch: synth ? synthToDsp(synth, s.bpm) : undefined,
    type: 'params',
    retune: s.retune, humanize: s.humanize, mix: s.mix, flex: s.flex,
    transpose: s.transpose, formant: s.formant, octave: s.octave,
    harm: s.harm, harmMode: s.harmMode, harmKey: harmKeyOf(s), dist: s.dist, distStyle: s.distStyle,
    vibDepth: s.vibDepth ?? 0, vibRate: s.vibRate ?? 5.5, vibDelay: s.vibDelay ?? 300,
    allowed: allowedNotes(s), bypass,
  };
}

export function delaySeconds(s: TuneSettings): number {
  const div = DELAY_DIVISIONS[s.delayDiv] || DELAY_DIVISIONS['1/8'];
  return (60 / (s.bpm || 120)) * div.beats;
}

/** Valores que deixam a cadeia de efeitos transparente. */
const NEUTRAL = { hp: 20, body: 0, presence: 0, air: 0, lp: 20000, drive: 0, gate: -80, deess: 0, dblAmount: 0, delayMix: 0, revMix: 0 };

export function applyChain(chain: VocalChain, s: TuneSettings, fxOn: boolean, skipIR = false) {
  const v = fxOn ? s : { ...s, ...NEUTRAL };
  chain.setEQ({ hp: v.hp, body: v.body, presence: v.presence, air: v.air, lp: v.lp });
  chain.setDrive(v.drive);
  chain.setClean({ gate: v.gate ?? -80, deess: v.deess ?? 0 });
  chain.setDoubler({ amount: v.dblAmount, detune: v.dblDetune, width: v.dblWidth });
  chain.setDelay({ time: delaySeconds(s), feedback: v.delayFb, tone: v.delayTone, mix: v.delayMix });
  chain.setReverb(skipIR ? { predelay: v.revPredelay, mix: v.revMix } : { size: v.revSize, damp: v.revDamp, predelay: v.revPredelay, mix: v.revMix });
}

/**
 * Atraso fixo do autotune em amostras (igual ao calculado dentro do worklet).
 * `hq`: modo de alta qualidade (arquivo e exportação), que soma 0,12 s do Signalsmith.
 */
export function tunerLatency(sr: number, fmin = 70, hq = false): number {
  const Tmax = Math.ceil(sr / fmin);
  const lead = 1.5 * Tmax + 4;
  return Math.ceil(lead + Tmax) + 2 + (hq ? 2 * Math.round(0.06 * sr) : 0);
}

const moduleCache = new WeakMap<BaseAudioContext, Promise<void>>();

/** Carrega o worklet a partir da função em js/dsp-worklet.js. */
export function loadWorklet(ctx: BaseAudioContext): Promise<void> {
  let p = moduleCache.get(ctx);
  if (!p) {
    p = (async () => {
      // a biblioteca de pitch shift de alta qualidade vai junto, no mesmo módulo
      let lib = '';
      try {
        lib = (await import('../../../js/vendor/signalsmith-stretch.js?raw')).default + '\n';
      } catch (e) {
        console.warn('YouTune: pitch shift de alta qualidade indisponível, usando o PSOLA', e);
        lib = ''; // sem ela o modo de alta qualidade usa o PSOLA
      }
      const src = lib + '(' + autotuneWorkletSource.toString() + ')();';
      const url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
      try {
        await ctx.audioWorklet.addModule(url);
      } catch (e) {
        // alguns navegadores recusam módulo vindo de blob: tenta o mesmo código como data: URL
        console.warn('YouTune: módulo de áudio via blob recusado, tentando data: URL', e);
        await ctx.audioWorklet.addModule('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
    moduleCache.set(ctx, p);
  }
  return p;
}

/**
 * `hseq`: faixa de acordes do coro já carregada (renderização offline).
 * `hq`: coro e Formant em alta qualidade (Signalsmith), com mais 0,12 s de atraso.
 * `edits`: notas arrastadas no gráfico (o áudio começa no quadro 0 do contexto).
 */
export function makeTuner(ctx: BaseAudioContext, params?: ReturnType<typeof tunerMessage>, fmin = 70,
  hseq?: { notes: SynthNote[]; start: number; pos0: number }, hq = false, edits?: NoteEdit[] | null): AudioWorkletNode {
  const eseq = edits && edits.length ? { edits, start: 0, pos0: 0 } : undefined;
  return new AudioWorkletNode(ctx, 'autotune-processor', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
    channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    processorOptions: { ...(params ? { params } : {}), fmin, ...(hseq ? { hseq } : {}), ...(eseq ? { eseq } : {}), hq },
  });
}

/**
 * Espera o modo de alta qualidade ficar pronto (o WASM carrega em segundo plano).
 * Usado antes de renderizar offline, para o começo da música já sair com ele.
 * Devolve false se não carregou (aí o som sai do PSOLA, com o mesmo atraso).
 */
export function waitHq(node: AudioWorkletNode, ms = 8000): Promise<boolean> {
  return new Promise((resolve) => {
    const t = setTimeout(() => { node.port.onmessage = null; resolve(false); }, ms);
    node.port.onmessage = (e) => {
      if (e.data && e.data.type === 'hqready') { clearTimeout(t); node.port.onmessage = null; resolve(!!e.data.ok); }
    };
  });
}

/** Synth do teclado. `seq` toca a faixa gravada a partir do quadro `start` (renderização offline). */
export function makeMoog(ctx: BaseAudioContext, init?: { patch: SynthPatch; bpm?: number; seq?: { notes: SynthNote[]; bends?: SynthBend[]; start: number; pos0: number } }): AudioWorkletNode {
  // estéreo: o chorus, o eco e o reverb do synth abrem para os lados
  return new AudioWorkletNode(ctx, 'moog-processor', {
    numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
    processorOptions: init ? { patch: { ...synthToDsp(init.patch, init.bpm) }, seq: init.seq } : undefined,
  });
}

export function makeRecorder(ctx: BaseAudioContext): AudioWorkletNode {
  return new AudioWorkletNode(ctx, 'recorder-processor', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
    channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
  });
}

export function supported(): string | null {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC || !('audioWorklet' in AC.prototype)) return 'Este navegador não suporta o processamento de áudio necessário. Use Chrome, Edge ou Firefox atualizados.';
  return null;
}
