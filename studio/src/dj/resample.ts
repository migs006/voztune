/*
 * Troca a taxa de amostragem sem atraso: a amostra 0 continua na amostra 0. A voz separada
 * precisa cair exatamente em cima da música, porque o instrumental é a música menos a voz.
 */
const HALF = 24, PHASES = 512;

export function resample(x: Float32Array, from: number, to: number, len = Math.round((x.length * to) / from)): Float32Array {
  const out = new Float32Array(len);
  if (from === to) { out.set(x.subarray(0, len)); return out; }
  const cut = Math.min(1, to / from) * 0.97, reach = Math.ceil(HALF / cut), step = from / to;
  // metade do filtro (é simétrico): sinc com janela de Blackman
  const tab = new Float32Array(reach * PHASES + 2);
  for (let i = 0; i < reach * PHASES; i++) {
    const t = i / PHASES, a = Math.PI * t * cut, w = t / reach;
    tab[i] = (i ? Math.sin(a) / a : 1) * cut * (0.42 + 0.5 * Math.cos(Math.PI * w) + 0.08 * Math.cos(2 * Math.PI * w));
  }
  for (let n = 0; n < len; n++) {
    const p = n * step, c = Math.floor(p);
    let s = 0;
    for (let k = Math.max(0, c - reach + 1), e = Math.min(x.length - 1, c + reach); k <= e; k++) {
      const d = Math.abs(p - k) * PHASES, i = d | 0;
      if (i < tab.length - 1) s += x[k] * (tab[i] + (d - i) * (tab[i + 1] - tab[i]));
    }
    out[n] = s;
  }
  return out;
}
