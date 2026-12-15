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
  module.exports = { NOTE_NAMES, NOTE_NAMES_PT, SCALES, scaleNotes, midiToNoteName, detectKey, detectTempo };
}
