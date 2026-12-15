/*
 * Cadeia de efeitos em Web Audio (depois do autotune):
 *
 *  autotune (mono) -> EQ (HP, corpo, presença, ar, LP) -> saturação -> compressor -> voz
 *  voz -> centro ----------------------------\
 *  voz -> dobra (2 cópias moduladas L/R) ------> soma estéreo -> master
 *  soma -> delay ping-pong ------------------/
 *  soma -> pre-delay -> reverb (convolução) -/
 *  master -> limitador -> volume -> [retorno p/ fone] + [gravador]
 */
'use strict';

class VocalChain {
  constructor(ctx) {
    this.ctx = ctx;
    const c = ctx;

    this.input = c.createGain();

    // ---- EQ / timbre
    this.hp = this._biquad('highpass', 80, 0.707);
    this.body = this._biquad('lowshelf', 200, 0.707);
    this.presence = this._biquad('peaking', 3500, 0.9);
    this.air = this._biquad('highshelf', 10000, 0.707);
    this.lp = this._biquad('lowpass', 20000, 0.707);
    this.shaper = c.createWaveShaper();
    this.shaper.oversample = '4x';
    this.driveGain = c.createGain();
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -20;
    this.comp.knee.value = 8;
    this.comp.ratio.value = 3;
    this.comp.attack.value = 0.005;
    this.comp.release.value = 0.15;
    this.voice = c.createGain();

    this.input.connect(this.hp);
    this.hp.connect(this.body);
    this.body.connect(this.presence);
    this.presence.connect(this.air);
    this.air.connect(this.lp);
    this.lp.connect(this.shaper);
    this.shaper.connect(this.driveGain);
    this.driveGain.connect(this.comp);
    this.comp.connect(this.voice);

    // ---- soma estéreo
    this.sum = c.createGain();
    this.sum.channelCount = 2;
    this.sum.channelCountMode = 'explicit';
    this.center = c.createStereoPanner();
    this.voice.connect(this.center);
    this.center.connect(this.sum);

    // ---- dobra de voz: duas cópias com atraso curto modulado (desafinação leve)
    this.dblOut = c.createGain();
    this.dblOut.gain.value = 0;
    this.dblVoices = [
      { base: 0.019, rate: 0.31, side: -1 },
      { base: 0.027, rate: 0.43, side: 1 },
    ].map((v) => {
      const d = c.createDelay(0.1);
      d.delayTime.value = v.base;
      const lfo = c.createOscillator();
      lfo.frequency.value = v.rate;
      const depth = c.createGain();
      depth.gain.value = 0;
      lfo.connect(depth);
      depth.connect(d.delayTime);
      lfo.start();
      const tone = this._biquad('lowpass', 9000, 0.707);
      const pan = c.createStereoPanner();
      this.voice.connect(d);
      d.connect(tone);
      tone.connect(pan);
      pan.connect(this.dblOut);
      return Object.assign(v, { delay: d, lfo, depth, pan });
    });
    this.dblOut.connect(this.sum);

    // ---- master
    this.master = c.createGain();
    this.sum.connect(this.master);

    // ---- delay ping-pong
    this.delaySend = c.createGain();
    this.delaySend.channelCount = 1;
    this.delaySend.channelCountMode = 'explicit';
    this.delaySend.gain.value = 0;
    this.delayHP = this._biquad('highpass', 180, 0.707);
    this.delayLP = this._biquad('lowpass', 5000, 0.707);
    this.dL = c.createDelay(2.5);
    this.dR = c.createDelay(2.5);
    this.fbL = c.createGain();
    this.fbR = c.createGain();
    this.fbLP = this._biquad('lowpass', 5000, 0.707);
    this.merger = c.createChannelMerger(2);
    this.sum.connect(this.delaySend);
    this.delaySend.connect(this.delayHP);
    this.delayHP.connect(this.delayLP);
    this.delayLP.connect(this.dL);
    this.dL.connect(this.fbL);
    this.fbL.connect(this.dR);
    this.dR.connect(this.fbLP);
    this.fbLP.connect(this.fbR);
    this.fbR.connect(this.dL);
    this.dL.connect(this.merger, 0, 0);
    this.dR.connect(this.merger, 0, 1);
    this.merger.connect(this.master);
    this.feedback = 0.25;

    // ---- reverb
    this.revSend = c.createGain();
    this.revSend.gain.value = 0;
    this.preDelay = c.createDelay(0.5);
    this.revHP = this._biquad('highpass', 200, 0.707);
    this.convolver = c.createConvolver();
    this.sum.connect(this.revSend);
    this.revSend.connect(this.preDelay);
    this.preDelay.connect(this.revHP);
    this.revHP.connect(this.convolver);
    this.convolver.connect(this.master);
    this._irKey = '';

    // ---- saída
    this.limiter = c.createDynamicsCompressor();
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.1;
    // segurança final: linear até 0,8 e satura suavemente até no máximo ~0,95
    this.clipper = c.createWaveShaper();
    this.clipper.oversample = '2x';
    const n = 4096, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
      curve[i] = a <= 0.8 ? x : Math.sign(x) * (0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2));
    }
    this.clipper.curve = curve;
    this.output = c.createGain();
    this.master.connect(this.limiter);
    this.limiter.connect(this.output);

    this.output.connect(this.clipper);
    this.out = this.clipper;

    this.setDrive(0);
  }

  _biquad(type, freq, Q) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = Q;
    return f;
  }

  _set(param, value) {
    // rampa curta para não estalar ao mexer nos controles
    const t = this.ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.linearRampToValueAtTime(value, t + 0.03);
  }

  setEQ({ hp, body, presence, air, lp }) {
    if (hp !== undefined) this._set(this.hp.frequency, hp);
    if (body !== undefined) this._set(this.body.gain, body);
    if (presence !== undefined) this._set(this.presence.gain, presence);
    if (air !== undefined) this._set(this.air.gain, air);
    if (lp !== undefined) this._set(this.lp.frequency, lp);
  }

  /** drive 0..100: saturação suave (tanh) com ganho unitário para sinais baixos. */
  setDrive(drive) {
    if (drive <= 0) {
      this.shaper.curve = null; // passa direto
      this._set(this.driveGain.gain, 1);
      return;
    }
    const g = 1 + (drive / 100) * 20;
    const n = 2048;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(g * x) / g;
    }
    this.shaper.curve = curve;
    this._set(this.driveGain.gain, 1 + drive / 100);
  }

  /** amount 0..100, detune em cents, width 0..100 */
  setDoubler({ amount, detune, width }) {
    if (amount !== undefined) this._set(this.dblOut.gain, (amount / 100) * 0.8);
    for (const v of this.dblVoices) {
      if (detune !== undefined) {
        // atraso modulado por senoide: desvio de pitch = 2*pi*f*profundidade
        const depth = (Math.pow(2, detune / 1200) - 1) / (2 * Math.PI * v.rate);
        this._set(v.depth.gain, Math.min(depth, v.base * 0.9));
      }
      if (width !== undefined) this._set(v.pan.pan, v.side * (width / 100));
    }
  }

  setDelay({ time, feedback, tone, mix }) {
    if (time !== undefined) {
      const t = Math.min(2.4, Math.max(0.01, time));
      this._set(this.dL.delayTime, t);
      this._set(this.dR.delayTime, t);
    }
    if (feedback !== undefined) {
      const fb = Math.min(0.9, feedback / 100);
      this._set(this.fbL.gain, fb);
      this._set(this.fbR.gain, fb);
    }
    if (tone !== undefined) {
      this._set(this.delayLP.frequency, tone);
      this._set(this.fbLP.frequency, tone);
    }
    if (mix !== undefined) this._set(this.delaySend.gain, mix / 100);
  }

  setReverb({ size, damp, predelay, mix }) {
    if (predelay !== undefined) this._set(this.preDelay.delayTime, predelay / 1000);
    if (mix !== undefined) this._set(this.revSend.gain, (mix / 100) * 0.9);
    if (size !== undefined && damp !== undefined) {
      const key = size.toFixed(2) + '|' + damp.toFixed(0);
      if (key !== this._irKey) {
        this._irKey = key;
        this.convolver.buffer = makeImpulseResponse(this.ctx, size, damp / 100);
      }
    }
  }

  setOutput(db) {
    this._set(this.output.gain, Math.pow(10, db / 20));
  }
}

/**
 * Resposta ao impulso sintética: ruído estéreo com decaimento exponencial
 * (cai 60 dB em `seconds`) e filtro passa-baixas que fecha com o tempo
 * (damping: caudas mais escuras, como salas reais).
 */
function makeImpulseResponse(ctx, seconds, damping) {
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.floor(sr * seconds));
  const buf = ctx.createBuffer(2, len, sr);
  const fStart = 14000;
  const fEnd = 14000 + (1200 - 14000) * damping;
  const fade = Math.floor(sr * 0.002);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    let seed = ch ? 987654321 : 123456789;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const noise = seed / 4294967296 * 2 - 1;
      const t = i / sr;
      const fc = fStart * Math.pow(fEnd / fStart, t / seconds);
      const a = Math.exp(-2 * Math.PI * Math.min(fc, sr * 0.45) / sr);
      lp = (1 - a) * noise + a * lp;
      let env = Math.exp(-6.9078 * t / seconds);
      if (i < fade) env *= i / fade;
      data[i] = lp * env;
    }
  }
  return buf;
}
