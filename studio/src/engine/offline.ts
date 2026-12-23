/*
 * Processamento fora de tempo real (OfflineAudioContext):
 *  - analyzePitch: passa o áudio pelo autotune e coleta a nota cantada e a nota
 *    corrigida ao longo do arquivo inteiro (para o gráfico do editor e para detectar o tom);
 *  - renderMix: gera o arquivo final com autotune + efeitos para exportar.
 */
import { synthTail, type SynthBend, type SynthNote, type SynthPatch } from '../lib/synth';
import type { NoteEdit, TuneSettings } from '../lib/types';
import { applyChain, fminOf, loadWorklet, makeMoog, makeTuner, tunerLatency, tunerMessage, waitHq } from './dsp';

export interface PitchCurve {
  hop: number;            // s entre pontos
  t0: number;             // tempo do primeiro ponto
  inp: Float32Array;      // MIDI cantado (NaN = sem voz)
  out: Float32Array;      // MIDI depois da correção
  auto: Float32Array;     // nota que a escala escolhe, sem as notas editadas (NaN = sem voz)
  min: number;            // faixa útil para o gráfico
  max: number;
}

const BLOCK = 128 * 4;    // o worklet relata o pitch a cada 4 blocos

function monoBuffer(ctx: BaseAudioContext, src: AudioBuffer): AudioBuffer {
  if (src.numberOfChannels === 1) return src;
  const out = ctx.createBuffer(1, src.length, src.sampleRate);
  const o = out.getChannelData(0);
  const n = src.numberOfChannels;
  for (let c = 0; c < n; c++) {
    const d = src.getChannelData(c);
    for (let i = 0; i < d.length; i++) o[i] += d[i] / n;
  }
  return out;
}

export async function analyzePitch(buffer: AudioBuffer, s: TuneSettings, edits?: NoteEdit[] | null): Promise<PitchCurve> {
  const sr = buffer.sampleRate;
  const lat = tunerLatency(sr, fminOf(s));
  const frames = buffer.length + lat + BLOCK * 2;
  const ctx = new OfflineAudioContext(1, frames, sr);
  await loadWorklet(ctx);
  const tuner = makeTuner(ctx, tunerMessage(s, false), fminOf(s), undefined, false, edits);
  const msgs: { voiced: boolean; midiIn: number; midiOut: number; auto: number; c: number }[] = [];
  tuner.port.onmessage = (e) => { if (e.data && e.data.type === 'pitch') msgs.push(e.data); };
  const src = ctx.createBufferSource();
  src.buffer = monoBuffer(ctx, buffer);
  src.connect(tuner);
  tuner.connect(ctx.destination);
  src.start(0);
  await ctx.startRendering();
  // as mensagens chegam depois do fim da renderização: espera estabilizar
  const expected = Math.floor(frames / 128 / 4) - 1;
  for (let i = 0, last = -1; i < 60 && msgs.length < expected; i++) {
    if (msgs.length === last && i > 4) break;
    last = msgs.length;
    await new Promise((r) => setTimeout(r, 50));
  }
  tuner.port.onmessage = null;
  const n = msgs.length;
  const inp = new Float32Array(n), out = new Float32Array(n), auto = new Float32Array(n);
  const vals: number[] = [];
  for (let i = 0; i < n; i++) {
    const m = msgs[i];
    inp[i] = m.voiced ? m.midiIn : NaN;
    out[i] = m.voiced ? m.midiOut : NaN;
    auto[i] = m.voiced && m.auto >= 0 ? m.auto : NaN;
    if (m.voiced) vals.push(m.midiIn, m.midiOut);
  }
  // faixa do gráfico: ignora pontos isolados (1% de cada ponta)
  vals.sort((a, b) => a - b);
  const min = vals.length ? vals[Math.floor(vals.length * 0.01)] : Infinity;
  const max = vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.99))] : -Infinity;
  // o ponto k corresponde à amostra analisada (c), um pouco antes do fim do bloco k
  const lead = 1.5 * Math.ceil(sr / fminOf(s)) + 4;
  const t0 = n && typeof msgs[0].c === 'number' ? msgs[0].c / sr : (BLOCK - lead + 64) / sr;
  return { hop: BLOCK / sr, t0, inp, out, auto, min, max };
}

/** Tons mais prováveis da voz do arquivo (do melhor para o pior), ou null com pouca voz. */
export function keysFromCurve(c: PitchCurve): RankedKey[] | null {
  const { hist, seconds } = voiceHist(c.inp, c.hop);
  if (seconds < 1.5) return null;
  const r = rankKeys(hist);
  return r.length ? r : null;
}

export interface RenderOptions {
  autotune: boolean;
  fx: boolean;
  tail: number;           // s extras para a cauda do eco/reverb
  beat?: { buffer: AudioBuffer; db: number } | null; // instrumental junto (mixagem pronta)
  synth?: SynthPatch | null;  // synth que segue a voz (usa synth.voice)
  synthNotes?: SynthNote[] | null; // faixa do teclado (volume synth.keys)
  synthBends?: SynthBend[] | null; // pitch bend gravado junto com a faixa
  harmNotes?: SynthNote[] | null;  // acordes do coro (harmonizador no modo Teclado)
  noteEdits?: NoteEdit[] | null;   // notas arrastadas no gráfico
  onProgress?: (f: number) => void;
  signal?: AbortSignal;   // cancela a renderização (erro com name 'AbortError')
}

export function abortError(): Error {
  const e = new Error('Exportação cancelada.');
  e.name = 'AbortError';
  return e;
}

/** Espera `p`, mas desiste na hora se o sinal for cancelado. */
export function raceAbort<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    p.then((v) => { signal.removeEventListener('abort', onAbort); resolve(v); },
      (e) => { signal.removeEventListener('abort', onAbort); reject(e); });
  });
}

/**
 * Pausa a renderização em alguns pontos para avisar o progresso e, se o sinal for cancelado,
 * deixa o contexto parado ali (não renderiza mais nada e é descartado).
 */
export function trackProgress(ctx: OfflineAudioContext, frames: number, sr: number, o: { onProgress?: (f: number) => void; signal?: AbortSignal }) {
  if (!o.onProgress && !o.signal) return;
  const dur = frames / sr;
  const steps = Math.min(40, Math.max(4, Math.floor(dur)));
  // suspend() num contexto offline não existe em navegadores antigos (Firefox antes da versão 128):
  // sem ele a barra só pula para 100% no fim e cancelar só descarta o resultado
  if (typeof ctx.suspend !== 'function') return;
  for (let i = 1; i < steps; i++) {
    const t = Math.round(((dur * i) / steps) * sr / 128) * 128 / sr;
    ctx.suspend(t).then(() => {
      if (o.signal?.aborted) return;
      o.onProgress?.(i / steps);
      return ctx.resume();
    }).catch((e) => console.warn('YouTune: aviso de progresso da exportação falhou', e));
  }
}

export async function renderMix(buffer: AudioBuffer, s: TuneSettings, o: RenderOptions) {
  const sr = buffer.sampleRate;
  // exportação em alta qualidade (coro e Formant pelo Signalsmith)
  const lat = tunerLatency(sr, fminOf(s), true);
  const tail = Math.round(o.tail * sr);
  // com beat, o arquivo vai até o fim do beat (ou da voz, se ela for mais longa)
  let body = o.beat ? Math.max(buffer.length, Math.round(o.beat.buffer.duration * sr) - tail) : buffer.length;
  const track = o.synth && o.synthNotes && o.synthNotes.length && o.synth.keys > 0 ? o.synthNotes : null;
  if (track && o.synth) {
    // a faixa do synth também pode passar do fim da voz: vai até a última nota soltar
    const end = Math.max(...track.map((n) => n.t + n.d)) + synthTail(o.synth, s.bpm);
    body = Math.max(body, Math.round(end * sr) - tail);
  }
  const frames = body + tail + lat;
  const ctx = new OfflineAudioContext(2, frames, sr);
  await raceAbort(loadWorklet(ctx), o.signal);
  const chords = s.harmMode === 3 && o.harmNotes && o.harmNotes.length ? o.harmNotes : null;
  const tuner = makeTuner(ctx, tunerMessage(s, !o.autotune, o.synth), fminOf(s), chords ? { notes: chords, start: 0, pos0: 0 } : undefined, true, o.noteEdits);
  const hqReady = waitHq(tuner);
  const chain = new VocalChain(ctx);
  applyChain(chain, s, o.fx);
  chain.setOutput(0);
  const src = ctx.createBufferSource();
  src.buffer = monoBuffer(ctx, buffer);
  src.connect(tuner);
  tuner.connect(chain.input);
  chain.out.connect(ctx.destination);
  src.start(0);
  if (o.beat) {
    // o beat entra atrasado igual à voz (o atraso do autotune é cortado no fim)
    const b = ctx.createBufferSource();
    b.buffer = o.beat.buffer;
    const g = ctx.createGain();
    g.gain.value = Math.pow(10, o.beat.db / 20);
    b.connect(g);
    g.connect(ctx.destination);
    b.start(lat / sr);
  }
  if (track && o.synth) {
    // a faixa começa no mesmo atraso da voz (cortado no fim)
    const m = makeMoog(ctx, { patch: o.synth, bpm: s.bpm, seq: { notes: track, bends: o.synthBends || [], start: lat, pos0: 0 } });
    m.connect(ctx.destination);
  }

  trackProgress(ctx, frames, sr, o);
  await raceAbort(hqReady, o.signal);
  const out = await raceAbort(ctx.startRendering(), o.signal);
  o.onProgress?.(1);
  // remove o atraso fixo do autotune do começo (visão sobre o buffer renderizado: sem copiar o áudio)
  const L = out.getChannelData(0).subarray(lat, lat + body + tail);
  const R = out.getChannelData(1).subarray(lat, lat + body + tail);
  {
    // voz + synth + beat pode passar de 0 dBFS: abaixa tudo junto até caber (pico em −0,3 dB).
    // Só mexe quando passaria do limite; abaixo disso o volume fica como está.
    let pk = 0;
    for (let i = 0; i < L.length; i++) { const a = Math.abs(L[i]), b = Math.abs(R[i]); if (a > pk) pk = a; if (b > pk) pk = b; }
    const lim = Math.pow(10, -0.3 / 20);
    if (pk > lim) { const g = lim / pk; for (let i = 0; i < L.length; i++) { L[i] *= g; R[i] *= g; } }
  }
  return { L, R, sampleRate: sr };
}

/** Só o synth: transforma as notas tocadas em áudio estéreo (página Synths). */
export async function renderSynth(patch: SynthPatch, bpm: number, notes: SynthNote[], bends: SynthBend[], sr = 44100) {
  const end = Math.max(...notes.map((n) => n.t + n.d)) + synthTail(patch, bpm) + 0.1;
  const ctx = new OfflineAudioContext(2, Math.ceil(end * sr), sr);
  await loadWorklet(ctx);
  makeMoog(ctx, { patch, bpm, seq: { notes, bends, start: 0, pos0: 0 } }).connect(ctx.destination);
  const out = await ctx.startRendering();
  const L = out.getChannelData(0), R = out.getChannelData(1);
  let pk = 0;
  for (let i = 0; i < L.length; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
  const lim = Math.pow(10, -0.3 / 20);
  if (pk > lim) for (let i = 0; i < L.length; i++) { L[i] *= lim / pk; R[i] *= lim / pk; }
  return { L, R, sampleRate: sr };
}
