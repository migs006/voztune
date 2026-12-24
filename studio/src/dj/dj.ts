/*
 * Mesa de DJ: estado dos decks e do mixer e o caminho do som.
 *
 *   deck -> trim -> EQ (grave, médio, agudo) -> filtro -> fader do canal -> crossfader -\
 *             \-> pads Eco e Reverb ------------------------------------------------------> master -> limitador
 *                        depois do fader \-> Beat FX (delay, eco, reverb, flanger) -------/            |-> gravador
 *
 * Quem lê a música (cue, loop, velocidade, scratch, sincronia) é o js/dj-worklet.js.
 * A mesa usa um AudioContext próprio, separado do editor de voz e da seção Música.
 */
import { engine } from '../engine/engine';
import { loadWorklet, supported } from '../engine/dsp';
import { loadBuffer, mixdown } from '../lib/media';
import type { AudioItem, DjTrack } from '../lib/types';
import { clamp } from '../lib/util';
import { actions, getState } from '../store/store';
import { STEM_MAX_MIN, isolate, stems, weakDevice, type Voice } from './stems';
import { DEMOS, SAMPLES, demoTrack } from './sounds';

export type DeckId = 0 | 1;
export type FxType = 'delay' | 'echo' | 'reverb' | 'flanger';
/** O que o deck toca: a música inteira, só a voz ou só o instrumental. */
export type Part = 'full' | 'voice' | 'inst';
export type PadMode = 'hot' | 'fx' | 'jump' | 'sampler';
export type PadFx = 'roll' | 'rev' | 'brake' | 'echo' | 'reverb';
export const TEMPO_RANGES = [6, 10, 16, 50];
export const FX_BEATS = [0.25, 0.5, 0.75, 1, 2, 4];
export const PAD_FX: { name: string; kind: PadFx; beats?: number }[] = [
  { name: 'Repetir ½', kind: 'roll', beats: 0.5 }, { name: 'Repetir ¼', kind: 'roll', beats: 0.25 },
  { name: 'Repetir ⅛', kind: 'roll', beats: 0.125 }, { name: 'Ao contrário', kind: 'rev' },
  { name: 'Eco', kind: 'echo' }, { name: 'Reverb', kind: 'reverb' }, { name: 'Freio', kind: 'brake' }, { name: 'Repetir 1', kind: 'roll', beats: 1 },
];
export const PAD_JUMPS = [-1, -4, -8, -16, 1, 4, 8, 16];
export const PADS = 8;
/** Na aba Sons são três fileiras: 8 sons prontos e 4 da pessoa. */
export const SOUNDS = SAMPLES.length + 4;
const MAX_MIN = 20;                         // minutos: a música inteira fica na memória
export const SPIN = 1.8;                    // s de música por volta do disco (33 1/3 rpm)
const PEAK_RATE = 150;                      // picos por segundo do gráfico
const REC_MAX = 30 * 60;                    // s: limite da gravação (~320 MB)

export interface Peaks { amp: Uint8Array; low: Uint8Array; rate: number }
export interface Deck {
  id: string | null;                        // áudio da Biblioteca ou 'demo:…'
  name: string;
  loading: string | null;
  duration: number;
  peaks: Peaks | null;
  track: DjTrack;
  playing: boolean;
  preview: boolean;                         // CUE apertado, tocando só enquanto segura
  hand: boolean;                            // mão no disco
  p: number; f: number; v: number;          // última posição recebida (s), quadro e velocidade
  tempo: number;                            // % (0 = velocidade original)
  range: number;
  keylock: boolean;
  sync: boolean;
  loop: { a: number; b: number } | null;
  loopIn: number | null;
  pads: PadMode;
  trim: number; hi: number; mid: number; low: number; cfx: number; fader: number;
  cut: boolean;                             // volume cortado pelo botão Cortar (o fader volta para onde estava)
  jogBpm: boolean;                          // o disco muda o BPM em vez de mexer a música
  stem: boolean;                            // a voz já está separada e carregada no motor
  part: Part;
  from: number | null;                      // último hot cue apertado (para mostrar na onda)
}

const newTrack = (): DjTrack => ({ bpm: 0, off: 0, cue: 0, hot: Array(8).fill(null) });
const newDeck = (): Deck => ({
  id: null, name: '', loading: null, duration: 0, peaks: null, track: newTrack(),
  playing: false, preview: false, hand: false, p: 0, f: 0, v: 0,
  tempo: 0, range: 10, keylock: true, sync: false, loop: null, loopIn: null, pads: 'hot',
  trim: 0, hi: 0, mid: 0, low: 0, cfx: 0, fader: 100, cut: false, jogBpm: false, stem: false, part: 'full', from: null,
});

const db = (v: number) => Math.pow(10, v / 20);
/** No mínimo, o botão do EQ corta a faixa de vez. */
export const EQ_MIN = -26;

interface Strip {
  trim: GainNode; low: BiquadFilterNode; mid: BiquadFilterNode; hi: BiquadFilterNode; swap: BiquadFilterNode;
  lp: BiquadFilterNode; hp: BiquadFilterNode; meter: AnalyserNode; fader: GainNode; xf: GainNode;
  fx: GainNode; padEcho: GainNode; padRev: GainNode; echo: DelayNode;
}

/** Gráfico da música: volume e grave a cada 1/150 s. */
function makePeaks(x: Float32Array, sr: number): Peaks {
  const n = Math.ceil((x.length / sr) * PEAK_RATE), amp = new Uint8Array(n), low = new Uint8Array(n);
  const a = 1 - Math.exp((-2 * Math.PI * 160) / sr);
  let z = 0, top = 1e-4;
  const fa = new Float32Array(n), fl = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    let p = 0, q = 0;
    for (let i = Math.floor((k * sr) / PEAK_RATE), e = Math.min(x.length, Math.floor(((k + 1) * sr) / PEAK_RATE)); i < e; i++) {
      const v = x[i]; z += (v - z) * a;
      if (v > p) p = v; else if (-v > p) p = -v;
      if (z > q) q = z; else if (-z > q) q = -z;
    }
    fa[k] = p; fl[k] = q;
    if (p > top) top = p;
  }
  for (let k = 0; k < n; k++) { amp[k] = Math.round((255 * fa[k]) / top); low[k] = Math.min(255, Math.round((255 * fl[k]) / top)); }
  return { amp, low, rate: PEAK_RATE };
}

class Dj {
  ctx: AudioContext | null = null;
  private initP: Promise<void> | null = null;
  private decksNode: AudioWorkletNode | null = null;
  private strips: Strip[] = [];
  private sum: GainNode | null = null;
  private master: GainNode | null = null;
  private meterOut: AnalyserNode | null = null;
  private fxNodes: { in: GainNode; delay: DelayNode; fb: GainNode; tone: BiquadFilterNode; dOut: GainNode; rev: AudioWorkletNode; rOut: GainNode; fl: DelayNode; flFb: GainNode; flOut: GainNode; lfo: OscillatorNode } | null = null;
  private recNode: AudioWorkletNode | null = null;
  private sounds = new Map<string, Promise<{ buf: AudioBuffer; g: number }>>();   // sons prontos para tocar
  private voices = new Map<number, { src: AudioBufferSourceNode; g: GainNode }>();
  private meterBuf = new Float32Array(1024);

  decks: [Deck, Deck] = [newDeck(), newDeck()];
  x = 0;                                    // crossfader −100 (deck 1) .. 100 (deck 2)
  masterVol = 0;                            // dB
  quantize = true;
  smartCfx = false;                         // o filtro traz eco junto
  mic: { on: boolean; vol: number } = { on: false, vol: 0 };
  private micStream: MediaStream | null = null;
  private micGain: GainNode | null = null;
  smart = false;                            // smart fader: troca o grave junto com o crossfader
  fx: { type: FxType; beats: number; depth: number; target: 'both' | '0' | '1'; on: boolean } = { type: 'echo', beats: 0.5, depth: 50, target: 'both', on: false };
  held = [new Set<string>(), new Set<string>()];   // efeitos dos pads apertados
  rec: { t0: number; chunks: Int16Array[]; n: number; peak: number[]; saving: boolean } | null = null;

  private version = 0;
  private listeners = new Set<() => void>();
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = () => this.version;
  private emit() { this.version++; this.listeners.forEach((l) => l()); }

  // ---------------------------------------------------------------- som
  init(): Promise<void> {
    if (this.initP) return this.initP;
    const err = supported();
    if (err) return Promise.reject(new Error(err));
    const p = this.build();
    this.initP = p;
    p.catch(() => { if (this.initP === p) this.initP = null; });
    return p;
  }

  private async build() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    try {
      await loadWorklet(ctx);
      const url = URL.createObjectURL(new Blob(['(' + djWorkletSource.toString() + ')();'], { type: 'application/javascript' }));
      try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    } catch (e) { void ctx.close(); throw e; }
    this.ctx = ctx;
    const G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const F = (type: BiquadFilterType, f: number, q = 0.707) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const stereo: AudioWorkletNodeOptions = { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' };

    this.sum = G(0.8);
    this.master = G();
    const limit = new AudioWorkletNode(ctx, 'music-master', { ...stereo, processorOptions: { params: { volume: 0, loud: 'limit' } } });
    this.meterOut = ctx.createAnalyser(); this.meterOut.fftSize = 1024;
    this.sum.connect(this.master).connect(limit).connect(this.meterOut).connect(ctx.destination);
    this.recNode = new AudioWorkletNode(ctx, 'dj-recorder', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
    limit.connect(this.recNode).connect(ctx.destination);
    this.recNode.port.onmessage = (e) => this.onRec(e.data);

    const reverb = (size: number) => { const r = new AudioWorkletNode(ctx, 'reverb-processor', stereo); r.parameters.get('size')!.value = size; r.parameters.get('damp')!.value = 40; return r; };
    // Beat FX: um de cada, só o escolhido recebe som
    const fin = G(), delay = ctx.createDelay(8), fb = G(0.5), tone = F('lowpass', 5000), dOut = G(0), rev = reverb(3.2), rOut = G(0);
    const fl = ctx.createDelay(0.05), flFb = G(0.6), flOut = G(0), lfo = ctx.createOscillator(), lfoG = G(0.0024);
    fl.delayTime.value = 0.003;
    fin.connect(delay); delay.connect(tone); tone.connect(fb); fb.connect(delay); tone.connect(dOut).connect(this.sum);
    fin.connect(F('highpass', 180)).connect(rev).connect(rOut).connect(this.sum);
    fin.connect(fl); fl.connect(flFb).connect(fl); fl.connect(flOut).connect(this.sum);
    lfo.connect(lfoG).connect(fl.delayTime); lfo.start();
    this.fxNodes = { in: fin, delay, fb, tone, dOut, rev, rOut, fl, flFb, flOut, lfo };
    const padReverb = reverb(2.6), padHp = F('highpass', 200);
    padHp.connect(padReverb).connect(this.sum);

    this.decksNode = new AudioWorkletNode(ctx, 'dj-decks', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 2] });
    this.decksNode.port.onmessage = (e) => this.onPos(e.data);
    for (let i = 0; i < 2; i++) {
      const s: Strip = {
        trim: G(), low: F('lowshelf', 220), mid: F('peaking', 1000, 0.6), hi: F('highshelf', 3500), swap: F('lowshelf', 220),
        lp: F('lowpass', 20000, 1.1), hp: F('highpass', 10, 1.1), meter: ctx.createAnalyser(), fader: G(), xf: G(),
        fx: G(0), padEcho: G(0), padRev: G(0), echo: ctx.createDelay(4),
      };
      s.meter.fftSize = 1024;
      this.decksNode.connect(s.trim, i);
      s.trim.connect(s.low).connect(s.mid).connect(s.hi).connect(s.swap).connect(s.lp).connect(s.hp).connect(s.fader).connect(s.xf).connect(this.sum);
      s.hp.connect(s.meter);
      s.xf.connect(s.fx).connect(fin);
      // o eco do pad continua sozinho depois que o pad solta
      const eFb = G(0.6), eTone = F('lowpass', 4000);
      s.xf.connect(s.padEcho).connect(s.echo); s.echo.connect(eTone).connect(eFb).connect(s.echo); eTone.connect(this.sum);
      s.xf.connect(s.padRev).connect(padHp);
      this.strips.push(s);
    }
    this.pushMixer();
    this.pushFx();
  }

  private post(d: DeckId, type: string, x: object = {}) { this.decksNode?.port.postMessage({ d, type, ...x }); }
  private ramp(p: AudioParam, v: number, tc = 0.012) { if (this.ctx) p.setTargetAtTime(v, this.ctx.currentTime, tc); }

  private onPos(m: { f: number; d: { p: number; on: boolean; end: boolean; hand: boolean; v: number }[] }) {
    let changed = false;
    m.d.forEach((r, i) => {
      const k = this.decks[i];
      if (k.loading) return;
      k.p = r.p; k.f = m.f; k.v = r.v; k.hand = r.hand;
      if (r.end && k.playing) { k.playing = false; k.preview = false; changed = true; }
    });
    if (changed) this.emit();
  }

  /** Posição do deck agora (s). */
  pos(d: DeckId): number {
    const k = this.decks[d];
    if (!this.ctx || !k.v) return k.p;
    let p = k.p + clamp(this.ctx.currentTime - k.f / this.ctx.sampleRate, 0, 0.25) * k.v;
    if (k.loop && k.p < k.loop.b && p >= k.loop.b) p -= k.loop.b - k.loop.a;
    return clamp(p, 0, k.duration);
  }
  /** BPM que está saindo, já com a velocidade. */
  bpm(d: DeckId) { const k = this.decks[d]; return k.track.bpm * (1 + k.tempo / 100); }

  private level(a: AnalyserNode | null): number {
    if (!a) return 0;
    a.getFloatTimeDomainData(this.meterBuf);
    let p = 0;
    for (let i = 0; i < this.meterBuf.length; i++) { const v = Math.abs(this.meterBuf[i]); if (v > p) p = v; }
    return p;
  }
  deckLevel(d: DeckId) { return this.level(this.strips[d]?.meter || null); }
  masterLevel() { return this.level(this.meterOut); }

  // ---------------------------------------------------------------- carregar
  async load(d: DeckId, id: string) {
    const k = this.decks[d];
    if (k.playing) throw new Error(`Pause o deck ${d + 1} antes de trocar a música.`);
    if (k.loading) return;
    const demo = DEMOS.find((x) => x.id === id);
    const item: AudioItem | undefined = getState().data.audio.find((a) => a.id === id);
    if (!demo && !item) throw new Error('Essa música não está mais na Biblioteca.');
    if (item && item.duration > MAX_MIN * 60) throw new Error(`"${item.name}" tem mais de ${MAX_MIN} minutos, e a mesa guarda a música inteira na memória. Use uma música mais curta.`);
    k.loading = demo ? demo.name : item!.name;
    this.emit();
    try {
      await this.init();
      let L: Float32Array, R: Float32Array, sr: number, track: DjTrack | undefined, mono: Float32Array;
      if (demo) {
        sr = 44100;
        await new Promise((r) => setTimeout(r, 30));      // deixa o "Lendo…" aparecer
        ({ L, R } = demoTrack(demo, sr));
        mono = L.map((v, i) => (v + R[i]) / 2);
        track = { ...newTrack(), bpm: demo.bpm };
      } else {
        const buf = await loadBuffer(item!.id);
        sr = buf.sampleRate;
        mono = mixdown(buf);
        L = buf.getChannelData(0).slice();
        R = buf.numberOfChannels > 1 ? buf.getChannelData(1).slice() : L.slice();
        track = getState().data.audio.find((a) => a.id === id)?.dj;
        if (!track) {
          await new Promise((r) => setTimeout(r, 30));
          const g = detectGrid(mono, sr);
          track = { ...newTrack(), bpm: g ? g.bpm : 0, off: g ? g.offset : 0 };
          actions.setAudioDj(id, track);
        }
      }
      const hot = newTrack().hot.map((_, i) => (typeof track!.hot?.[i] === 'number' ? track!.hot[i] : null));
      Object.assign(k, {
        id, name: k.loading, duration: L.length / sr, peaks: makePeaks(mono, sr), track: { ...newTrack(), ...track, hot },
        playing: false, preview: false, tempo: 0, sync: false, loop: null, loopIn: null, stem: false, part: 'full', from: null, p: track.cue || 0, v: 0,
      });
      this.frames[d] = { sr, len: L.length };
      this.decksNode!.port.postMessage({ d, type: 'load', L, R, sr, bpm: track.bpm, off: track.off }, [L.buffer, R.buffer]);
      this.post(d, 'rate', { v: 1 });
      this.post(d, 'jump', { at: k.p });
      this.pushFx();
      if (item) void this.prepStems(d, item.id);
    } finally { k.loading = null; stems.prune(); this.emit(); }
  }

  // ---------------------------------------------------------------- acapella e instrumental
  /** Pede para a página perguntar se a pessoa quer a separação. */
  askStems = false;
  private frames = [{ sr: 0, len: 0 }, { sr: 0, len: 0 }];

  /** Música nova no deck: usa a voz já guardada ou, se a pessoa ligou, põe na fila para separar. */
  private async prepStems(d: DeckId, id: string) {
    const f = this.frames[d], v = await stems.saved(id, f.sr, f.len);
    if (this.decks[d].id !== id || this.frames[d] !== f) return;
    if (v) { this.setStems(d, v); return; }
    const mode = getState().prefs.stems;
    if (mode === 'auto' && !this.stemBlock(d)) stems.add(id);
    else if (!mode && !weakDevice() && !this.stemBlock(d) && !this.decks.some((k) => k.playing) && !this.rec) { this.askStems = true; this.emit(); }
  }
  private setStems(d: DeckId, v: Voice) {
    this.decksNode!.port.postMessage({ d, type: 'stems', L: v.L, R: v.R }, [v.L.buffer, v.R.buffer]);
    this.decks[d].stem = true;
    this.emit();
  }
  /** Por que esta música não pode ser separada. */
  stemBlock(d: DeckId): string | null {
    const k = this.decks[d];
    if (!k.id) return 'Escolha uma música primeiro.';
    if (k.id.startsWith('demo:')) return 'Os exemplos não têm voz para separar. Use uma música sua.';
    if (k.duration > STEM_MAX_MIN * 60) return `A separação só funciona com músicas de até ${STEM_MAX_MIN} minutos.`;
    return null;
  }
  /** Liga a parte; clicar na que já está ligada volta para a música inteira. */
  setPart(d: DeckId, part: Part) {
    const k = this.decks[d];
    if (!k.stem) return;
    k.part = k.part === part ? 'full' : part;
    this.post(d, 'part', { part: k.part });
    this.emit();
  }
  /** Põe na fila o que está nos decks e ainda não foi separado. */
  separateDecks(only?: DeckId) {
    ([0, 1] as DeckId[]).forEach((d) => { if ((only === undefined || only === d) && !this.decks[d].stem && !this.stemBlock(d)) stems.add(this.decks[d].id!); });
  }
  /** A pessoa aceitou: recarrega se for preciso (nunca no meio de um som) e começa. */
  async startStems() {
    if (!this.decks.some((k) => k.playing) && !this.rec && await isolate(this.decks.map((k) => k.id))) return;
    this.separateDecks();
  }

  eject(d: DeckId) {
    const k = this.decks[d];
    this.post(d, 'unload');
    const keep = { trim: k.trim, hi: k.hi, mid: k.mid, low: k.low, cfx: k.cfx, fader: k.fader, cut: k.cut, range: k.range, keylock: k.keylock, pads: k.pads, jogBpm: k.jogBpm };
    this.decks[d] = { ...newDeck(), ...keep };
    this.decks[1 - d].sync = false;
    stems.prune();
    this.emit();
  }

  /** Guarda batidas e cues junto do áudio na Biblioteca (os exemplos valem só enquanto estão no deck). */
  private setTrack(d: DeckId, t: Partial<DjTrack>) {
    const k = this.decks[d];
    k.track = { ...k.track, ...t };
    if (k.id && !k.id.startsWith('demo:')) actions.setAudioDj(k.id, k.track);
  }

  // ---------------------------------------------------------------- tocar, cue, pulos
  private async wake() { await this.init(); if (this.ctx!.state !== 'running') await this.ctx!.resume(); }

  /** Batidas deste deck para cada batida do outro que deixam as velocidades mais próximas. */
  private mult(d: DeckId): number {
    const a = this.decks[d].track.bpm, b = this.bpm((1 - d) as DeckId);
    if (!a || !b) return 1;
    return [0.5, 1, 2].reduce((m, q) => (Math.abs(Math.log((b * q) / a)) < Math.abs(Math.log((b * m) / a)) - 1e-9 ? q : m), 1);
  }
  private syncMsg(d: DeckId) { return this.decks[d].sync ? { sync: true, mult: this.mult(d) } : {}; }

  async play(d: DeckId) {
    const k = this.decks[d];
    if (!k.id || k.loading) return;
    if (k.preview) { k.preview = false; this.emit(); return; }   // PLAY com o CUE apertado: continua tocando
    if (k.playing) { this.post(d, 'pause'); k.playing = false; k.from = null; this.emit(); return; }
    k.playing = true;
    this.emit();
    await this.wake();
    if (k.playing) this.post(d, 'play', this.syncMsg(d));
  }

  private snap(d: DeckId, t: number): number {
    const { bpm, off } = this.decks[d].track;
    if (!this.quantize || !bpm) return Math.max(0, t);
    const beat = 60 / bpm;
    let s = off + Math.round((t - off) / beat) * beat;
    if (s < 0) s += beat;
    return s;
  }

  /** Botão CUE: tocando, volta ao ponto e para; parado fora dele, marca o ponto aqui; parado nele, toca enquanto segura. */
  async cueDown(d: DeckId) {
    const k = this.decks[d];
    if (!k.id || k.loading) return;
    if (k.playing) {
      k.playing = false; k.preview = false; k.from = null;
      this.post(d, 'pause', { at: k.track.cue }); k.p = k.track.cue; k.v = 0;
      this.emit();
      return;
    }
    if (Math.abs(this.pos(d) - k.track.cue) > 0.01) {
      const t = Math.min(this.snap(d, this.pos(d)), k.duration);
      this.setTrack(d, { cue: t });
      this.post(d, 'jump', { at: t }); k.p = t; k.v = 0;
      this.emit();
      return;
    }
    k.playing = true; k.preview = true;
    this.emit();
    await this.wake();
    if (k.preview) this.post(d, 'play');
  }
  cueUp(d: DeckId) {
    const k = this.decks[d];
    if (!k.preview) return;
    k.preview = false; k.playing = false;
    this.post(d, 'pause', { at: k.track.cue }); k.p = k.track.cue; k.v = 0;
    this.emit();
  }

  seek(d: DeckId, t: number) {
    const k = this.decks[d];
    if (!k.id) return;
    t = clamp(t, 0, Math.max(0, k.duration - 0.01));
    this.post(d, 'jump', { at: t, q: this.quantize });
    if (!k.playing) { k.p = t; k.v = 0; }
    if (k.loop && (t < k.loop.a || t >= k.loop.b)) this.exitLoop(d);
    this.emit();
  }

  async hotCue(d: DeckId, i: number) {
    const k = this.decks[d];
    if (!k.id || k.loading) return;
    const t = k.track.hot[i];
    if (t === null) {
      const hot = k.track.hot.slice(); hot[i] = Math.min(this.snap(d, this.pos(d)), k.duration);
      this.setTrack(d, { hot });
      this.emit();
      return;
    }
    if (k.loop && (t < k.loop.a || t >= k.loop.b)) this.exitLoop(d);
    k.from = i;
    this.post(d, 'jump', { at: t, q: this.quantize });
    if (!k.playing) { k.p = t; await this.play(d); } else this.emit();
  }
  clearHot(d: DeckId, i: number) {
    const hot = this.decks[d].track.hot.slice(); hot[i] = null;
    this.setTrack(d, { hot }); this.emit();
  }

  beatJump(d: DeckId, beats: number) {
    const k = this.decks[d];
    if (!k.id || !k.track.bpm) return;
    const by = (beats * 60) / k.track.bpm, to = this.pos(d) + by;
    if (k.loop && (to < k.loop.a || to >= k.loop.b)) {          // o loop vai junto
      k.loop = { a: k.loop.a + by, b: k.loop.b + by };
      if (k.loop.a < 0) this.exitLoop(d); else this.post(d, 'loop', { on: true, ...k.loop });
    }
    if (to < 0) { this.post(d, 'jump', { at: 0 }); if (!k.playing) k.p = 0; } else { this.post(d, 'skip', { beats }); if (!k.playing) k.p = Math.min(to, k.duration); }
    this.emit();
  }

  // ---------------------------------------------------------------- loop
  private setLoop(d: DeckId, a: number, b: number) {
    const k = this.decks[d];
    k.loop = { a, b }; k.loopIn = a;
    this.post(d, 'loop', { on: true, a, b });
    this.emit();
  }
  exitLoop(d: DeckId) { const k = this.decks[d]; k.loop = null; this.post(d, 'loop', { on: false }); this.emit(); }
  loopInAt(d: DeckId) { const k = this.decks[d]; if (!k.id) return; k.loopIn = this.snap(d, this.pos(d)); if (k.loop) this.exitLoop(d); this.emit(); }
  loopOutAt(d: DeckId) {
    const k = this.decks[d];
    if (!k.id || k.loopIn === null) return;
    const b = this.snap(d, this.pos(d));
    if (b - k.loopIn > 0.05) this.setLoop(d, k.loopIn, b);
  }
  /** Loop de n batidas a partir da batida mais próxima (apertar um pouco antes ou depois dá no mesmo); com loop ligado, sai dele. */
  autoLoop(d: DeckId, beats: number) {
    const k = this.decks[d];
    if (!k.id) return;
    if (k.loop) { this.exitLoop(d); return; }
    const beat = 60 / (k.track.bpm || 120), p = this.pos(d);
    // se a batida mais próxima ainda não chegou, a música segue até ela e o loop começa ali
    let a = this.quantize && k.track.bpm ? k.track.off + Math.round((p - k.track.off) / beat) * beat : p;
    if (a < 0) a += beat;
    this.setLoop(d, a, a + beats * beat);
  }
  resizeLoop(d: DeckId, f: number) {
    const l = this.decks[d].loop;
    if (!l) return;
    const len = (l.b - l.a) * f, beat = 60 / (this.decks[d].track.bpm || 120);
    if (len >= beat / 17 && len <= beat * 65) this.setLoop(d, l.a, l.a + len);
  }

  // ---------------------------------------------------------------- velocidade e sincronia
  private applyTempo(d: DeckId, tempo: number) {
    const k = this.decks[d];
    k.tempo = tempo;
    while (Math.abs(tempo) > k.range && k.range < 50) k.range = TEMPO_RANGES[TEMPO_RANGES.indexOf(k.range) + 1];
    this.post(d, 'rate', { v: 1 + tempo / 100 });
    const o = (1 - d) as DeckId;
    if (this.decks[o].sync) this.follow(o);
    this.pushFx();
  }
  /** Deixa o deck na velocidade do outro. */
  private follow(d: DeckId) {
    const k = this.decks[d], m = this.mult(d), b = this.bpm((1 - d) as DeckId);
    if (!k.track.bpm || !b) return;
    const tempo = ((b * m) / k.track.bpm - 1) * 100;
    k.tempo = tempo;
    while (Math.abs(tempo) > k.range && k.range < 50) k.range = TEMPO_RANGES[TEMPO_RANGES.indexOf(k.range) + 1];
    this.post(d, 'rate', { v: 1 + tempo / 100 });
    this.post(d, 'align', { mult: m });
  }
  setTempo(d: DeckId, v: number) { this.decks[d].sync = false; this.applyTempo(d, clamp(v, -50, 50)); this.emit(); }
  setJogBpm(d: DeckId, on: boolean) { this.decks[d].jogBpm = on; this.emit(); }
  /** Velocidade pelo disco: `v` em BPM (ou em %, se a batida não foi achada). O alcance abre sozinho. Devolve onde parou. */
  jogTempo(d: DeckId, v: number): number {
    const k = this.decks[d], b = k.track.bpm, max = b ? b * 1.5 : 50, min = b ? b * 0.5 : -50;
    v = clamp(v, min, max);
    const r = Math.round(v * 10) / 10, tempo = clamp(b ? (r / b - 1) * 100 : r, -50, 50);
    while (Math.abs(tempo) > k.range && k.range < 50) k.range = TEMPO_RANGES[TEMPO_RANGES.indexOf(k.range) + 1];
    this.setTempo(d, tempo);
    return v;
  }
  setRange(d: DeckId, r: number) { const k = this.decks[d]; k.range = r; if (Math.abs(k.tempo) > r) this.setTempo(d, clamp(k.tempo, -r, r)); this.emit(); }
  /** Por que não dá para sincronizar (null = dá). */
  syncBlock(d: DeckId): string | null {
    const o = (1 - d) as DeckId;
    if (!this.decks[d].id) return 'Coloque uma música neste deck.';
    if (!this.decks[o].id) return `Coloque uma música no deck ${o + 1} para sincronizar com ela.`;
    const no = [d, o].find((x) => !this.decks[x].track.bpm);
    return no === undefined ? null : `Não achei a batida da música do deck ${no + 1}. Digite o BPM dela em "Ajustar batida".`;
  }
  toggleSync(d: DeckId) {
    const k = this.decks[d];
    if (k.sync) { k.sync = false; this.emit(); return; }
    if (this.syncBlock(d)) return;
    this.decks[1 - d].sync = false;
    k.sync = true;
    this.follow(d);
    this.pushFx();
    this.emit();
  }
  /**
   * Um botão só para as duas músicas: quem muda de velocidade é a que o público menos ouve (a parada, ou a de
   * volume mais baixo). Devolve o que aconteceu, para avisar na tela.
   */
  beatSync(): { on: boolean; d?: DeckId; why?: string } {
    const s = this.decks.findIndex((k) => k.sync);
    if (s >= 0) { this.toggleSync(s as DeckId); return { on: false }; }
    if (this.decks.some((k) => !k.id)) return { on: false, why: 'Coloque uma música em cada deck para usar o BeatSync.' };
    const why = this.syncBlock(0);
    if (why) return { on: false, why };
    const [a, b] = this.decks, side = (d: DeckId) => Math.min(1, 1 + (d === 0 ? -this.x : this.x) / 100);
    const vol = (d: DeckId) => (this.decks[d].cut ? 0 : this.decks[d].fader * side(d));
    const d: DeckId = a.playing !== b.playing ? (a.playing ? 1 : 0) : vol(0) < vol(1) ? 0 : 1;
    this.toggleSync(d);
    return { on: true, d };
  }
  setKeylock(d: DeckId, on: boolean) { this.decks[d].keylock = on; this.post(d, 'key', { on }); this.emit(); }
  setQuantize(on: boolean) { this.quantize = on; this.emit(); }

  /** Muda a grade de batidas à mão. */
  setGrid(d: DeckId, g: { bpm?: number; off?: number }) {
    const k = this.decks[d], bpm = g.bpm === undefined ? k.track.bpm : clamp(Math.round(g.bpm * 100) / 100, 30, 300);
    const bar = bpm ? 240 / bpm : 2;
    const off = (((g.off ?? k.track.off) % bar) + bar) % bar;
    this.setTrack(d, { bpm, off });
    this.post(d, 'grid', { bpm, off });
    const o = (1 - d) as DeckId;
    if (k.sync) this.follow(d); else if (this.decks[o].sync) this.follow(o);
    this.pushFx();
    this.emit();
  }

  // ---------------------------------------------------------------- disco
  async grab(d: DeckId) { if (!this.decks[d].id) return; await this.wake(); this.post(d, 'scratch', { on: true }); }
  /** Move a mão: `by` segundos de música. */
  hand(d: DeckId, by: number) { this.post(d, 'hand', { by }); }
  /** Solta o disco. `v`: velocidade em que a mão largou (1 = normal); com força, ele segue girando e vai perdendo o embalo. */
  release(d: DeckId, v = 0) { this.post(d, 'scratch', { on: false, v, ...this.syncMsg(d) }); }
  /** Empurra (ou segura) de leve a música para acertar a batida, sem parar. */
  bend(d: DeckId, v: number) { this.post(d, 'bend', { v }); }

  // ---------------------------------------------------------------- mixer
  setCh(d: DeckId, p: Partial<Pick<Deck, 'trim' | 'hi' | 'mid' | 'low' | 'cfx' | 'fader'>>) { Object.assign(this.decks[d], p); if (p.fader !== undefined) this.decks[d].cut = false; this.pushMixer(); this.emit(); }
  /** Corta o volume do deck na hora, ou devolve. A música continua correndo por baixo. */
  toggleCut(d: DeckId) { const k = this.decks[d]; if (!k.cut && k.fader === 0) k.fader = 100; else k.cut = !k.cut; this.pushMixer(); this.emit(); }
  /** O volume e o crossfader deixam este deck sair? */
  audible(d: DeckId) { const k = this.decks[d]; return !k.cut && k.fader > 0 && (d === 0 ? this.x < 100 : this.x > -100); }
  setX(v: number) { this.x = clamp(v, -100, 100); this.pushMixer(); this.emit(); }
  setMaster(v: number) { this.masterVol = v; this.pushMixer(); this.emit(); }
  setSmartCfx(on: boolean) { this.smartCfx = on; this.pushMixer(); this.emit(); }
  setSmart(on: boolean) { this.smart = on; this.pushMixer(); this.emit(); }

  /** Eco do canal: o pad apertado ou o filtro com eco, o que for mais forte. */
  private pushEcho(i: number) {
    const pad = this.held[i].has('echo') ? 0.75 : 0, cfx = this.smartCfx ? (Math.abs(this.decks[i].cfx) / 100) * 0.55 : 0;
    this.ramp(this.strips[i].padEcho.gain, Math.max(pad, cfx), 0.005);
  }

  private pushMixer() {
    if (!this.master) return;
    this.ramp(this.master.gain, this.masterVol <= -40 ? 0 : db(this.masterVol));
    const u = (this.x + 100) / 200;
    this.strips.forEach((s, i) => {
      const k = this.decks[i], side = i === 0 ? 1 - u : u;
      this.ramp(s.trim.gain, db(k.trim));
      const eq = (v: number) => (v <= EQ_MIN + 0.5 ? -40 : v);
      this.ramp(s.low.gain, eq(k.low)); this.ramp(s.mid.gain, eq(k.mid)); this.ramp(s.hi.gain, eq(k.hi));
      // filtro: para a esquerda tira o agudo, para a direita tira o grave
      const c = k.cfx / 100;
      this.ramp(s.lp.frequency, c < 0 ? 20000 * Math.pow(100 / 20000, -c) : 20000, 0.02);
      this.ramp(s.hp.frequency, c > 0 ? 10 * Math.pow(7000 / 10, c) : 10, 0.02);
      this.pushEcho(i);
      this.ramp(s.fader.gain, k.cut ? 0 : Math.pow(k.fader / 100, 1.6), k.cut ? 0.004 : 0.012);
      // no meio os dois canais ficam inteiros; cada um some na ponta do outro
      this.ramp(s.xf.gain, Math.sin((Math.min(1, side * 2) * Math.PI) / 2));
      // smart fader: o grave passa de uma música para a outra no meio (dois graves juntos embolam)
      const swap = this.smart ? clamp((0.55 - side) / 0.1, 0, 1) : 0;
      this.ramp(s.swap.gain, -30 * swap, 0.05);
    });
  }

  // ---------------------------------------------------------------- Beat FX
  setFx(p: Partial<Dj['fx']>) { this.fx = { ...this.fx, ...p }; this.pushFx(); this.emit(); }
  /** Tempo do efeito, na batida do deck escolhido (ou do que estiver tocando). */
  private fxBeat(): number {
    const pick: DeckId = this.fx.target === '1' ? 1 : this.fx.target === '0' ? 0 : this.decks[0].playing || !this.decks[1].playing ? 0 : 1;
    return 60 / (this.bpm(pick) || this.bpm((1 - pick) as DeckId) || 120);
  }
  private pushFx() {
    const n = this.fxNodes;
    if (!n) return;
    const { type, beats, depth, target, on } = this.fx, t = this.fxBeat(), w = depth / 100;
    this.strips.forEach((s, i) => {
      this.ramp(s.fx.gain, on && (target === 'both' || target === String(i)) ? 1 : 0, 0.008);
      this.ramp(s.echo.delayTime, Math.min(4, (60 / (this.bpm(i as DeckId) || 120)) * 0.5), 0.02);
    });
    const isDelay = type === 'delay' || type === 'echo';
    this.ramp(n.delay.delayTime, Math.min(8, t * beats), 0.02);
    this.ramp(n.fb.gain, type === 'echo' ? 0.35 + 0.4 * w : 0.12);
    this.ramp(n.tone.frequency, type === 'echo' ? 3500 : 12000);
    this.ramp(n.dOut.gain, isDelay ? w : 0);
    this.ramp(n.rOut.gain, type === 'reverb' ? w * 0.9 : 0);
    this.ramp(n.flOut.gain, type === 'flanger' ? w : 0);
    this.ramp(n.flFb.gain, type === 'flanger' ? 0.3 + 0.45 * w : 0);
    this.ramp(n.lfo.frequency, 1 / (t * beats * 8), 0.05);
  }

  // ---------------------------------------------------------------- pads de efeito e sampler
  padFx(d: DeckId, kind: PadFx, on: boolean, beats = 1) {
    const k = this.decks[d], key = kind + (kind === 'roll' ? beats : '');
    if (on === this.held[d].has(key)) return;
    if (on && !k.playing) return;
    if (on) this.held[d].add(key); else this.held[d].delete(key);
    const s = this.strips[d];
    if (kind === 'echo') this.pushEcho(d);
    else if (kind === 'reverb') this.ramp(s.padRev.gain, on ? 0.9 : 0, 0.005);
    else {
      if (on) for (const o of [...this.held[d]]) if (o !== key && o !== 'echo' && o !== 'reverb') this.held[d].delete(o);
      if (on || ![...this.held[d]].some((o) => o !== 'echo' && o !== 'reverb')) this.post(d, 'fx', { on, kind, beats, ...(kind === 'brake' && !on && this.decks.some((x) => x.sync) ? { sync: true, mult: this.mult(d) } : {}) });
    }
    this.emit();
  }

  setPads(d: DeckId, pads: PadMode) {
    PAD_FX.forEach((_, i) => this.padUp(d, i));
    this.decks[d].pads = pads; this.emit();
  }
  /** Pad apertado: faz o que o modo escolhido manda. */
  padDown(d: DeckId, i: number) {
    const m = this.decks[d].pads;
    if (m === 'hot') void this.hotCue(d, i);
    else if (m === 'jump') this.beatJump(d, PAD_JUMPS[i]);
    else if (m === 'sampler') this.sample(i).catch((e) => this.onError?.(e));
    else this.padFx(d, PAD_FX[i].kind, true, PAD_FX[i].beats);
  }
  padUp(d: DeckId, i: number) { if (this.decks[d].pads === 'fx') this.padFx(d, PAD_FX[i].kind, false, PAD_FX[i].beats); }

  /** A música para e só o eco dela continua, sumindo: serve para passar para a outra. */
  echoOut() {
    this.setFx({ on: false });
    ([0, 1] as DeckId[]).forEach((d) => {
      const k = this.decks[d], t = this.fx.target;
      if (!k.playing || (t !== 'both' && t !== String(d))) return;
      this.padFx(d, 'echo', true);
      setTimeout(() => {
        if (k.playing) { this.post(d, 'pause'); k.playing = false; k.preview = false; }
        setTimeout(() => { this.padFx(d, 'echo', false); this.emit(); }, 60);
      }, 60000 / (this.bpm(d) || 120));
    });
  }

  // ---------------------------------------------------------------- microfone
  async micOn() {
    if (this.mic.on) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('O navegador só libera o microfone em páginas seguras (https ou localhost).');
    await this.wake();
    let stream: MediaStream;
    const id = getState().prefs.deviceId, audio: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: id ? { ...audio, deviceId: { ideal: id } } : audio });
    } catch (e) {
      throw new Error((e as DOMException).name === 'NotAllowedError' ? 'O microfone está bloqueado. Libere no cadeado ao lado do endereço do site.' : 'Não encontrei um microfone.');
    }
    if (this.away || this.mic.on) { stream.getTracks().forEach((t) => t.stop()); return; }
    this.micStream = stream;
    this.micGain = this.ctx!.createGain();
    this.micGain.gain.value = db(this.mic.vol);
    this.ctx!.createMediaStreamSource(stream).connect(this.micGain).connect(this.sum!);
    this.mic = { ...this.mic, on: true };
    this.emit();
  }
  micOff() {
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micGain?.disconnect();
    this.micStream = null; this.micGain = null;
    if (this.mic.on) { this.mic = { ...this.mic, on: false }; this.emit(); }
  }
  setMicVol(vol: number) { this.mic = { ...this.mic, vol }; if (this.micGain) this.ramp(this.micGain.gain, db(vol)); this.emit(); }

  // ---------------------------------------------------------------- sons dos pads
  onError: ((e: unknown) => void) | null = null;
  /** Som da pessoa no pad `i` (4 a 7), se houver e ainda estiver na Biblioteca. */
  slot(i: number): AudioItem | null {
    const { djSounds, djStock } = getState().prefs, id = i < SAMPLES.length ? djStock?.[i] : djSounds?.[i - SAMPLES.length];
    return (id && getState().data.audio.find((a) => a.id === id)) || null;
  }
  setSlot(i: number, id: string | null) {
    this.stopSound(i);
    const { djSounds, djStock } = getState().prefs, stock = i < SAMPLES.length, from = stock ? djStock : djSounds;
    const l = Array.from({ length: stock ? SAMPLES.length : SOUNDS - SAMPLES.length }, (_, k) => from?.[k] ?? null);
    l[stock ? i : i - SAMPLES.length] = id;
    actions.setPrefs(stock ? { djStock: l } : { djSounds: l });
    this.warmSounds();
    this.emit();
  }
  soundOn(i: number) { return this.voices.has(i); }

  private getSound(i: number) {
    const a = this.slot(i), key = a ? a.id : String(i);
    if (i >= SAMPLES.length && !a) return null;
    let p = this.sounds.get(key);
    if (!p) {
      p = (async () => {
        if (!a) {
          const { make, url } = SAMPLES[i];
          if (url) {
            const r = await fetch(url).catch(() => null);
            if (!r?.ok) throw new Error(`O som "${SAMPLES[i].name}" não carregou. Confira a internet e tente de novo.`);
            return { buf: await engine.decode(await r.arrayBuffer()), g: 0.7 };
          }
          const sr = 44100, x = make!(sr), buf = new AudioBuffer({ length: x.length, sampleRate: sr, numberOfChannels: 1 });
          buf.getChannelData(0).set(x);
          return { buf, g: 0.7 };
        }
        const buf = await loadBuffer(a.id);
        let pk = 1e-4;
        for (let c = 0; c < buf.numberOfChannels; c++) for (const v of buf.getChannelData(c)) { const q = Math.abs(v); if (q > pk) pk = q; }
        return { buf, g: Math.min(4, 0.63 / pk) };       // arquivos baixos e altos saem parecidos
      })();
      this.sounds.set(key, p);
      p.catch(() => this.sounds.delete(key));
    }
    return p;
  }
  /** Deixa os sons gravados e os da pessoa prontos (sem atraso no primeiro toque) e solta os que saíram dos pads. */
  warmSounds() {
    SAMPLES.forEach((s, i) => { if (s.url && !this.slot(i)) this.getSound(i)?.catch(() => { /* tenta de novo ao tocar */ }); });
    const ids = new Set<string>();
    for (let i = 0; i < SOUNDS; i++) { const a = this.slot(i); if (a) { ids.add(a.id); this.getSound(i)?.catch((e) => console.warn('YouTune: som do pad não abriu', e)); } }
    for (const k of [...this.sounds.keys()]) if (k.length > 2 && !ids.has(k)) this.sounds.delete(k);
  }
  private stopSound(i: number) {
    const v = this.voices.get(i);
    if (!v) return;
    this.voices.delete(i);
    this.ramp(v.g.gain, 0, 0.008);
    v.src.stop(this.ctx!.currentTime + 0.06);
  }
  /** Toca o som do pad. Apertar de novo recomeça; nos de mais de 2 s, para. */
  async sample(i: number) {
    const s = this.getSound(i);
    if (!s) return;
    const [{ buf, g: vol }] = await Promise.all([s, this.wake()]);
    if (this.away) return;
    const on = this.voices.has(i);
    this.stopSound(i);
    if (on && buf.duration > 2) { this.emit(); return; }
    const ctx = this.ctx!, src = ctx.createBufferSource(), g = ctx.createGain(), v = { src, g };
    src.buffer = buf; g.gain.value = vol;
    src.connect(g).connect(this.sum!);
    src.onended = () => { g.disconnect(); if (this.voices.get(i) === v) { this.voices.delete(i); this.emit(); } };
    this.voices.set(i, v);
    src.start();
    this.emit();
  }

  // ---------------------------------------------------------------- gravar a mixagem
  async startRec() {
    if (this.rec) return;
    await this.wake();
    this.rec = { t0: Date.now(), chunks: [], n: 0, peak: [], saving: false };
    this.recNode!.port.postMessage({ type: 'start' });
    this.emit();
  }
  recSeconds() { return this.rec && this.ctx ? this.rec.n / 2 / this.ctx.sampleRate : 0; }
  onRecSaved: ((r: { item: AudioItem | null; error?: string; full?: boolean }) => void) | null = null;
  private recFull = false;

  private onRec(m: { type: string; b: Int16Array }) {
    const r = this.rec;
    if (!r) return;
    if (m.type === 'chunk') {
      r.chunks.push(m.b); r.n += m.b.length;
      let p = 0; for (let i = 0; i < m.b.length; i += 8) { const v = Math.abs(m.b[i]); if (v > p) p = v; }
      r.peak.push(p);
      if (!r.saving && this.recSeconds() >= REC_MAX) { this.recFull = true; this.stopRec(); }
    } else if (m.type === 'done') void this.saveRec();
  }
  stopRec() { if (this.rec && !this.rec.saving) { this.rec.saving = true; this.recNode!.port.postMessage({ type: 'stop' }); this.emit(); } }

  /** WAV com os pedaços gravados, sem juntar tudo num bloco só. */
  recBlob(): Blob {
    const r = this.rec!, sr = this.ctx!.sampleRate, bytes = r.n * 2;
    const h = new DataView(new ArrayBuffer(44)), str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); h.setUint32(4, 36 + bytes, true); str(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 2, true);
    h.setUint32(24, sr, true); h.setUint32(28, sr * 4, true); h.setUint16(32, 4, true); h.setUint16(34, 16, true); str(36, 'data'); h.setUint32(40, bytes, true);
    return new Blob([h.buffer, ...(r.chunks as unknown as BlobPart[])], { type: 'audio/wav' });
  }
  private async saveRec() {
    const r = this.rec!, sr = this.ctx!.sampleRate, full = this.recFull;
    this.recFull = false;
    if (r.n / 2 < sr * 0.3) { this.rec = null; this.emit(); this.onRecSaved?.({ item: null, error: 'A gravação ficou curta demais.' }); return; }
    const blob = this.recBlob();
    const d = new Date(r.t0), name = `Mixagem ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`.replace(':', 'h');
    const top = Math.max(1, ...r.peak), peaks = Array.from({ length: 120 }, (_, i) => {
      const a = Math.floor((i / 120) * r.peak.length), b = Math.max(a + 1, Math.floor(((i + 1) / 120) * r.peak.length));
      return Math.round((Math.max(0, ...r.peak.slice(a, b)) / top) * 1000) / 1000;
    });
    try {
      const item = await actions.addAudio(blob, { name, kind: 'music', duration: r.n / 2 / sr, sampleRate: sr, channels: 2, peaks });
      this.rec = null; this.emit();
      this.onRecSaved?.({ item, full });
    } catch (e) {
      // sem espaço no navegador: a mixagem não pode se perder
      const { downloadBlob } = await import('../lib/util');
      downloadBlob(blob, name + '.wav');
      this.rec = null; this.emit();
      this.onRecSaved?.({ item: null, error: 'A mixagem não coube no navegador e foi baixada como WAV. ' + (e as Error).message });
    }
  }

  /** Sai da página: para tudo (e guarda a gravação), mas deixa as músicas nos decks. */
  leave() {
    if (!this.ctx) return;
    this.stopRec();
    this.micOff();
    for (const i of [...this.voices.keys()]) this.stopSound(i);
    ([0, 1] as DeckId[]).forEach((d) => {
      const k = this.decks[d];
      this.held[d].clear();
      this.pushEcho(d);
      this.ramp(this.strips[d].padRev.gain, 0);
      this.post(d, 'fx', { on: false });
      this.post(d, 'scratch', { on: false });
      if (k.playing) { this.post(d, 'pause'); k.playing = false; k.preview = false; }
    });
    this.emit();
    // espera o som sumir e o gravador entregar o último pedaço antes de parar o motor
    setTimeout(() => { if (this.away && this.ctx?.state === 'running') void this.ctx.suspend(); }, 400);
  }
  away = true;

  constructor() {
    stems.onChange = () => this.emit();
    stems.wanted = (id) => this.decks.some((k) => k.id === id);
    stems.onReady = (id, v, sr) => ([0, 1] as DeckId[]).forEach((d) => {
      const f = this.frames[d];
      if (this.decks[d].id === id && !this.decks[d].loading && f.sr === sr && f.len === v.L.length) this.setStems(d, { L: v.L.slice(), R: v.R.slice() });
    });
  }
}

export const dj = new Dj();
