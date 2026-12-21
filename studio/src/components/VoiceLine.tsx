import { useMemo } from 'react';
import type { TuneSettings } from '../lib/types';

const W = 104, H = 32, STEP = 0.01, DUR = 1.8;
// a mesma frase cantada em todos: [início (s), nota-alvo], torta, com escorregão e vibrato
const PHRASE: [number, number][] = [[0, 0], [0.5, 4], [1.15, 2]];

function sung(t: number) {
  let i = 0;
  while (i < PHRASE.length - 1 && t >= PHRASE[i + 1]![0]) i++;
  const [t0, n] = PHRASE[i]!, prev = i ? PHRASE[i - 1]![1] : n - 2, d = t - t0;
  return { n, y: n + (prev - n) * Math.exp(-d / 0.09) + (i % 2 ? 0.7 : -0.6) + (d > 0.18 ? 0.75 * Math.sin((d - 0.18) * 36) : 0) };
}

/**
 * Desenho de uma voz: a linha clara é a frase cantada, a forte é a mesma frase com os ajustes
 * de verdade do preset (quanto mais rápida a correção, mais reta; cada voz extra é outra linha).
 */
export function VoiceLine({ s }: { s: Partial<TuneSettings> }) {
  const { retune = 40, humanize = 0, harm = 0, harmMode = 2, dist = 0, dblAmount = 0 } = s;
  const d = useMemo(() => {
    const x = (t: number) => 3 + (t / DUR) * (W - 6);
    const y = (n: number) => H / 2 - (n - 1.6) * 3.1;
    const tau = (retune * (1 + humanize / 50)) / 1000;
    const raw: string[] = [], out: number[][] = [];
    let c = 0, last = NaN;
    for (let t = 0; t <= DUR; t += STEP) {
      const v = sung(t);
      raw.push(`${x(t).toFixed(1)} ${y(v.y).toFixed(1)}`);
      if (v.n !== last) { if (tau > 0.02 && last === last) c = 0; last = v.n; }
      c += (v.n - v.y - c) * (tau < 0.004 ? 1 : Math.min(1, STEP / tau));
      const fuzz = dist > 30 ? (Math.round(t / STEP) % 2 ? 1 : -1) * 0.55 : 0;
      out.push([x(t), v.y + c + fuzz]);
    }
    const line = (shift: number) => 'M' + out.map(([a, n]) => `${a!.toFixed(1)} ${y(n! + shift).toFixed(1)}`).join('L');
    const extra = harm > 0 ? (harmMode === 0 ? [2.2] : harmMode === 1 ? [2.2, 4] : [-4.2, -2.2, 2.2]) : dblAmount >= 15 ? [0.75] : [];
    return { raw: 'M' + raw.join('L'), main: line(0), extra: extra.map(line) };
  }, [retune, humanize, harm, harmMode, dist, dblAmount]);
  return (
    <svg className="voice-line" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <path className="vl-raw" d={d.raw} />
      {d.extra.map((p, i) => <path key={i} className="vl-extra" d={p} />)}
      <path className="vl-out" d={d.main} />
    </svg>
  );
}
