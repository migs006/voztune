/* Teoria musical: notas, escalas e detecção automática de tom. */
'use strict';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTE_NAMES_PT = ['Dó', 'Dó#', 'Ré', 'Ré#', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Lá#', 'Si'];

const SCALES = {
  chromatic:     { label: 'Cromática (todas as notas)', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  major:         { label: 'Maior', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor:         { label: 'Menor natural', steps: [0, 2, 3, 5, 7, 8, 10] },
  harmonicMinor: { label: 'Menor harmônica', steps: [0, 2, 3, 5, 7, 8, 11] },
  majorPent:     { label: 'Pentatônica maior', steps: [0, 2, 4, 7, 9] },
  minorPent:     { label: 'Pentatônica menor', steps: [0, 3, 5, 7, 10] },
  blues:         { label: 'Blues', steps: [0, 3, 5, 6, 7, 10] },
  dorian:        { label: 'Dórico', steps: [0, 2, 3, 5, 7, 9, 10] },
  phrygian:      { label: 'Frígio', steps: [0, 1, 3, 5, 7, 8, 10] },
  mixolydian:    { label: 'Mixolídio', steps: [0, 2, 4, 5, 7, 9, 10] },
  custom:        { label: 'Personalizada (clique nas notas)', steps: null },
};

/** Vetor de 12 booleanos (índice 0 = C) com as notas permitidas. */
function scaleNotes(key, scaleId) {
  const allowed = new Array(12).fill(false);
  const sc = SCALES[scaleId];
  if (!sc || !sc.steps) return allowed;
  for (const s of sc.steps) allowed[(key + s) % 12] = true;
  return allowed;
}

/** Ex.: 57.3 -> { name: 'A3', cents: 30 } */
function midiToNoteName(midi) {
  const r = Math.round(midi);
  const pc = ((r % 12) + 12) % 12;
  const octave = Math.floor(r / 12) - 1;
  return { name: NOTE_NAMES[pc] + octave, pc, cents: Math.round((midi - r) * 100) };
}

// Perfis de Krumhansl-Kessler (peso de cada grau da escala em músicas no tom)
const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function pearson(a, b) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    num += x * y; da += x * x; db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/**
 * Recebe um histograma de 12 classes de altura (tempo cantado em cada nota)
 * e devolve o tom mais provável. Com poucas notas cantadas, relativo maior/menor
 * podem empatar: o resultado é uma sugestão.
 */
function detectKey(hist) {
  let best = null;
  for (let key = 0; key < 12; key++) {
    for (const [mode, profile] of [['major', KK_MAJOR], ['minor', KK_MINOR]]) {
      const rotated = new Array(12);
      for (let i = 0; i < 12; i++) rotated[(i + key) % 12] = profile[i];
      const score = pearson(hist, rotated);
      if (!best || score > best.score) best = { key, mode, score };
    }
  }
  return best;
}

/** Quais das 12 notas o tom usa. Relativos (Lá menor e Dó maior) usam as mesmas. */
function sameNotes(keyA, scaleA, keyB, scaleB) {
  const a = scaleNotes(keyA, scaleA), b = scaleNotes(keyB, scaleB);
  return a.every((v, i) => v === b[i]);
}

/**
 * Tons mais prováveis, do melhor para o pior, um por conjunto de notas (12 no total).
 * confidence (0..1): folga do primeiro para o segundo, já que o ouvido só percebe o
 * erro quando as notas do tom são outras.
 */
function rankKeys(hist) {
  const total = hist.reduce((s, v) => s + v, 0);
  if (!(total > 0)) return [];
  const sets = [];
  for (let key = 0; key < 12; key++) {
    const rel = (key + 9) % 12; // menor relativa
    const rot = (profile, root) => { const r = new Array(12); for (let i = 0; i < 12; i++) r[(i + root) % 12] = profile[i]; return r; };
    const maj = pearson(hist, rot(KK_MAJOR, key)), min = pearson(hist, rot(KK_MINOR, rel));
    // quanto do que foi cantado já cai nas notas do tom: é o que decide se a correção soa certa
    const notes = scaleNotes(key, 'major');
    let inside = 0;
    for (let i = 0; i < 12; i++) if (notes[i]) inside += hist[i];
    inside /= total;
    const best = Math.max(maj, min);
    sets.push({ key: maj > min ? key : rel, mode: maj > min ? 'major' : 'minor', score: 0.5 * best + inside, inside });
  }
  sets.sort((a, b) => b.score - a.score);
  const gap = sets[0].score - sets[1].score;
  return sets.map((s, i) => ({ key: s.key, mode: s.mode, inside: s.inside, confidence: i ? 0 : Math.max(0, Math.min(1, gap / 0.2)) }));
}

/** Soma no histograma uma nota cantada (MIDI com fração), dividida entre os dois semitons vizinhos. */
function addPitch(hist, midi, weight) {
  const lo = Math.floor(midi), f = midi - lo;
  hist[((lo % 12) + 12) % 12] += weight * (1 - f) * (1 - f);
  hist[(((lo + 1) % 12) + 12) % 12] += weight * f * f;
}

/**
 * Histograma da voz: notas sustentadas pesam mais que escorregões e notas de passagem.
 * midi: uma leitura a cada hop segundos (NaN = sem voz).
 */
function voiceHist(midi, hop) {
  const hist = new Array(12).fill(0);
  const w = Math.max(1, Math.round(0.04 / hop));
  let voiced = 0;
  for (let i = 0; i < midi.length; i++) {
    const m = midi[i];
    if (!(m === m)) continue;
    voiced++;
    const a = midi[i - w], b = midi[i + w];
    const slope = a === a && b === b && a !== undefined && b !== undefined ? Math.abs(b - a) : 1;
    addPitch(hist, m, 1 / (1 + Math.pow(slope / 0.5, 2)));
  }
  return { hist, seconds: voiced * hop };
}

/** FFT simples (radix 2, no lugar). */
function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, st = -2 * Math.PI / len;
    const cr = new Float64Array(h), ci = new Float64Array(h);
    for (let k = 0; k < h; k++) { cr[k] = Math.cos(st * k); ci[k] = Math.sin(st * k); }
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
      const p = i + k, q = p + h;
      const xr = re[q] * cr[k] - im[q] * ci[k], xi = re[q] * ci[k] + im[q] * cr[k];
      re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi;
    }
  }
}

/**
 * Tom de um instrumental: energia de cada nota (picos do espectro entre 50 e 2000 Hz) ao
 * longo da música. Devolve a lista de rankKeys, ou null se não houver melodia (só bateria).
 */
function detectBeatKey(x, sr) {
  const dec = Math.max(1, Math.floor(sr / 11025)), fs = sr / dec, N = 8192;
  const len = Math.floor(x.length / dec);
  if (len < N) return null;
  const y = new Float32Array(len);
  for (let i = 0; i < len; i++) { let s = 0; for (let k = 0; k < dec; k++) s += x[i * dec + k]; y[i] = s / dec; }
  // no máximo ~90 janelas espalhadas pela música inteira
  const frames = Math.min(90, Math.max(1, Math.floor((len - N) / (N / 2)) + 1));
  const step = frames > 1 ? (len - N) / (frames - 1) : 0;
  const hist = new Array(12).fill(0);
  const re = new Float64Array(N), im = new Float64Array(N), mag = new Float64Array(N / 2);
  const k0 = Math.ceil(50 * N / fs), k1 = Math.min(N / 2 - 2, Math.floor(2000 * N / fs));
  // quanto da energia acima do bumbo e do 808 está em notas (bateria é quase só ruído ali)
  const tone = [], km = Math.ceil(180 * N / fs);
  let used = 0;
  for (let f = 0; f < frames; f++) {
    const o = Math.floor(f * step);
    for (let i = 0; i < N; i++) { re[i] = y[o + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; }
    fftInPlace(re, im);
    let max = 0, sum = 0;
    for (let k = k0 - 1; k <= k1 + 1; k++) { mag[k] = Math.hypot(re[k], im[k]); if (mag[k] > max) max = mag[k]; sum += mag[k]; }
    if (max < 0.05) continue; // silêncio
    used++;
    const mean = sum / (k1 - k0 + 3);
    const fr = new Array(12).fill(0);
    let fs2 = 0;
    for (let k = k0; k <= k1; k++) {
      const m = mag[k];
      if (m < mean * 4 || m < max * 0.03 || m <= mag[k - 1] || m < mag[k + 1]) continue;
      const den = mag[k - 1] - 2 * m + mag[k + 1];
      const fq = (k + (den < 0 ? 0.5 * (mag[k - 1] - mag[k + 1]) / den : 0)) * fs / N;
      const v = Math.sqrt(m / max);
      addPitch(fr, 69 + 12 * Math.log2(fq / 440), v);
      fs2 += v;
    }
    let hiMax = 0, hiSum = 0, peaks = 0;
    for (let k = km; k <= k1; k++) { hiSum += mag[k]; if (mag[k] > hiMax) hiMax = mag[k]; }
    const floor = Math.max(4 * hiSum / (k1 - km + 1), hiMax * 0.03);
    for (let k = km + 1; k < k1; k++) if (mag[k] >= floor && mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) peaks += mag[k - 1] + mag[k] + mag[k + 1];
    tone.push(hiSum > 0 ? peaks / hiSum : 0);
    if (fs2 > 0) for (let i = 0; i < 12; i++) hist[i] += fr[i] / fs2;
  }
  // medido em músicas reais: só bateria (até com bumbo afinado) fica até 0,14; com melodia, de 0,18 para cima
  if (!used || tone.sort((a, b) => a - b)[tone.length >> 1] < 0.16) return null;
  const r = rankKeys(hist);
  return r.length ? r : null;
}

/**
 * Andamento (BPM) de um beat: força dos ataques a cada 10 ms (subidas de energia no
 * grave e no total) e autocorrelação dela entre 60 e 200 BPM. Uma preferência suave
 * por ~120 BPM resolve o "70 ou 140?" como os detectores comuns fazem.
 * Devolve { bpm, confidence } (confidence 0..1) ou null se não houver ritmo claro.
 */
function detectTempo(x, sr) {
  const hop = Math.max(1, Math.round(sr * 0.01));
  const nF = Math.floor(x.length / hop);
  if (nF < 400) return null; // menos de 4 s
  const aLow = Math.exp(-2 * Math.PI * 150 / sr);
  let low = 0;
  const eAll = new Float64Array(nF), eLow = new Float64Array(nF);
  for (let f = 0; f < nF; f++) {
    let sa = 0, sl = 0;
    for (let i = f * hop, e = i + hop; i < e; i++) {
      const v = x[i];
      low = (1 - aLow) * v + aLow * low;
      sa += v * v; sl += low * low;
    }
    eAll[f] = Math.log10(1e-10 + sa / hop);
    eLow[f] = Math.log10(1e-10 + sl / hop);
  }
  const on = new Float64Array(nF);
  let mean = 0;
  for (let f = 1; f < nF; f++) {
    on[f] = Math.max(0, eAll[f] - eAll[f - 1]) + Math.max(0, eLow[f] - eLow[f - 1]);
    mean += on[f];
  }
  mean /= nF;
  for (let f = 0; f < nF; f++) on[f] -= mean;
  let r0 = 0;
  for (let f = 0; f < nF; f++) r0 += on[f] * on[f];
  if (r0 <= 1e-12) return null;
  const ac = (lag) => { let s = 0; for (let f = lag; f < nF; f++) s += on[f] * on[f - lag]; return s / r0; };
  const minLag = Math.floor(60 / 200 / 0.01), maxLag = Math.ceil(60 / 60 / 0.01);
  const acv = new Float64Array(2 * maxLag + 2);
  for (let l = 1; l < acv.length && l < nF; l++) acv[l] = ac(l);
  let best = -1, bestS = -Infinity;
  for (let l = minLag; l <= maxLag; l++) {
    const bpm = 6000 / l;
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
    const s = (acv[l] + 0.5 * (acv[2 * l] || 0)) * prior;
    if (s > bestS) { bestS = s; best = l; }
  }
  if (best < 0 || acv[best] <= 0.05) return null;
  const a = acv[best - 1], b = acv[best], c = acv[best + 1];
  const den = a - 2 * b + c;
  const lag = best + (den < 0 ? 0.5 * (a - c) / den : 0);
  return { bpm: Math.round(6000 / lag), confidence: Math.min(1, b) };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { NOTE_NAMES, NOTE_NAMES_PT, SCALES, scaleNotes, midiToNoteName, detectKey, sameNotes, rankKeys, addPitch, voiceHist, detectBeatKey, detectTempo };
}
