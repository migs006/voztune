/* Desenhos da mesa que mudam a cada quadro: ondas, agulha do disco, medidores e relógio. */
import { useEffect, useRef } from 'react';
import { clamp } from '../lib/util';
import { SPIN, dj, type DeckId } from './dj';

const frames = new Set<() => void>();
let raf = 0;
function tick() { frames.forEach((f) => f()); raf = frames.size ? requestAnimationFrame(tick) : 0; }
/** Roda `fn` a cada quadro enquanto o componente existir (um relógio só para a mesa toda). */
export function useFrame(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const f = () => ref.current();
    frames.add(f);
    if (!raf) raf = requestAnimationFrame(tick);
    return () => { frames.delete(f); };
  }, []);
}

export const DECK_COLOR = ['--accent', '--warn'];
/** Uma cor para cada hot cue, todas tiradas da paleta do app. */
export const HOT_VARS = ['--accent', '--warn', '--danger', '--text', '--accent-strong', '--text-2', '--warn', '--danger'];
export const HOT = 'ABCDEFGH';

function fit(cv: HTMLCanvasElement) {
  const r = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * r) || cv.height !== Math.round(H * r)) { cv.width = Math.round(W * r); cv.height = Math.round(H * r); }
  const c = cv.getContext('2d')!;
  c.setTransform(r, 0, 0, r, 0, 0);
  c.clearRect(0, 0, W, H);
  return { c, W, H };
}
const css = (el: Element) => { const s = getComputedStyle(el); return (v: string) => s.getPropertyValue(v).trim(); };

/** Segundos de som de uma ponta à outra da onda grande. */
const SPAN = (W: number) => W / 120;

/** Onda grande: a música corre e a linha do meio é o que está tocando agora. */
export function drawWave(cv: HTMLCanvasElement, d: DeckId) {
  const { c, W, H } = fit(cv), v = css(cv), k = dj.decks[d], mid = W / 2;
  if (k.peaks) {
    // as duas ondas na mesma escala de tempo do que se ouve: com sync, as batidas ficam alinhadas
    const pps = W / SPAN(W) / (1 + k.tempo / 100), p = dj.pos(d), t0 = p - mid / pps, t1 = p + mid / pps;
    const X = (t: number) => mid + (t - p) * pps, col = v(DECK_COLOR[d]);
    const { bpm, off } = k.track;
    if (bpm) {
      const beat = 60 / bpm;
      c.font = `500 10px ${v('--mono')}`; c.textAlign = 'left';
      for (let b = Math.ceil((Math.max(0, t0) - off) / beat); off + b * beat < Math.min(t1, k.duration); b++) {
        const x = Math.round(X(off + b * beat)), one = ((b % 4) + 4) % 4 === 0;
        c.fillStyle = v(one ? '--text-3' : '--line-3');
        c.fillRect(x, 0, 1, H);
        if (b >= 0) { c.fillStyle = v(one ? '--text' : '--text-3'); c.fillText(one ? `${Math.floor(b / 4) + 1}` : `·${(b % 4) + 1}`, x + 4, 10); }
      }
    }
    const { amp, low, rate } = k.peaks, step = Math.max(1, Math.round((2.5 / pps) * rate)), h2 = (H - 26) / 2, cy = 13 + h2;
    c.fillStyle = col;
    for (let pass = 0; pass < 2; pass++) {
      const src = pass ? low : amp;
      c.globalAlpha = pass ? 1 : 0.42;
      c.beginPath();
      for (let i = Math.max(0, Math.floor((t0 * rate) / step) * step), e = Math.min(src.length, t1 * rate); i < e; i += step) {
        let a = 0;
        for (let j = i; j < i + step; j++) if (src[j] > a) a = src[j];
        const h = Math.max(0.5, (a / 255) * h2);
        c.rect(X(i / rate), cy - h, Math.max(1, (step / rate) * pps - 0.8), h * 2);
      }
      c.fill();
    }
    // fora do loop, ou com o volume cortado, a onda fica apagada
    c.globalCompositeOperation = 'destination-out'; c.globalAlpha = 0.62;
    if (!dj.audible(d)) c.fillRect(0, 13, W, H);
    else if (k.loop) { const a = clamp(X(k.loop.a), 0, W), b = clamp(X(k.loop.b), 0, W); c.fillRect(0, 13, a, H); c.fillRect(b, 13, W - b, H); }
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    if (k.loop) {
      const a = X(k.loop.a), b = X(k.loop.b);
      c.fillStyle = col; c.globalAlpha = 0.16; c.fillRect(a, 13, b - a, H - 13); c.globalAlpha = 1;
      c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(a, 14, b - a, H - 15);
      c.font = `600 9px ${v('--font')}`;
      if (b - a > 76) [['Entrada', a, 40], ['Saída', b - 31, 31]].forEach(([t, x, w]) => { c.fillStyle = col; c.fillRect(x as number, 13, w as number, 12); c.fillStyle = v('--bg-1'); c.fillText(t as string, (x as number) + 3, 22); });
    }
    const flag = (t: number, name: string, color: string) => {
      const x = X(t);
      if (x < -20 || x > W + 4) return;
      c.fillStyle = color; c.fillRect(x - 1, 12, 2, H - 12); c.fillRect(x - 1, H - 13, 14, 13);
      c.fillStyle = v('--bg-1'); c.font = `700 10px ${v('--font')}`; c.fillText(name, x + 2.5, H - 3);
    };
    const cx = X(k.track.cue);
    c.fillStyle = v('--text'); c.beginPath(); c.moveTo(cx - 5, H); c.lineTo(cx + 5, H); c.lineTo(cx, H - 8); c.fill();
    k.track.hot.forEach((t, i) => { if (t !== null) flag(t, HOT[i], v(HOT_VARS[i])); });
  }
  c.fillStyle = v('--danger');
  c.fillRect(mid - 1, 0, 2, H);
}

/** A música inteira, com a parte tocada mais clara. */
export function drawOverview(cv: HTMLCanvasElement, d: DeckId) {
  const { c, W, H } = fit(cv), v = css(cv), k = dj.decks[d];
  if (!k.peaks || !k.duration) return;
  const { amp } = k.peaks, n = Math.floor(W / 2), px = (dj.pos(d) / k.duration) * W;
  if (k.loop) { c.fillStyle = v(DECK_COLOR[d]); c.globalAlpha = 0.25; c.fillRect((k.loop.a / k.duration) * W, 0, Math.max(2, ((k.loop.b - k.loop.a) / k.duration) * W), H); }
  c.fillStyle = v(DECK_COLOR[d]);
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i / n) * amp.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * amp.length));
    let s = 0;
    for (let j = a; j < b; j += 4) s += amp[j];
    const h = Math.max(1, ((s / Math.ceil((b - a) / 4)) / 255) * (H - 4));
    c.globalAlpha = i * 2 < px ? 0.35 : 0.9;
    c.fillRect(i * 2, (H - h) / 2, 1.3, h);
  }
  c.globalAlpha = 1;
  k.track.hot.forEach((t, i) => { if (t !== null) { c.fillStyle = v(HOT_VARS[i]); c.fillRect((t / k.duration) * W - 1, 0, 2, 5); } });
  c.fillStyle = v('--danger'); c.fillRect(px - 1, 0, 2, H);
}

export const jogAngle = (d: DeckId) => ((dj.pos(d) / SPIN) * 360) % 360;
