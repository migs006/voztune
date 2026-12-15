/* Estado da janela visível da linha do tempo. */
export interface View { start: number; pps: number }   // s na borda esquerda, pixels por segundo

export const GUTTER = 52;        // coluna das notas
export const RULER = 26;
export const WAVE_H = 92;
export const LANE_GAP = 1;

export function fitView(duration: number, plotW: number): View {
  return { start: 0, pps: duration > 0 ? plotW / duration : 50 };
}

export function clampView(v: View, duration: number, plotW: number): View {
  const minPps = duration > 0 ? plotW / duration : 1;
  const pps = Math.min(600, Math.max(minPps, v.pps));
  const span = plotW / pps;
  const start = Math.max(0, Math.min(v.start, Math.max(0, duration - span)));
  return { start, pps };
}

/** Passo "redondo" de marcação da régua para o zoom atual. */
export function tickStep(pps: number): number {
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  for (const s of steps) if (s * pps >= 70) return s;
  return 300;
}
