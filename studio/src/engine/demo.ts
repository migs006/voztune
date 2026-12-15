/*
 * Voz de exemplo gerada no próprio navegador: uma melodia em Lá menor cantada
 * com a vogal "a", propositalmente desafinada (notas fora do centro, escorregões
 * e vibrato), para mostrar o Auto-Tune funcionando sem precisar gravar nada.
 */
const SR = 44100;

// [nota MIDI, duração (s), desafinação (cents), escorregão inicial (semitons)]
const MELODY: [number, number, number, number][] = [
  [57, 0.55, -28, -0.8], [60, 0.45, 35, 0], [62, 0.5, -40, -0.6], [64, 1.1, 22, 0],
  [62, 0.4, -30, 0.5], [60, 0.45, 38, 0], [59, 0.5, -25, -0.4], [57, 1.3, 30, -1.2],
  [64, 0.5, -35, -0.7], [67, 0.45, 28, 0], [65, 0.5, -42, 0.4], [64, 0.9, 25, 0],
  [62, 0.5, 40, -0.5], [60, 0.45, -33, 0], [62, 0.45, 30, 0], [57, 1.6, -26, -1],
];
const GAP = 0.07;

const FORMANTS = [[800, 130, 0.9], [1150, 150, 0.45], [2900, 220, 0.2], [3900, 260, 0.08]] as const;

/* Envelope espectral: fonte glotal (cai com a frequência) + ressonâncias da vogal.
   A fundamental fica forte, como numa voz real. */
function formantGain(f: number) {
  let g = 0;
  for (const [fc, bw, a] of FORMANTS) g += a / (1 + ((f - fc) / bw) ** 2);
  return g + 0.45 * Math.exp(-f / 1400);
}

export function demoVoice(): { data: Float32Array; sampleRate: number } {
  const total = MELODY.reduce((t, n) => t + n[1] + GAP, 0) + 0.6;
  const N = Math.floor(total * SR);
  const y = new Float32Array(N);
  let phase = 0;
  let t0 = 0.3;
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };
  for (const [note, dur, det, scoop] of MELODY) {
    const a = Math.floor(t0 * SR), b = Math.floor((t0 + dur) * SR);
    for (let i = a; i < b && i < N; i++) {
      const t = (i - a) / SR;
      const glide = scoop * Math.exp(-t / 0.07);
      const vib = t > 0.35 ? 0.35 * Math.sin(2 * Math.PI * 5.4 * t) * Math.min(1, (t - 0.35) / 0.3) : 0;
      const drift = 0.08 * Math.sin(2 * Math.PI * 0.7 * t);
      const midi = note + det / 100 + glide + vib + drift;
      const f0 = 440 * Math.pow(2, (midi - 69) / 12);
      phase += f0 / SR;
      if (phase > 1e6) phase -= 1e6;
      let s = 0;
      const H = Math.min(40, Math.floor(5000 / f0));
      for (let h = 1; h <= H; h++) s += (formantGain(h * f0) / Math.pow(h, 0.9)) * Math.sin(2 * Math.PI * h * phase);
      const env = Math.min(1, t / 0.03) * Math.min(1, (dur - t) / 0.06);
      y[i] += (s * 0.9 + rnd() * 0.01) * env;
    }
    // respiração curta entre as notas
    const g0 = b, g1 = Math.floor((t0 + dur + GAP) * SR);
    for (let i = g0; i < g1 && i < N; i++) y[i] += rnd() * 0.006;
    t0 += dur + GAP;
  }
  let peak = 0;
  for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(y[i]));
  const g = peak > 0 ? 0.7 / peak : 1;
  for (let i = 0; i < N; i++) y[i] *= g;
  return { data: y, sampleRate: SR };
}
