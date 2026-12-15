/*
 * Motor de reprodução do editor: um AudioContext com
 *   fonte (arquivo ou microfone) -> ganho -> autotune (worklet) -> cadeia de efeitos -> volume -> saída
 * Reprodução de arquivo, microfone ao vivo e gravação passam todos por aqui.
 * O beat (instrumental) toca por fora da cadeia: beat -> atraso -> volume do beat -> saída.
 */
import type { TuneSettings } from '../lib/types';
import { applyChain, fminOf, loadWorklet, makeRecorder, makeTuner, supported, tunerMessage } from './dsp';

export interface PitchFrame {
  t: number;          // tempo (s) na linha do tempo do arquivo, ou do contexto no modo microfone
  voiced: boolean;
  midiIn: number;
  midiOut: number;
  target: number;
  level: number;      // dB de entrada
}

type Mode = 'file' | 'mic';

class Engine {
  ctx: AudioContext | null = null;
  private tuner: AudioWorkletNode | null = null;
  private tunerFmin = 70;
  private chain: VocalChain | null = null;
  private inGain: GainNode | null = null;
  private monitor: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private recorder: AudioWorkletNode | null = null;
  private initP: Promise<void> | null = null;

  buffer: AudioBuffer | null = null;
  private src: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private offset = 0;
  playing = false;
  loop = false;
  mode: Mode = 'file';
  latency = 0;

  private stream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  micOn = false;
  recording = false;
  private recChunks: Float32Array[] = [];
  private recDone: (() => void) | null = null;
  private recTrim = 0;         // amostras a descartar do começo (ida e volta do som com beat)

  // beat: no modo arquivo fica atrasado igual ao autotune, para ficar no tempo da voz
  beat: AudioBuffer | null = null;
  private beatSrc: AudioBufferSourceNode | null = null;
  private beatDelay: DelayNode | null = null;
  private beatOut: GainNode | null = null;
  private beatVolDb = -6;
  beatPlaying = false;         // só no modo microfone (ensaiar/gravar)
  private beatStartedAt = 0;

  // saída para chamadas: o som processado vai para um dispositivo de saída escolhido
  // (um cabo de áudio virtual), que o Discord/Meet usa como microfone
  private callDest: MediaStreamAudioDestinationNode | null = null;
  private callEl: HTMLAudioElement | null = null;
  callOn = false;
  callDeviceId = '';

  private settings: TuneSettings | null = null;
  private autotuneOn = true;
  private fxOn = true;
  private compare = false;     // A/B: true = original
  private volumeDb = 0;
  private monitorMic = false;
  private irKey = '';
  private irTimer = 0;

  last: PitchFrame | null = null;
  private listeners = new Set<() => void>();
  private pitchListeners = new Set<(f: PitchFrame) => void>();
  private levelBuf: Float32Array | null = null;

  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  onPitch(fn: (f: PitchFrame) => void) { this.pitchListeners.add(fn); return () => { this.pitchListeners.delete(fn); }; }
  private emit() { this.listeners.forEach((l) => l()); }

  /** Cria o contexto (pode ser chamado sem gesto; o som só sai depois de resume()). */
  init(): Promise<void> {
    if (this.initP) return this.initP;
    const err = supported();
    if (err) return Promise.reject(new Error(err));
    this.initP = (async () => {
      // latencyHint 0 pede o menor buffer que o sistema aceitar (o navegador arredonda para o mínimo)
      const ctx = new AudioContext({ latencyHint: 0 });
      this.ctx = ctx;
      await loadWorklet(ctx);
      this.inGain = ctx.createGain();
      this.tunerFmin = this.settings ? fminOf(this.settings) : 70;
      this.tuner = makeTuner(ctx, undefined, this.tunerFmin);
      this.chain = new VocalChain(ctx);
      this.monitor = ctx.createGain();
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.recorder = makeRecorder(ctx);
      const silent = ctx.createGain();
      silent.gain.value = 0;

      this.inGain.connect(this.tuner);
      this.tuner.connect(this.chain.input);
      this.chain.out.connect(this.analyser);
      this.chain.out.connect(this.monitor);
      this.monitor.connect(ctx.destination);
      // o gravador recebe a voz crua (depois do ganho): a tomada pode ser re-afinada depois
      this.inGain.connect(this.recorder);
      this.recorder.connect(silent);
      silent.connect(ctx.destination);

      this.tuner.port.onmessage = (e) => this.onTuner(e.data);
      this.recorder.port.onmessage = (e) => this.onRecorder(e.data);
      this.beatDelay = ctx.createDelay(1);
      this.beatOut = ctx.createGain();
      this.beatDelay.connect(this.beatOut);
      this.beatOut.connect(ctx.destination);
      this.pushAll();
    })();
    this.initP.catch(() => { this.initP = null; });
    return this.initP;
  }

  /**
   * Atraso entre a voz entrar no microfone e sair no fone, em segundos, separado por parte.
   * O do navegador/sistema vem do próprio navegador (pode faltar em alguns).
   */
  latencyParts() {
    const ctx = this.ctx;
    const track = this.stream?.getAudioTracks()[0];
    const inLat = (track?.getSettings() as MediaTrackSettings & { latency?: number } | undefined)?.latency;
    const c = ctx as (AudioContext & { outputLatency?: number }) | null;
    return {
      tuner: this.latency,
      input: typeof inLat === 'number' && isFinite(inLat) ? inLat : 0.01,
      base: c ? c.baseLatency || 0 : 0,
      output: c && typeof c.outputLatency === 'number' && isFinite(c.outputLatency) ? c.outputLatency : 0,
    };
  }

  get sampleRate() { return this.ctx ? this.ctx.sampleRate : 48000; }

  async decode(data: ArrayBuffer): Promise<AudioBuffer> {
    await this.init();
    return this.ctx!.decodeAudioData(data);
  }

  // ---------------------------------------------------------------- parâmetros
  setSettings(s: TuneSettings, flags: { autotuneOn: boolean; fxOn: boolean }) {
    const prev = this.settings;
    this.settings = s;
    this.autotuneOn = flags.autotuneOn;
    this.fxOn = flags.fxOn;
    this.pushAll(prev);
  }
  setCompare(on: boolean) { this.compare = on; this.pushAll(this.settings); this.emit(); }
  get comparing() { return this.compare; }

  setVolume(db: number) {
    this.volumeDb = db;
    this.applyMonitor();
  }
  setMonitorMic(on: boolean) { this.monitorMic = on; this.applyMonitor(); }
  setInputGain(db: number) {
    if (this.inGain && this.ctx) this.inGain.gain.setTargetAtTime(Math.pow(10, db / 20), this.ctx.currentTime, 0.01);
  }

  private applyMonitor() {
    if (!this.monitor || !this.ctx) return;
    const audible = this.mode === 'file' || this.monitorMic;
    const g = audible && this.volumeDb > -40 ? Math.pow(10, this.volumeDb / 20) : 0;
    this.monitor.gain.setTargetAtTime(g, this.ctx.currentTime, 0.015);
    if (this.beatOut) {
      const b = this.volumeDb > -40 && this.beatVolDb > -40 ? Math.pow(10, (this.volumeDb + this.beatVolDb) / 20) : 0;
      this.beatOut.gain.setTargetAtTime(b, this.ctx.currentTime, 0.015);
    }
    // no arquivo o beat espera o mesmo tempo que o autotune leva; ao vivo toca na hora
    if (this.beatDelay) this.beatDelay.delayTime.value = this.mode === 'file' ? Math.min(0.9, this.latency) : 0;
  }

  // ---------------------------------------------------------------- beat
  setBeat(buf: AudioBuffer | null) {
    this.stopBeat();
    this.beat = buf;
    if (this.playing && this.mode === 'file') this.play(this.position());
    this.emit();
  }
  setBeatVolume(db: number) { this.beatVolDb = db; this.applyMonitor(); }

  /** Toca o beat a partir de `offset` s, começando no instante `when` do contexto. */
  private startBeat(offset: number, when = 0) {
    this.stopBeat();
    if (!this.beat || !this.ctx || !this.beatDelay || offset >= this.beat.duration) return;
    const b = this.ctx.createBufferSource();
    b.buffer = this.beat;
    b.connect(this.beatDelay);
    b.onended = () => {
      if (this.beatSrc !== b) return;
      this.beatSrc = null;
      if (this.beatPlaying) { this.beatPlaying = false; this.emit(); }
    };
    b.start(when, Math.max(0, offset));
    this.beatSrc = b;
  }
  private stopBeat() {
    if (this.beatSrc) {
      const b = this.beatSrc;
      this.beatSrc = null;
      try { b.stop(); } catch { /* já parou */ }
      b.disconnect();
    }
  }

  /** Modo microfone: tocar/parar o beat para ensaiar. */
  async toggleBeat() {
    if (!this.beat) return;
    await this.init();
    if (this.beatPlaying) { this.stopBeat(); this.beatPlaying = false; this.emit(); return; }
    await this.ctx!.resume();
    this.startBeat(0);
    this.beatStartedAt = this.ctx!.currentTime;
    this.beatPlaying = true;
    this.emit();
  }
  /** Segundos desde que o beat começou (modo microfone). */
  beatPosition() { return this.beatPlaying && this.ctx ? this.ctx.currentTime - this.beatStartedAt : 0; }

  /** Troca o nó do autotune (a faixa da voz muda o tamanho dos buffers e o atraso). */
  private rebuildTuner(fmin: number) {
    if (!this.ctx || !this.tuner || !this.inGain || !this.chain) return;
    const old = this.tuner;
    const t = makeTuner(this.ctx, this.settings ? tunerMessage(this.settings, this.compare || !this.autotuneOn) : undefined, fmin);
    t.port.onmessage = (e) => this.onTuner(e.data);
    this.inGain.connect(t);
    t.connect(this.chain.input);
    this.inGain.disconnect(old);
    old.disconnect();
    old.port.onmessage = null;
    this.tuner = t;
    this.tunerFmin = fmin;
  }

  private pushAll(prev?: TuneSettings | null) {
    const s = this.settings;
    if (!s || !this.tuner || !this.chain) return;
    if (fminOf(s) !== this.tunerFmin) this.rebuildTuner(fminOf(s));
    this.tuner.port.postMessage(tunerMessage(s, this.compare || !this.autotuneOn));
    const fx = this.fxOn && !this.compare;
    applyChain(this.chain, s, fx, true);
    // a resposta ao impulso do reverb é cara: só refaz quando tamanho/escurecimento mudam
    const key = s.revSize.toFixed(2) + '|' + s.revDamp.toFixed(0);
    if (key !== this.irKey) {
      clearTimeout(this.irTimer);
      const apply = () => { this.irKey = key; this.chain?.setReverb({ size: s.revSize, damp: s.revDamp }); };
      if (!prev || !this.irKey) apply(); else this.irTimer = window.setTimeout(apply, 150);
    }
    this.applyMonitor();
  }

  // ---------------------------------------------------------------- arquivo
  setBuffer(buf: AudioBuffer | null) {
    this.stopSource();
    this.buffer = buf;
    this.offset = 0;
    this.playing = false;
    this.emit();
  }

  get duration() { return this.buffer ? this.buffer.duration : 0; }

  position(): number {
    if (!this.buffer) return 0;
    if (!this.playing || !this.ctx) return this.offset;
    const d = this.buffer.duration;
    const p = this.offset + (this.ctx.currentTime - this.startedAt);
    return this.loop ? p % d : Math.min(p, d);
  }

  async play(from?: number) {
    if (!this.buffer) return;
    await this.init();
    if (this.mode !== 'file') await this.setMode('file');
    const ctx = this.ctx!;
    await ctx.resume();
    this.stopSource();
    let at = from ?? this.offset;
    if (at >= this.buffer.duration - 0.01) at = 0;
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = this.loop;
    src.connect(this.inGain!);
    src.onended = () => {
      if (this.src !== src) return;
      this.src = null;
      this.stopBeat();
      this.playing = false;
      this.offset = this.buffer ? this.buffer.duration : 0;
      this.emit();
    };
    src.start(0, at);
    this.src = src;
    this.startBeat(at);
    if (this.beatSrc && this.loop && this.beat && this.beat.duration >= this.buffer.duration) {
      this.beatSrc.loop = true;
      this.beatSrc.loopEnd = this.buffer.duration;
    }
    this.startedAt = ctx.currentTime;
    this.offset = at;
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

  toggle() { return this.playing ? this.pause() : this.play(); }

  seek(t: number) {
    if (!this.buffer) return;
    const at = Math.max(0, Math.min(t, this.buffer.duration));
    if (this.playing) this.play(at);
    else { this.offset = at; this.emit(); }
  }

  setLoop(on: boolean) {
    this.loop = on;
    if (this.src) {
      if (on) { this.offset = this.position(); this.startedAt = this.ctx!.currentTime; }
      this.src.loop = on;
      // o beat precisa voltar junto com a voz: recomeça os dois do ponto atual
      if (this.beat && this.playing) this.play(this.position());
    }
    this.emit();
  }

  private stopSource() {
    this.stopBeat();
    if (this.src) {
      const s = this.src;
      this.src = null;
      try { s.stop(); } catch { /* já parou */ }
      s.disconnect();
    }
  }

  // ---------------------------------------------------------------- microfone
  async setMode(mode: Mode) {
    if (mode === this.mode) return;
    if (mode === 'mic') this.pause();
    else await this.stopMic();
    this.stopBeat();
    this.beatPlaying = false;
    this.mode = mode;
    this.applyMonitor();
    this.emit();
  }

  async startMic(deviceId: string): Promise<string> {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('O navegador só libera o microfone em páginas seguras (https ou localhost).');
    }
    await this.init();
    await this.setMode('mic');
    const constraints: MediaStreamConstraints = {
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 } },
    };
    if (deviceId) (constraints.audio as MediaTrackConstraints).deviceId = { exact: deviceId };
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (e) {
      const err = e as DOMException;
      if (deviceId && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')) {
        delete (constraints.audio as MediaTrackConstraints).deviceId;
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } else throw e;
    }
    this.releaseStream();
    this.stream = stream;
    this.micSource = this.ctx!.createMediaStreamSource(stream);
    this.micSource.connect(this.inGain!);
    await this.ctx!.resume();
    this.micOn = true;
    this.applyMonitor();
    this.emit();
    const track = stream.getAudioTracks()[0];
    return track?.getSettings?.().deviceId || '';
  }

  private releaseStream() {
    if (this.micSource) { this.micSource.disconnect(); this.micSource = null; }
    if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; }
  }

  async stopMic() {
    if (this.recording) await this.stopRecording();
    if (this.beatPlaying) { this.stopBeat(); this.beatPlaying = false; }
    this.releaseStream();
    this.micOn = false;
    this.emit();
  }

  /**
   * Grava a voz crua. Com beat, o beat recomeça do início junto com a gravação, no
   * mesmo quadro de áudio, e o começo da tomada é cortado pelo atraso de ida e volta
   * (saída até o fone + entrada do microfone): a voz fica no tempo do beat.
   */
  startRecording() {
    if (!this.micOn || this.recording || !this.recorder || !this.ctx) return;
    this.recChunks = [];
    this.recording = true;
    this.recTrim = 0;
    if (this.beat) {
      const when = this.ctx.currentTime + 0.12;
      const at = Math.round(when * this.ctx.sampleRate);
      this.startBeat(0, when);
      this.beatStartedAt = when;
      this.beatPlaying = true;
      const p = this.latencyParts();
      this.recTrim = Math.max(0, Math.round((p.input + p.base + p.output) * this.ctx.sampleRate));
      this.recorder.port.postMessage({ type: 'start', at });
    } else {
      this.recorder.port.postMessage({ type: 'start' });
    }
    this.emit();
  }

  /** Para a gravação e devolve a voz crua gravada (mono). */
  async stopRecording(): Promise<AudioBuffer | null> {
    if (!this.recording || !this.recorder || !this.ctx) return null;
    await new Promise<void>((resolve) => {
      this.recDone = resolve;
      setTimeout(resolve, 1500);
      this.recorder!.port.postMessage({ type: 'stop' });
    });
    this.recDone = null;
    this.recording = false;
    if (this.beatPlaying) { this.stopBeat(); this.beatPlaying = false; }
    this.emit();
    const all = this.recChunks.reduce((n, c) => n + c.length, 0);
    const trim = Math.min(this.recTrim, all);
    const total = all - trim;
    if (total < this.ctx.sampleRate * 0.3) { this.recChunks = []; return null; }
    const buf = this.ctx.createBuffer(1, total, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let o = -trim;
    for (const c of this.recChunks) {
      if (o + c.length > 0) ch.set(o >= 0 ? c : c.subarray(-o), Math.max(0, o));
      o += c.length;
    }
    this.recChunks = [];
    return buf;
  }

  // ---------------------------------------------------------------- chamadas
  /** O navegador deixa escolher para qual saída de som o áudio vai? (Chrome/Edge/Firefox no computador) */
  get callSupported() {
    return typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
  }

  /** Stream com o som processado que vai para a chamada (usado também nos testes). */
  get callStream(): MediaStream | null { return this.callDest ? this.callDest.stream : null; }

  async outputDevices(): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const list = await navigator.mediaDevices.enumerateDevices();
    return list.filter((d) => d.kind === 'audiooutput');
  }

  /** Começa a mandar a saída processada para o dispositivo de saída `deviceId` ('' = padrão). */
  async startCall(deviceId: string) {
    if (!this.callSupported) throw new Error('Este navegador não deixa escolher a saída de som. Use o Chrome ou o Edge no computador.');
    await this.init();
    const ctx = this.ctx!;
    if (!this.callDest) {
      this.callDest = ctx.createMediaStreamDestination();
      this.callDest.channelCount = 2;
      this.chain!.out.connect(this.callDest);
    }
    if (!this.callEl) {
      this.callEl = new Audio();
      this.callEl.autoplay = true;
    }
    const el = this.callEl as HTMLAudioElement & { setSinkId(id: string): Promise<void> };
    el.srcObject = this.callDest.stream;
    await el.setSinkId(deviceId);
    await ctx.resume();
    await el.play();
    this.callOn = true;
    this.callDeviceId = deviceId;
    this.emit();
  }

  stopCall() {
    if (this.callEl) { this.callEl.pause(); this.callEl.srcObject = null; }
    this.callOn = false;
    this.emit();
  }

  async devices(): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const list = await navigator.mediaDevices.enumerateDevices();
    return list.filter((d) => d.kind === 'audioinput');
  }

  // ---------------------------------------------------------------- mensagens
  private onTuner(m: { type: string; [k: string]: unknown }) {
    if (!m) return;
    if (m.type === 'ready') { this.latency = (m.latency as number) / (m.sampleRate as number); this.applyMonitor(); return; }
    if (m.type !== 'pitch') return;
    const t = this.mode === 'file' ? Math.max(0, this.position() - this.latency) : (this.ctx ? this.ctx.currentTime : 0);
    const f: PitchFrame = {
      t, voiced: !!m.voiced, midiIn: m.midiIn as number, midiOut: m.midiOut as number,
      target: m.target as number, level: m.level as number,
    };
    this.last = f;
    this.pitchListeners.forEach((l) => l(f));
  }

  private onRecorder(m: { type: string; L?: Float32Array }) {
    if (!m) return;
    if (m.type === 'chunk' && m.L) this.recChunks.push(m.L);
    else if (m.type === 'done' && this.recDone) this.recDone();
  }

  /** Nível de saída (pico, dB) para o medidor. */
  outputLevel(): number {
    if (!this.analyser) return -Infinity;
    if (!this.levelBuf) this.levelBuf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(this.levelBuf);
    let p = 0;
    for (let i = 0; i < this.levelBuf.length; i++) { const v = Math.abs(this.levelBuf[i]); if (v > p) p = v; }
    return p > 0 ? 20 * Math.log10(p) : -Infinity;
  }
}

export const engine = new Engine();
