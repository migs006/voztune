/*
 * Sons da mesa de DJ feitos por conta própria (sem gravação de ninguém): os 8 do sampler e
 * duas músicas de exemplo, para experimentar a mesa sem importar nada.
 */
const TAU = 2 * Math.PI;

function noise(seed: number) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s / 0x7fffffff) * 2 - 1; };
}
/** Gera `sec` segundos chamando f(t, i). */
function gen(sr: number, sec: number, f: (t: number, i: number) => number): Float32Array {
  const x = new Float32Array(Math.round(sec * sr));
  const out = Math.round(0.004 * sr);
  for (let i = 0; i < x.length; i++) x[i] = f(i / sr, i) * Math.min(1, (x.length - i) / out);
  return x;
}
const saw = (p: number) => 2 * (p - Math.floor(p + 0.5));

const kick = (sr: number, amp = 0.9) => gen(sr, 0.32, (t) => amp * Math.exp(-t / 0.1) * Math.sin(TAU * (48 * t + 5.5 * (1 - Math.exp(-t / 0.028)))));
function clap(sr: number, amp = 0.6) {
  const n = noise(11); let lp = 0, hp = 0;
  return gen(sr, 0.28, (t) => {
    const e = t < 0.03 ? Math.exp(-(t % 0.01) / 0.004) : Math.exp(-(t - 0.03) / 0.06);
    const v = n(); lp += (v - lp) * 0.45; hp += (lp - hp) * 0.1;
    return amp * 1.6 * e * (lp - hp);
  });
}
function hat(sr: number, len: number, amp = 0.2) {
  const n = noise(5); let p = 0;
  return gen(sr, len * 4, (t) => { const v = n(), y = v - p; p = v; return amp * 0.7 * Math.exp(-t / len) * y; });
}
function snare(sr: number) {
  const n = noise(23);
  return gen(sr, 0.25, (t) => 0.5 * Math.exp(-t / 0.07) * n() + 0.55 * Math.exp(-t / 0.05) * Math.sin(TAU * (185 * t + 1.2 * (1 - Math.exp(-t / 0.02)))));
}

export const SAMPLES: { name: string; make: (sr: number) => Float32Array }[] = [
  { name: 'Corneta', make: (sr) => { let lp = 0; const ph = [0, 0, 0]; return gen(sr, 0.95, (t) => {
    const gate = t < 0.12 || (t > 0.17 && t < 0.29) || t > 0.34 ? 1 : 0, f = 466 * (1 - 0.35 * Math.max(0, t - 0.75) / 0.2);
    let v = 0; [1, 1.26, 1.5].forEach((r, k) => { ph[k] += (f * r) / sr; v += saw(ph[k]); });
    lp += (v * gate - lp) * 0.35; return 0.26 * Math.tanh(1.5 * lp); }); } },
  { name: 'Sirene', make: (sr) => { let p = 0; return gen(sr, 1.6, (t) => { p += (650 + 450 * Math.sin(TAU * 1.9 * t)) / sr; return 0.4 * Math.tanh(2.2 * Math.sin(TAU * p)) * Math.min(1, t / 0.02) * Math.min(1, (1.6 - t) / 0.25); }); } },
  { name: 'Laser', make: (sr) => { let p = 0; return gen(sr, 0.4, (t) => { p += (140 + 3200 * Math.exp(-t / 0.07)) / sr; return 0.42 * Math.exp(-t / 0.15) * Math.tanh(3 * Math.sin(TAU * p)); }); } },
  { name: 'Subida', make: (sr) => { const n = noise(9); let a = 0, b = 0, p = 0; return gen(sr, 3.6, (t) => { const u = t / 3.6, k = 0.02 + 0.55 * u * u, v = n(); a += (v - a) * k; b += (a - b) * k * 0.5; p += (180 + 900 * u * u) / sr; return (0.75 * (a - b) + 0.12 * saw(p)) * u; }); } },
  { name: 'Impacto', make: (sr) => { const n = noise(31); let lp = 0; return gen(sr, 2.2, (t) => { lp += (n() - lp) * (0.02 + 0.4 * Math.exp(-t / 0.12)); return 0.8 * Math.exp(-t / 0.5) * Math.sin(TAU * (34 * t + 4 * (1 - Math.exp(-t / 0.07)))) + 0.7 * lp * Math.exp(-t / 0.45); }); } },
  { name: 'Palma', make: (sr) => clap(sr, 0.8) },
  { name: 'Bumbo', make: (sr) => kick(sr, 0.95) },
  { name: 'Caixa', make: snare },
];

export interface DemoTrack { id: string; name: string; bpm: number; style: 'house' | 'disco' }
export const DEMOS: DemoTrack[] = [
  { id: 'demo:house', name: 'Exemplo 1: house', bpm: 124, style: 'house' },
  { id: 'demo:disco', name: 'Exemplo 2: disco', bpm: 118, style: 'disco' },
];

/** Música de exemplo, 48 compassos: bateria, depois baixo, depois acordes, uma parada e tudo junto. */
export function demoTrack(d: DemoTrack, sr: number): { L: Float32Array; R: Float32Array } {
  const beat = 60 / d.bpm, bars = 48, n = Math.round(bars * 4 * beat * sr);
  const L = new Float32Array(n), R = new Float32Array(n);
  const put = (x: Float32Array, t: number, g: number, pan = 0) => {
    const s = Math.round(t * sr), gl = g * Math.min(1, 1 - pan), gr = g * Math.min(1, 1 + pan);
    for (let i = 0, e = Math.min(x.length, n - s); i < e; i++) { L[s + i] += x[i] * gl; R[s + i] += x[i] * gr; }
  };
  const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
  const memo = new Map<string, Float32Array>();
  const once = (k: string, f: () => Float32Array) => { let x = memo.get(k); if (!x) memo.set(k, (x = f())); return x; };
  const bass = (m: number, len: number) => once(`b${m}/${len}`, () => { let p = 0, a = 0, b = 0; return gen(sr, len, (t) => {
    p += hz(m) / sr; const k = 0.03 + 0.12 * Math.exp(-t / 0.08); a += (saw(p) - a) * k; b += (a - b) * k;
    return 0.5 * b * Math.min(1, t / 0.004) + 0.22 * Math.sin(TAU * p) * Math.min(1, t / 0.004); }); });
  const chord = (ms: number[], len: number, bright: number) => once(`c${ms}/${len}`, () => { const ph = ms.flatMap(() => [0, 0.4]); let a = 0; return gen(sr, len, (t) => {
    let v = 0; ms.forEach((m, k) => { ph[2 * k] += hz(m) * 1.003 / sr; ph[2 * k + 1] += hz(m) * 0.997 / sr; v += saw(ph[2 * k]) + saw(ph[2 * k + 1]); });
    a += (v - a) * bright * (0.25 + 0.75 * Math.exp(-t / 0.12)); return 0.055 * a * Math.min(1, t / 0.006) * Math.exp(-t / (len * 0.6)); }); });
  const K = kick(sr), CL = clap(sr), H = hat(sr, 0.018), O = hat(sr, 0.07, 0.17);
  // as duas estão em Lá menor: combinam uma com a outra
  const prog = d.style === 'house'
    ? [{ b: 33, c: [57, 60, 64, 67] }, { b: 29, c: [57, 60, 65, 69] }, { b: 24 + 12, c: [55, 60, 64, 67] }, { b: 31, c: [55, 59, 62, 67] }]
    : [{ b: 33, c: [60, 64, 69] }, { b: 38, c: [62, 65, 69] }, { b: 31, c: [59, 62, 67] }, { b: 36, c: [60, 64, 67] }];
  for (let bar = 0; bar < bars; bar++) {
    const part = Math.floor(bar / 8), t0 = bar * 4 * beat, h = prog[bar % 4];
    const drums = part !== 4, withBass = part >= 1 && part < 5 && part !== 4, chords = part >= 2 && part < 6;
    for (let b = 0; b < 4; b++) {
      const t = t0 + b * beat;
      if (drums) { put(K, t, 0.8); if (b % 2 === 1) put(CL, t, 0.5); put(O, t + beat / 2, 1, 0.2); }
      if (drums || bar % 8 >= 4) for (let q = 0; q < 4; q++) put(H, t + (q * beat) / 4, q % 2 ? 0.7 : 0.45, -0.25);
      if (withBass) {
        if (d.style === 'house') { put(bass(h.b + 12, beat * 0.42), t + beat / 2, 0.75); if (b === 3) put(bass(h.b + 24, beat * 0.2), t + beat * 0.75, 0.6); }
        else { put(bass(h.b + 12, beat * 0.4), t, 0.65); put(bass(h.b + 24, beat * 0.4), t + beat / 2, 0.65); }
      }
      if (chords) {
        if (d.style === 'house') { if (b === 0 || b === 2) put(chord(h.c, beat * 0.9, 0.3), t + (b === 2 ? beat / 2 : 0), 0.9, b ? 0.15 : -0.15); }
        else put(chord(h.c, beat * 0.45, 0.45), t + beat / 2, 0.9, b % 2 ? 0.25 : -0.25);
      }
    }
  }
  let pk = 0;
  for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0; i < n; i++) { L[i] *= 0.7 / pk; R[i] *= 0.7 / pk; }
  return { L, R };
}
