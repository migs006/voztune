// Executa o AudioWorklet do autotune fora do navegador (Node) para testes.
'use strict';
const path = require('path');

function loadProcessors(sr) {
  const registry = {};
  const messages = [];
  global.sampleRate = sr;
  global.AudioWorkletProcessor = class {
    constructor() {
      this.port = { postMessage: (m) => messages.push(m), onmessage: null };
    }
  };
  global.registerProcessor = (name, cls) => { registry[name] = cls; };
  // biblioteca de pitch shift de alta qualidade (no navegador vem junto com o worklet)
  if (!global.SignalsmithStretch) {
    const src = require('fs').readFileSync(path.join(__dirname, '../js/vendor/signalsmith-stretch.js'), 'utf8');
    global.SignalsmithStretch = new Function(src + '\nreturn SignalsmithStretch;')();
  }
  delete require.cache[require.resolve(path.join(__dirname, '../js/dsp-worklet.js'))];
  const { autotuneWorkletSource } = require('../js/dsp-worklet.js');
  autotuneWorkletSource();
  return { registry, messages };
}

function createAutotune(sr, params, fmin, extra) {
  const { registry, messages } = loadProcessors(sr);
  const po = Object.assign(fmin ? { fmin } : {}, extra || {});
  const proc = new registry['autotune-processor'](Object.keys(po).length ? { processorOptions: po } : undefined);
  if (params) proc.port.onmessage({ data: Object.assign({ type: 'params' }, params) });
  return { proc, messages };
}

// Processa um Float32Array inteiro em blocos de 128 e devolve a saída.
function run(proc, x) {
  const B = 128;
  const y = new Float32Array(x.length);
  const outCh = new Float32Array(B);
  for (let i = 0; i + B <= x.length; i += B) {
    const inCh = x.subarray(i, i + B);
    proc.process([[inCh]], [[outCh]]);
    y.set(outCh, i);
  }
  return y;
}

// Voz sintética: trem de pulsos glotais (dente de serra limitado em banda,
// harmônicos com 1/k) passando por 3 formantes. f0 pode variar no tempo.
function synthVoice(sr, seconds, f0fn, opts = {}) {
  const N = Math.floor(sr * seconds);
  const x = new Float32Array(N);
  let phase = 0;
  const formants = opts.formants || [[700, 80], [1220, 90], [2600, 120]];
  const filters = formants.map(([f, bw]) => {
    const r = Math.exp(-Math.PI * bw / sr);
    const th = 2 * Math.PI * f / sr;
    return { a1: -2 * r * Math.cos(th), a2: r * r, g: 1 - r, y1: 0, y2: 0 };
  });
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const f0 = f0fn(t);
    phase += f0 / sr;
    if (phase >= 1) phase -= 1;
    let s = 0;
    const K = Math.floor((sr / 2) * 0.9 / f0);
    for (let k = 1; k <= Math.min(K, 40); k++) s += Math.sin(2 * Math.PI * k * phase) / k;
    let v = 0;
    for (const f of filters) {
      const y = f.g * s - f.a1 * f.y1 - f.a2 * f.y2;
      f.y2 = f.y1; f.y1 = y;
      v += y;
    }
    x[i] = v;
  }
  // normaliza para pico 0.3 (~ -10 dBFS)
  let pk = 0;
  for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(x[i]));
  const g = 0.3 / pk;
  const noise = opts.noise || 0;
  for (let i = 0; i < N; i++) x[i] = x[i] * g + noise * rnd();
  return x;
}

// Medidor independente: autocorrelação normalizada (NSDF) em taxa cheia,
// procurando o período perto do esperado (evita confusão de oitava no teste).
function measurePitch(x, sr, start, len, fExpected) {
  const tMin = Math.floor(sr / (fExpected * 1.35));
  const tMax = Math.ceil(sr / (fExpected / 1.35));
  let best = -1, bv = -Infinity;
  const vals = {};
  for (let tau = tMin - 1; tau <= tMax + 1; tau++) {
    let acf = 0, m = 0;
    for (let j = 0; j < len; j++) {
      const a = x[start + j], b = x[start + j + tau];
      acf += a * b;
      m += a * a + b * b;
    }
    const v = m > 0 ? 2 * acf / m : 0;
    vals[tau] = v;
    if (tau >= tMin && tau <= tMax && v > bv) { bv = v; best = tau; }
  }
  const a = vals[best - 1], b = vals[best], c = vals[best + 1];
  const den = a - 2 * b + c;
  const off = den < 0 ? 0.5 * (a - c) / den : 0;
  return { f: sr / (best + off), clarity: bv };
}

function rms(x, start, len) {
  let s = 0;
  for (let i = start; i < start + len; i++) s += x[i] * x[i];
  return Math.sqrt(s / len);
}

const cents = (f, ref) => 1200 * Math.log2(f / ref);
const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// Autotune no modo de alta qualidade, já com o Signalsmith carregado.
async function createAutotuneHQ(sr, params, fmin) {
  const r = createAutotune(sr, params, fmin, { hq: true });
  for (let i = 0; i < 200 && !r.messages.some((m) => m.type === 'hqready'); i++) await new Promise((ok) => setTimeout(ok, 5));
  return r;
}

module.exports = { loadProcessors, createAutotune, createAutotuneHQ, run, synthVoice, measurePitch, rms, cents, midiToHz };
