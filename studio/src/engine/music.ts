/*
 * Seção Música: player ao vivo e exportação, com o mesmo grafo nos dois.
 *
 *   fonte (velocidade) -> music-processor (tom, grave, agudo, EQ, saturação, compressor, largura, 8D, eco)
 *        -> soma -> music-master (volume + limitador limpo ou estourado) -> saída
 *        \-> envio -> corta-graves 200 Hz -> reverb-processor -/
 *
 * Os processadores ficam em js/dsp-worklet.js. O atraso fixo deles (tom + antecipação do
 * limitador) é descontado na posição mostrada e cortado no arquivo exportado.
 * O player usa um AudioContext próprio, separado do editor de voz.
 */
import { musicMessages, musicTail } from '../lib/music';
import type { MusicSettings } from '../lib/types';
import { loadWorklet } from './dsp';
import { abortError, raceAbort, trackProgress } from './offline';

/** Atraso dos dois processadores juntos, em amostras. */
export function musicLatency(sr: number): number {
  return Math.round(0.12 * sr) + Math.max(1, Math.round(0.005 * sr)) - 1;
}

const revSendGain = (s: MusicSettings, bypass: boolean) => (bypass ? 0 : (s.revMix / 100) * 0.6);

interface Graph {
  main: AudioWorkletNode;
  master: AudioWorkletNode;
  send: GainNode;
  reverb: AudioWorkletNode;
  input: AudioNode;
  output: AudioNode;
}

function buildGraph(ctx: BaseAudioContext, s: MusicSettings, bypass: boolean, pos?: { start: number; pos0: number }): Graph {
  const m = musicMessages(s);
  const stereo = { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' as const, channelInterpretation: 'speakers' as const };
  const main = new AudioWorkletNode(ctx, 'music-processor', { ...stereo, processorOptions: { params: m.main, bypass, ...(pos ? { pos } : {}) } });
  const master = new AudioWorkletNode(ctx, 'music-master', { ...stereo, processorOptions: { params: m.master, bypass } });
  const sum = ctx.createGain();
  const send = ctx.createGain();
  send.gain.value = revSendGain(s, bypass);
  // o reverb do grave embola a música: só entra no reverb o que está acima de 200 Hz
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 200;
  hp.Q.value = 0.707;
  const reverb = new AudioWorkletNode(ctx, 'reverb-processor', stereo);
  reverb.parameters.get('size')!.value = s.revSize;
  reverb.parameters.get('damp')!.value = 45;
  main.connect(sum);
  main.connect(send);
  send.connect(hp);
  hp.connect(reverb);
  reverb.connect(sum);
  sum.connect(master);
  return { main, master, send, reverb, input: main, output: master };
}

/** Espera o tom (Signalsmith) do music-processor ficar pronto. */
function waitReady(node: AudioWorkletNode, ms = 8000): Promise<boolean> {
  return new Promise((resolve) => {
    const t = setTimeout(() => { node.port.onmessage = null; resolve(false); }, ms);
    node.port.onmessage = (e) => {
      if (e.data && e.data.type === 'ready') { clearTimeout(t); node.port.onmessage = null; resolve(!!e.data.ok); }
    };
  });
}

// ------------------------------------------------------------------ player ao vivo
class MusicPlayer {
  ctx: AudioContext | null = null;
  private g: Graph | null = null;
  private out: GainNode | null = null;
  analyser: AnalyserNode | null = null;
  private src: AudioBufferSourceNode | null = null;
  buffer: AudioBuffer | null = null;
  private s: MusicSettings | null = null;
  playing = false;
  loop = false;
  comparing = false;
  private offset = 0;        // posição na música (s do arquivo) quando a fonte começou
  private t0 = 0;            // ctx.currentTime em que a fonte começou
  private rate = 1;          // velocidade da fonte que está tocando
  private token = 0;
  private listeners = new Set<() => void>();
  private levelBuf: Float32Array | null = null;
  pitchOk = true;            // false: o tom não carregou (o som sai sem mudar o tom)

  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.listeners.forEach((l) => l()); }

  get duration() { return this.buffer ? this.buffer.duration : 0; }

  /** Prepara o player para uma música (cria o contexto na taxa do arquivo, se preciso). */
  async load(buffer: AudioBuffer, s: MusicSettings) {
    this.stop();
    this.buffer = buffer;
    this.s = s;
    this.offset = 0;
    if (this.ctx && this.ctx.sampleRate !== buffer.sampleRate) { await this.dispose(); }
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      let ctx: AudioContext;
      try { ctx = new AC({ latencyHint: 'playback', sampleRate: buffer.sampleRate }); } catch { ctx = new AC({ latencyHint: 'playback' }); }
      this.ctx = ctx;
      try {
        await loadWorklet(ctx);
      } catch (e) {
        this.ctx = null;
        void ctx.close();
        throw e;
      }
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 8192;
      this.analyser.smoothingTimeConstant = 0.75;
      this.out = ctx.createGain();
      this.analyser.connect(this.out);
      this.out.connect(ctx.destination);
    }
    this.buildGraph();
    this.emit();
  }

  private buildGraph() {
    const ctx = this.ctx!, s = this.s!;
    if (this.g) { try { this.g.output.disconnect(); this.g.input.disconnect(); } catch { /* já desligado */ } }
    this.g = buildGraph(ctx, s, this.comparing);
    this.g.output.connect(this.analyser!);
    this.pitchOk = true;
    const main = this.g.main;
    void waitReady(main).then((ok) => { if (this.g && this.g.main === main) { this.pitchOk = ok; this.emit(); } });
  }

  /** Volume de escuta (prefs.volume); não muda o arquivo exportado. */
  setVolume(db: number) {
    if (!this.out || !this.ctx) return;
    this.out.gain.setTargetAtTime(db <= -40 ? 0 : Math.pow(10, db / 20), this.ctx.currentTime, 0.02);
  }

  setParams(s: MusicSettings) {
    const prev = this.s;
    this.s = s;
    if (!this.g || !this.ctx) return;
    const m = musicMessages(s);
    this.g.main.port.postMessage(m.main);
    this.g.master.port.postMessage(m.master);
    this.g.send.gain.setTargetAtTime(revSendGain(s, this.comparing), this.ctx.currentTime, 0.03);
    this.g.reverb.parameters.get('size')!.setTargetAtTime(s.revSize, this.ctx.currentTime, 0.05);
    if (!this.comparing && prev && prev.speed !== s.speed) this.setRate(s.speed);
  }

  /** Posição na música (s do arquivo), descontando o atraso dos efeitos. */
  position(): number {
    if (!this.playing || !this.ctx || !this.buffer) return this.offset;
    const lat = musicLatency(this.ctx.sampleRate) / this.ctx.sampleRate;
    const el = Math.max(0, this.ctx.currentTime - this.t0 - lat);
    let p = this.offset + el * this.rate;
    const d = this.buffer.duration;
    if (this.loop) p = ((p % d) + d) % d;
    return Math.min(p, d);
  }

  private rawPos(): number {
    if (!this.playing || !this.ctx || !this.buffer) return this.offset;
    const p = this.offset + (this.ctx.currentTime - this.t0) * this.rate;
    const d = this.buffer.duration;
    return this.loop ? ((p % d) + d) % d : Math.min(p, d);
  }

  private currentRate() { return this.comparing ? 1 : (this.s ? this.s.speed : 1); }

  private startSource(at: number) {
    const ctx = this.ctx!, buf = this.buffer!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = this.loop;
    this.rate = this.currentRate();
    src.playbackRate.value = this.rate;
    src.connect(this.g!.input);
    const when = ctx.currentTime + 0.03;
    src.start(when, Math.max(0, Math.min(at, buf.duration - 1e-3)));
    // 8D: a posição do giro segue a hora da música na saída (igual à exportação)
    this.g!.main.port.postMessage({ type: 'pos', start: Math.round(when * ctx.sampleRate), pos0: at / this.rate });
    const tok = ++this.token;
    src.onended = () => {
      if (tok !== this.token) return;
      this.playing = false;
      this.offset = 0;
      this.src = null;
      this.emit();
    };
    this.src = src;
    this.offset = at;
    this.t0 = when;
  }

  private stopSource() {
    this.token++;
    if (this.src) { try { this.src.stop(); } catch { /* já parou */ } this.src.disconnect(); this.src = null; }
  }

  async play() {
    if (!this.ctx || !this.buffer || !this.g) return;
    if (this.ctx.state !== 'running') await this.ctx.resume();
    if (this.playing) return;
    if (this.offset >= this.buffer.duration - 0.05) this.offset = 0;
    this.startSource(this.offset);
    this.playing = true;
    this.emit();
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.position();
    this.stopSource();
    this.playing = false;
    this.emit();
  }

  toggle() { if (this.playing) this.pause(); else void this.play(); }

  seek(t: number) {
    if (!this.buffer) return;
    const p = Math.max(0, Math.min(t, this.buffer.duration));
    if (this.playing) { this.stopSource(); this.startSource(p); } else this.offset = p;
    this.emit();
  }

  setLoop(on: boolean) {
    this.loop = on;
    if (this.src) this.src.loop = on;
    this.emit();
  }

  /** Muda a velocidade tocando, sem pular na música. */
  private setRate(r: number) {
    if (!this.playing || !this.src || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.offset = this.rawPos();
    this.t0 = now;
    this.rate = r;
    this.src.playbackRate.setValueAtTime(r, now);
    this.g!.main.port.postMessage({ type: 'pos', start: Math.round(now * this.ctx.sampleRate), pos0: this.offset / r });
  }

  /** Original (sem efeitos, velocidade normal) x processado. */
  setCompare(on: boolean) {
    if (on === this.comparing) return;
    this.comparing = on;
    if (this.g && this.ctx) {
      this.g.main.port.postMessage({ type: 'bypass', on });
      this.g.master.port.postMessage({ type: 'bypass', on });
      if (this.s) this.g.send.gain.setTargetAtTime(revSendGain(this.s, on), this.ctx.currentTime, 0.03);
      this.setRate(this.currentRate());
    }
    this.emit();
  }

  stop() {
    this.stopSource();
    this.playing = false;
    this.offset = 0;
    this.emit();
  }

  /** Sai da página: para e deixa o contexto suspenso (não gasta processador). */
  async leave() {
    this.stop();
    this.comparing = false;
    if (this.g) { try { this.g.output.disconnect(); this.g.input.disconnect(); } catch { /* já desligado */ } this.g = null; }
    this.buffer = null;
    if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend().catch(() => undefined);
    this.emit();
  }

  private async dispose() {
    const ctx = this.ctx;
    this.ctx = null; this.g = null; this.analyser = null; this.out = null;
    if (ctx) await ctx.close().catch(() => undefined);
  }

  /** Pico da saída (dBFS), para o medidor. */
  outputLevel(): number {
    if (!this.analyser || !this.playing) return -Infinity;
    if (!this.levelBuf || this.levelBuf.length !== this.analyser.fftSize) this.levelBuf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(this.levelBuf);
    let p = 0;
    for (let i = 0; i < this.levelBuf.length; i++) { const v = Math.abs(this.levelBuf[i]); if (v > p) p = v; }
    return p > 0 ? 20 * Math.log10(p) : -Infinity;
  }
}

export const musicPlayer = new MusicPlayer();

// ------------------------------------------------------------------ exportação
export interface MusicRenderOptions {
  tail: boolean;            // deixar o eco e o reverb terminarem
  onProgress?: (f: number) => void;
  signal?: AbortSignal;
}

export async function renderMusic(buffer: AudioBuffer, s: MusicSettings, o: MusicRenderOptions) {
  const sr = buffer.sampleRate;
  const lat = musicLatency(sr);
  const body = Math.ceil(buffer.length / s.speed);
  const tail = Math.round((o.tail ? musicTail(s) : 0.05) * sr);
  const frames = body + tail + lat;
  const ctx = new OfflineAudioContext(2, frames, sr);
  await raceAbort(loadWorklet(ctx), o.signal);
  const g = buildGraph(ctx, s, false, { start: 0, pos0: 0 });
  const ready = waitReady(g.main);
  g.output.connect(ctx.destination);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = s.speed;
  src.connect(g.input);
  src.start(0);
  trackProgress(ctx, frames, sr, o);
  const ok = await raceAbort(ready, o.signal);
  if (!ok && Math.abs(musicMessages(s).main.semis) > 1e-6) {
    throw new Error('A mudança de tom não carregou neste navegador. Para exportar, deixe o Tom em 0 e desligue "Manter o tom".');
  }
  if (o.signal?.aborted) throw abortError();
  const out = await raceAbort(ctx.startRendering(), o.signal);
  o.onProgress?.(1);
  // tira o atraso fixo dos efeitos do começo (visão sobre o buffer renderizado: sem copiar o áudio)
  const L = out.getChannelData(0).subarray(lat, lat + body + tail);
  const R = out.getChannelData(1).subarray(lat, lat + body + tail);
  return { L, R, sampleRate: sr };
}
