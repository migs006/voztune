/*
 * Motor de reprodução do editor: um AudioContext com
 *   fonte (arquivo ou microfone) -> ganho -> autotune (worklet) -> cadeia de efeitos -> volume -> saída
 * Reprodução de arquivo, microfone ao vivo e gravação passam todos por aqui.
 * O beat (instrumental) toca por fora da cadeia: beat -> atraso -> volume do beat -> saída.
 * O synth do teclado também: moog (worklet) -> volume -> saída. O synth que segue a voz
 * roda dentro do próprio autotune.
 */
import { synthToDsp, type SynthBend, type SynthNote, type SynthPatch } from '../lib/synth';
import type { NoteEdit, TuneSettings } from '../lib/types';
import { applyChain, fminOf, loadWorklet, makeMoog, makeRecorder, makeTuner, supported, tunerMessage } from './dsp';

export interface PitchFrame {
  t: number;          // tempo (s) na linha do tempo do arquivo, ou do contexto no modo microfone
  voiced: boolean;
  midiIn: number;
  midiOut: number;
  target: number;
  level: number;      // dB de entrada
}

type Mode = 'file' | 'mic';
export type KeyTarget = 'synth' | 'coro';
interface KeyRec { notes: SynthNote[]; open: Map<number, number>; bends: SynthBend[] }

/** Marca uma tecla apertada/solta no instante t (s) de uma gravação de teclas. */
function markKey(r: KeyRec, n: number, on: boolean, t: number) {
  if (on) { if (!r.open.has(n)) r.open.set(n, t); return; }
  const t0 = r.open.get(n);
  r.open.delete(n);
  if (t0 !== undefined) r.notes.push({ t: t0, d: Math.max(0.02, t - t0), n });
}
/** Marca a posição do pitch bend no instante t (s). */
function markBend(r: KeyRec, v: number, t: number) {
  const last = r.bends[r.bends.length - 1];
  if (last && last.v === v) return;
  if (last && Math.abs(last.t - t) < 1e-4) last.v = v; else r.bends.push({ t, v });
}
function closeKeys(r: KeyRec, end: number) {
  for (const [n, t0] of r.open) r.notes.push({ t: t0, d: Math.max(0.02, end - t0), n });
  r.open.clear();
  r.notes.sort((a, b) => a.t - b.t);
  // bend ainda puxado no fim: a gravação termina com ele de volta ao meio
  const last = r.bends[r.bends.length - 1];
  if (last && last.v !== 0) r.bends.push({ t: Math.max(last.t, end), v: 0 });
}

/** Resultado de uma gravação da faixa do synth: notas tocadas entre `from` e `to` (s). */
export interface SynthTake { from: number; to: number; notes: SynthNote[]; bends: SynthBend[]; target: KeyTarget }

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
  /** Atraso da análise de pitch (sem a parte da alta qualidade). */
  private pitchLatency = 0;
  private tunerHq = false;

  private stream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micGen = 0;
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

  // synth do teclado (ao vivo e a faixa gravada)
  private moog: AudioWorkletNode | null = null;
  private moogOut: GainNode | null = null;
  private synth: SynthPatch | null = null;
  private synthBpm: number | undefined;
  /** Gravação solta do teclado (página Synths, sem projeto). */
  private freeRec: (KeyRec & { origin: number }) | null = null;
  private synthNotes: SynthNote[] = [];
  private synthRec: (KeyRec & { from: number; target: KeyTarget; done: (r: SynthTake) => void }) | null = null;
  private heldKeys = new Set<number>();
  // o teclado toca o synth ou escolhe as notas do coro (harmonizador no modo Teclado)
  keyTarget: KeyTarget = 'synth';
  private harmNotes: SynthNote[] = [];
  private noteEdits: NoteEdit[] = [];
  // teclas tocadas durante uma tomada do microfone (viram a faixa junto com a gravação)
  private takeRec: (KeyRec & { origin: number; target: KeyTarget }) | null = null;
  private lastTake: { target: KeyTarget; notes: SynthNote[]; bends: SynthBend[] } | null = null;
  private synthBends: SynthBend[] = [];
  private bendNow = 0; // posição atual do pitch bend ao vivo

  private settings: TuneSettings | null = null;
  private autotuneOn = true;
  private fxOn = true;
  private compare = false;     // A/B: true = original
  private volumeDb = 0;
  private monitorMic = false;
  private monitorDb = 0;
  private inputDb = 0;
  private irKey = '';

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
    const p = (async () => {
      // latencyHint 0 pede o menor buffer que o sistema aceitar (o navegador arredonda para o mínimo)
      const ctx = new AudioContext({ latencyHint: 0 });
      this.ctx = ctx;
      try {
        await this.build(ctx);
      } catch (e) {
        // inicialização pela metade: fecha este contexto e solta os nós, para a próxima tentativa começar limpa
        this.teardown(ctx);
        throw e;
      }
    })();
    this.initP = p;
    p.catch(() => { if (this.initP === p) this.initP = null; });
    return p;
  }

  /** Monta os nós no contexto novo (parte do init que pode falhar). */
  private async build(ctx: AudioContext) {
      await loadWorklet(ctx);
      this.inGain = ctx.createGain();
      this.inGain.gain.value = Math.pow(10, this.inputDb / 20);
      this.tunerFmin = this.settings ? fminOf(this.settings) : 70;
      this.tunerHq = this.mode === 'file';
      this.tuner = makeTuner(ctx, undefined, this.tunerFmin, undefined, this.tunerHq);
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
      this.moog = makeMoog(ctx);
      this.moogOut = ctx.createGain();
      this.moog.connect(this.moogOut);
      this.moogOut.connect(ctx.destination);
      if (this.synth) this.moog.port.postMessage({ type: 'patch', patch: synthToDsp(this.synth, this.synthBpm) });
      this.pushAll();
  }

  /** Desfaz uma inicialização que falhou: desconecta o que foi criado e fecha o contexto. */
  private teardown(ctx: AudioContext) {
    const nodes: (AudioNode | null)[] = [this.inGain, this.tuner, this.chain?.input ?? null, this.chain?.out ?? null, this.monitor,
      this.analyser, this.recorder, this.beatDelay, this.beatOut, this.moog, this.moogOut];
    for (const n of nodes) {
      if (!n) continue;
      try { n.disconnect(); } catch (e) { console.warn('YouTune: nó de áudio não desconectou', e); }
    }
    for (const w of [this.tuner, this.recorder, this.moog]) if (w) w.port.onmessage = null;
    this.inGain = null; this.tuner = null; this.chain = null; this.monitor = null; this.analyser = null;
    this.recorder = null; this.beatDelay = null; this.beatOut = null; this.moog = null; this.moogOut = null;
    if (this.ctx === ctx) this.ctx = null;
    if (ctx.state !== 'closed') ctx.close().catch((e) => console.warn('YouTune: o contexto de áudio não fechou', e));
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
    // o eco e o arpejador do synth seguem o BPM do projeto
    if (this.synth && this.moog && (!prev || prev.bpm !== s.bpm)) this.moog.port.postMessage({ type: 'patch', patch: synthToDsp(this.synth, s.bpm) });
    this.autotuneOn = flags.autotuneOn;
    this.fxOn = flags.fxOn;
    this.pushAll();
  }
  setCompare(on: boolean) { this.compare = on; this.pushAll(); this.emit(); }
  get comparing() { return this.compare; }

  setVolume(db: number) {
    this.volumeDb = db;
    this.applyMonitor();
  }
  setMonitorMic(on: boolean) { this.monitorMic = on; this.applyMonitor(); }
  /** Volume da voz no fone ao vivo (dB). Só o retorno: gravação e chamadas não mudam. */
  setMonitorVolume(db: number) { this.monitorDb = db; this.applyMonitor(); }
  setInputGain(db: number) {
    this.inputDb = db;   // guardado: vale também se o áudio ainda não foi iniciado
    if (this.inGain && this.ctx) this.inGain.gain.setTargetAtTime(Math.pow(10, db / 20), this.ctx.currentTime, 0.01);
  }

  private applyMonitor() {
    if (!this.monitor || !this.ctx) return;
    // arquivo: volume da reprodução; microfone: volume do fone (só com "Ouvir no fone" ligado)
    const db = this.mode === 'file' ? this.volumeDb : this.monitorMic ? this.monitorDb : -Infinity;
    const g = db > -40 ? Math.pow(10, db / 20) : 0;
    this.monitor.gain.setTargetAtTime(g, this.ctx.currentTime, 0.015);
    if (this.beatOut) {
      const b = this.volumeDb > -40 && this.beatVolDb > -40 ? Math.pow(10, (this.volumeDb + this.beatVolDb) / 20) : 0;
      this.beatOut.gain.setTargetAtTime(b, this.ctx.currentTime, 0.015);
    }
    if (this.moogOut) {
      const m = this.volumeDb > -40 ? Math.pow(10, this.volumeDb / 20) : 0;
      this.moogOut.gain.setTargetAtTime(m, this.ctx.currentTime, 0.015);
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

  /**
   * Troca o nó do autotune (a faixa da voz muda o tamanho dos buffers e o atraso).
   * No modo arquivo o coro e o Formant saem em alta qualidade (mais 0,12 s de
   * atraso, compensado no beat e nas faixas); no microfone, o atraso menor.
   */
  private rebuildTuner(fmin: number) {
    if (!this.ctx || !this.tuner || !this.inGain || !this.chain) return;
    const old = this.tuner;
    const hq = this.mode === 'file';
    const t = makeTuner(this.ctx, this.settings ? tunerMessage(this.settings, this.compare || !this.autotuneOn, this.synth) : undefined, fmin, undefined, hq);
    this.tunerHq = hq;
    t.port.onmessage = (e) => this.onTuner(e.data);
    if (this.keyTarget === 'coro' && this.heldKeys.size) t.port.postMessage({ type: 'hkeys', notes: [...this.heldKeys] });
    this.inGain.connect(t);
    t.connect(this.chain.input);
    this.inGain.disconnect(old);
    old.disconnect();
    old.port.onmessage = null;
    this.tuner = t;
    this.tunerFmin = fmin;
    if (this.playing && this.mode === 'file') this.startSeq(this.position());
  }

  private pushAll() {
    const s = this.settings;
    if (!s || !this.tuner || !this.chain) return;
    if (fminOf(s) !== this.tunerFmin) this.rebuildTuner(fminOf(s));
    this.tuner.port.postMessage(tunerMessage(s, this.compare || !this.autotuneOn, this.synth));
    const fx = this.fxOn && !this.compare;
    applyChain(this.chain, s, fx, true);
    // tamanho e escurecimento do reverb (o reverb é algorítmico: muda na hora)
    const irKey = s.revSize.toFixed(2) + '|' + s.revDamp.toFixed(0);
    if (irKey !== this.irKey) {
      this.irKey = irKey;
      this.chain.setReverb({ size: s.revSize, damp: s.revDamp });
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
      this.moog?.port.postMessage({ type: 'seqStop' });
      this.tuner?.port.postMessage({ type: 'hseqStop' });
      this.tuner?.port.postMessage({ type: 'eseqStop' });
      this.playing = false;
      this.offset = this.buffer ? this.buffer.duration : 0;
      if (this.synthRec) this.finishSynthRec(this.duration);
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
    this.startSeq(at);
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
      if ((this.beat || this.synthNotes.length) && this.playing) this.play(this.position());
      else if (this.playing) this.sendEdits(this.position());
    }
    this.emit();
  }

  private stopSource() {
    this.stopBeat();
    this.moog?.port.postMessage({ type: 'seqStop' });
    this.tuner?.port.postMessage({ type: 'hseqStop' });
    this.tuner?.port.postMessage({ type: 'eseqStop' });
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
    this.synthAllOff();
    this.mode = mode;
    if ((mode === 'file') !== this.tunerHq) this.rebuildTuner(this.tunerFmin);
    this.applyMonitor();
    this.emit();
  }

  async startMic(deviceId: string): Promise<string> {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('O navegador só libera o microfone em páginas seguras (https ou localhost).');
    }
    // cada pedido tem um número: se pedirem para parar (ou outro microfone) enquanto este ainda
    // prepara o áudio ou espera o navegador, ele é cancelado e o fluxo que chegar atrasado é desligado
    const gen = ++this.micGen;
    const cancelled = () => {
      const ab = new Error('Ligação do microfone cancelada.');
      ab.name = 'AbortError';
      return ab;
    };
    await this.init();
    if (gen !== this.micGen) throw cancelled();
    await this.setMode('mic');
    if (gen !== this.micGen) throw cancelled();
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
    if (gen !== this.micGen || this.mode !== 'mic' || !this.ctx || !this.inGain) {
      stream.getTracks().forEach((t) => t.stop());
      throw cancelled();
    }
    this.releaseStream();
    this.stream = stream;
    try {
      this.micSource = this.ctx.createMediaStreamSource(stream);
      this.micSource.connect(this.inGain);
      await this.ctx.resume();
    } catch (e) {
      // o fluxo já foi aberto: sem desligá-lo, o microfone ficaria aceso sem uso
      if (this.stream === stream) this.releaseStream();
      else stream.getTracks().forEach((t) => t.stop());
      this.micOn = false;
      this.emit();
      if ((e as DOMException).name === 'NotSupportedError') {
        const err = new Error('O navegador não conseguiu ligar este microfone ao áudio do site (taxa de amostragem diferente da saída de som). Escolha a mesma taxa (por exemplo 48 kHz) para o microfone e para a saída nas configurações de som do sistema.');
        err.name = 'NotSupportedError';
        throw err;
      }
      throw e;
    }
    if (gen !== this.micGen) {
      // desligado (ou trocado) enquanto o áudio retomava: não marca como ligado
      if (this.stream === stream) this.releaseStream();
      throw cancelled();
    }
    this.micOn = true;
    const track = stream.getAudioTracks()[0];
    // microfone desconectado (cabo, Bluetooth): desliga em vez de ficar "ligado" sem som.
    // O que já foi gravado é entregue (onInterruptedTake)
    if (track) track.addEventListener('ended', () => {
      if (this.stream !== stream) return;
      this.onMicLost?.(this.recording);
      void this.stopMic();
    });
    this.applyMonitor();
    this.emit();
    return track?.getSettings?.().deviceId || '';
  }

  private releaseStream() {
    if (this.micSource) { this.micSource.disconnect(); this.micSource = null; }
    if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; }
  }

  async stopMic() {
    this.micGen++;   // cancela um pedido de microfone que ainda esteja esperando o navegador
    // desligar no meio de uma gravação não pode perdê-la: ela é entregue como se tivesse sido parada
    const deliver = this.onInterruptedTake;
    const cut = this.recording && !this.finishing;
    const take = cut ? await this.stopRecording() : null;
    if (!cut && this.finishing) await this.finishing;
    if (this.beatPlaying) { this.stopBeat(); this.beatPlaying = false; }
    this.releaseStream();
    this.micOn = false;
    this.emit();
    if (cut) deliver?.(take);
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
      // com beat, a tomada começa no início do beat que você ouve (depois da saída de som)
      this.takeRec = { notes: [], open: new Map(), bends: [], origin: when + p.base + p.output, target: this.keyTarget };
    } else {
      this.recorder.port.postMessage({ type: 'start' });
      this.takeRec = { notes: [], open: new Map(), bends: [], origin: this.ctx.currentTime, target: this.keyTarget };
    }
    // teclas já seguradas quando a gravação começa entram no início
    for (const n of this.heldKeys) this.takeRec.open.set(n, 0);
    if (this.bendNow !== 0 && this.takeRec.target === 'synth') markBend(this.takeRec, this.bendNow, 0);
    this.lastTake = null;
    this.emit();
  }

  /** Quem recebe a gravação quando o microfone é desligado no meio dela (null = curta demais). */
  onInterruptedTake: ((buf: AudioBuffer | null) => void) | null = null;
  /** O microfone foi desconectado (não foi a pessoa que desligou). */
  onMicLost: ((recording: boolean) => void) | null = null;
  /** Gravação terminando agora (quem pediu para parar primeiro é quem recebe a tomada). */
  finishing: Promise<AudioBuffer | null> | null = null;

  /** Para a gravação e devolve a voz crua gravada (mono). */
  async stopRecording(): Promise<AudioBuffer | null> {
    if (this.finishing || !this.recording) return null;
    this.finishing = this.finishRecording();
    try { return await this.finishing; } finally { this.finishing = null; }
  }

  private async finishRecording(): Promise<AudioBuffer | null> {
    if (!this.recorder || !this.ctx) return null;
    await new Promise<void>((resolve) => {
      this.recDone = resolve;
      setTimeout(resolve, 1500);
      this.recorder!.port.postMessage({ type: 'stop' });
    });
    this.recDone = null;
    this.recording = false;
    const k = this.takeRec;
    this.takeRec = null;
    if (k) {
      closeKeys(k, Math.max(0, this.ctx.currentTime - k.origin));
      this.lastTake = k.notes.length ? { target: k.target, notes: k.notes, bends: k.target === 'synth' ? k.bends : [] } : null;
    }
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

  // ---------------------------------------------------------------- synth
  /** Som do synth (vale para o teclado e para o synth que segue a voz). */
  setSynth(p: SynthPatch, bpm = this.settings?.bpm) {
    this.synth = p;
    this.synthBpm = bpm;
    this.moog?.port.postMessage({ type: 'patch', patch: synthToDsp(p, bpm) });
    if (this.settings && this.tuner) this.tuner.port.postMessage(tunerMessage(this.settings, this.compare || !this.autotuneOn, p));
  }

  /** Faixa gravada no teclado. Se estiver tocando, passa a tocar a nova versão. */
  setSynthNotes(notes: SynthNote[], bends: SynthBend[] = []) {
    this.synthNotes = notes;
    this.synthBends = bends;
    if (this.playing && this.mode === 'file') this.startSeq(this.position());
  }

  /** Toca a faixa a partir de `pos` s, no mesmo atraso da voz que sai do autotune. */
  private startSeq(pos: number) {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const loop = this.loop && this.buffer ? this.buffer.duration : 0;
    const now = Math.round(this.ctx.currentTime * sr);
    const recT = this.synthRec ? this.synthRec.target : null;
    if (this.moog) {
      if (!this.synthNotes.length || recT === 'synth' || this.mode !== 'file') this.moog.port.postMessage({ type: 'seqStop' });
      else this.moog.port.postMessage({ type: 'seq', notes: this.synthNotes, bends: this.synthBends, start: now + Math.round(this.latency * sr), pos0: pos, loop });
    }
    if (this.tuner) {
      // os acordes entram junto com a voz no autotune (ele mesmo compensa o próprio atraso)
      if (!this.harmNotes.length || recT === 'coro' || this.mode !== 'file') this.tuner.port.postMessage({ type: 'hseqStop' });
      else this.tuner.port.postMessage({ type: 'hseq', notes: this.harmNotes, start: now, pos0: pos, loop });
    }
    this.sendEdits(pos, now);
  }

  /** Notas arrastadas no gráfico: valem a partir da posição `pos` do arquivo, que entra agora. */
  private sendEdits(pos: number, now?: number) {
    if (!this.tuner || !this.ctx) return;
    if (!this.noteEdits.length || this.mode !== 'file' || !this.playing) { this.tuner.port.postMessage({ type: 'eseqStop' }); return; }
    const sr = this.ctx.sampleRate;
    const start = now ?? Math.round(this.ctx.currentTime * sr);
    const loop = this.loop && this.buffer ? this.buffer.duration : 0;
    this.tuner.port.postMessage({ type: 'eseq', edits: this.noteEdits, start, pos0: pos, loop });
  }

  /** Notas editadas no gráfico. Se estiver tocando, passam a valer na hora. */
  setNoteEdits(edits: NoteEdit[]) {
    this.noteEdits = edits;
    if (this.playing && this.mode === 'file' && this.ctx) {
      // a posição de agora corresponde ao áudio que está entrando no autotune agora
      this.sendEdits(this.position(), Math.round(this.ctx.currentTime * this.ctx.sampleRate));
    }
  }

  /** Faixa de acordes do coro (harmonizador no modo Teclado). */
  setHarmNotes(notes: SynthNote[]) {
    this.harmNotes = notes;
    if (this.playing && this.mode === 'file') this.startSeq(this.position());
  }

  /** O que o teclado toca: o synth ou as notas do coro. Solta tudo ao trocar. */
  setKeyTarget(t: KeyTarget) {
    if (t === this.keyTarget) return;
    this.synthAllOff();
    this.keyTarget = t;
  }

  /** Teclas tocadas na última tomada do microfone (null se nenhuma). Lê uma vez só. */
  takeKeys() { const k = this.lastTake; this.lastTake = null; return k; }

  /** Pitch bend do synth tocado no teclado: −1 (abaixo) .. 1 (acima); o alcance vem do som. */
  synthBend(v: number) {
    if (this.keyTarget !== 'synth') return;
    v = Math.max(-1, Math.min(1, v));
    this.bendNow = v;
    this.moog?.port.postMessage({ type: 'bend', v });
    // gravando: o bend entra na faixa no mesmo instante em que as teclas entram
    const r = this.synthRec;
    if (r && r.target === 'synth' && this.playing) markBend(r, v, Math.max(0, this.position() - this.latency));
    const k = this.takeRec;
    if (k && k.target === 'synth' && this.recording && this.ctx) markBend(k, v, Math.max(0, this.ctx.currentTime - k.origin));
    if (this.freeRec && this.ctx) markBend(this.freeRec, v, this.ctx.currentTime - this.freeRec.origin);
  }

  /** Tecla do synth apertada (on = true) ou solta. Ao gravar, vira nota na faixa. */
  async synthKey(n: number, on: boolean) {
    if (on) {
      if (this.heldKeys.has(n)) return;
      this.heldKeys.add(n);
    } else {
      if (!this.heldKeys.has(n)) return;
      this.heldKeys.delete(n);
    }
    const target = this.keyTarget;
    const held = [...this.heldKeys];
    await this.init();
    if (on) await this.ctx!.resume();
    if (target === 'synth') this.moog?.port.postMessage({ type: on ? 'on' : 'off', n });
    else this.tuner?.port.postMessage({ type: 'hkeys', notes: held });
    const r = this.synthRec;
    // a voz que você ouve agora saiu do autotune `latency` s atrasada
    if (r && r.target === target && this.playing) markKey(r, n, on, Math.max(0, this.position() - this.latency));
    const k = this.takeRec;
    if (k && k.target === target && this.recording && this.ctx) markKey(k, n, on, Math.max(0, this.ctx.currentTime - k.origin));
    if (this.freeRec && this.ctx && target === 'synth') markKey(this.freeRec, n, on, this.ctx.currentTime - this.freeRec.origin);
    this.emit();
  }

  /** Solta todas as teclas (ao trocar de aba, perder o foco da janela, etc.). */
  synthAllOff() {
    for (const n of [...this.heldKeys]) void this.synthKey(n, false);
    this.heldKeys.clear();
    this.bendNow = 0;
    this.moog?.port.postMessage({ type: 'allOff' });
    this.tuner?.port.postMessage({ type: 'hkeys', notes: [] });
  }

  get synthRecording() { return !!this.synthRec; }

  get freeRecording() { return !!this.freeRec; }
  /** Grava só o que for tocado no teclado, sem áudio de projeto. */
  async startFreeRec() {
    await this.init();
    await this.ctx!.resume();
    this.freeRec = { notes: [], open: new Map(), bends: [], origin: this.ctx!.currentTime };
    markBend(this.freeRec, this.bendNow, 0);
    this.emit();
  }
  /** Notas tocadas, começando na primeira (o silêncio antes dela sai). */
  stopFreeRec(): { notes: SynthNote[]; bends: SynthBend[] } | null {
    const r = this.freeRec;
    if (!r || !this.ctx) return null;
    this.freeRec = null;
    closeKeys(r, this.ctx.currentTime - r.origin);
    this.emit();
    if (!r.notes.length) return null;
    const t0 = Math.max(0, r.notes[0].t - 0.03);
    const before = r.bends.filter((b) => b.t <= t0).pop();
    return {
      notes: r.notes.map((n) => ({ ...n, t: n.t - t0 })),
      bends: [...(before ? [{ t: 0, v: before.v }] : []), ...r.bends.filter((b) => b.t > t0).map((b) => ({ ...b, t: b.t - t0 }))],
    };
  }

  /**
   * Grava a faixa do synth tocando junto com o áudio do projeto, a partir da posição
   * atual. `done` recebe as notas e o trecho gravado quando parar (ou o áudio acabar).
   */
  async startSynthRec(done: (r: SynthTake) => void) {
    if (!this.buffer || this.synthRec) return;
    await this.init();
    if (this.mode !== 'file') await this.setMode('file');
    if (this.loop) this.setLoop(false);
    let from = this.position();
    if (from >= this.buffer.duration - 0.05) from = 0;
    this.synthRec = { from, notes: [], open: new Map(), bends: [], done, target: this.keyTarget };
    if (this.keyTarget === 'synth') markBend(this.synthRec, this.bendNow, from);
    await this.play(from);
    this.emit();
  }

  stopSynthRec() {
    if (!this.synthRec) return;
    const end = Math.max(0, this.position() - this.latency);
    this.pause();
    this.finishSynthRec(end);
  }

  private finishSynthRec(end: number) {
    const r = this.synthRec;
    if (!r) return;
    this.synthRec = null;
    closeKeys(r, end);
    r.done({ from: r.from, to: Math.max(r.from, end), notes: r.notes, bends: r.target === 'synth' ? r.bends : [], target: r.target });
    this.emit();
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
    if (m.type === 'ready') {
      const sr = m.sampleRate as number;
      this.latency = (m.latency as number) / sr;
      this.pitchLatency = ((m.alat as number) || (m.latency as number)) / sr;
      this.applyMonitor();
      return;
    }
    if (m.type !== 'pitch') return;
    // a análise do pitch não espera o Signalsmith: usa só o atraso do PSOLA
    const t = this.mode === 'file' ? Math.max(0, this.position() - this.pitchLatency) : (this.ctx ? this.ctx.currentTime : 0);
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
