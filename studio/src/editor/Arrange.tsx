import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { engine, type PitchFrame } from '../engine/engine';
import type { PitchCurve } from '../engine/offline';
import { allowedNotes } from '../engine/dsp';
import type { SynthNote } from '../lib/synth';
import { noteBlobs, type NoteBlob } from '../lib/notes';
import type { NoteEdit, TuneSettings } from '../lib/types';
import { fmtClock } from '../lib/util';
import { cssVar, useTheme, type Theme } from '../lib/theme';
import { GUTTER, RULER, WAVE_H, clampView, fitView, tickStep, type View } from './view';

interface Props {
  buffer: AudioBuffer | null;
  curve: PitchCurve | null;
  analyzing: boolean;
  failed: boolean;            // a análise da voz deu erro
  onRetry: () => void;
  settings: TuneSettings;
  autotuneOn: boolean;
  mode: 'file' | 'mic';
  follow: boolean;
  view: View | null;
  setView: (v: View) => void;
  onToggleNote: (pc: number) => void;
  onInfo: (t: string | null) => void;
  synthNotes?: SynthNote[];   // faixa do synth, desenhada como barras no gráfico de notas
  chordNotes?: SynthNote[];   // faixa de acordes do coro (modo Teclado do harmonizador)
  editMode?: boolean;         // "Editar notas": arrastar as notas para cima ou para baixo
  noteEdits?: NoteEdit[];
  onMoveNote?: (b: NoteBlob, to: number) => void;
}

const SYNTH_FILL = 'rgba(232, 160, 48, 0.32)', SYNTH_EDGE = 'rgba(232, 160, 48, 0.95)';
const CHORD_FILL = 'rgba(96, 150, 255, 0.28)', CHORD_EDGE = 'rgba(96, 150, 255, 0.95)';

const LIVE_SPAN = 8;     // s visíveis no modo microfone
const NO_EDITS: NoteEdit[] = [];
type Pal = Record<'grid' | 'gridStrong' | 'rowOn' | 'rowRoot' | 'text' | 'text2' | 'text3' | 'text4' | 'accent' | 'accentDim' | 'accentLive'
  | 'inp' | 'wave' | 'waveHi' | 'line' | 'bg1' | 'bg4' | 'blackKey' | 'shade' | 'tint' | 'playhead' | 'dim', string>;
const palCache: Partial<Record<Theme, Pal>> = {};
/** Cores do gráfico, lidas das variáveis CSS do tema (styles/base.css). */
function palette(theme: Theme): Pal {
  const hit = palCache[theme];
  if (hit) return hit;
  const acc = cssVar('--accent-rgb');
  const pal: Pal = {
    grid: cssVar('--cv-grid'), gridStrong: cssVar('--cv-grid-strong'),
    rowOn: cssVar('--cv-row-on'), rowRoot: cssVar('--cv-row-root'),
    text: cssVar('--text'), text2: cssVar('--text-2'), text3: cssVar('--text-3'), text4: cssVar('--text-4'),
    accent: cssVar('--accent'), accentDim: `rgba(${acc}, 0.55)`, accentLive: `rgba(${acc}, 0.07)`,
    inp: cssVar('--cv-inp'), wave: cssVar('--cv-wave'), waveHi: cssVar('--cv-wave-hi'),
    line: cssVar('--line'), bg1: cssVar('--bg-1'), bg4: cssVar('--bg-4'),
    blackKey: cssVar('--cv-black-key'), shade: cssVar('--cv-shade'), tint: cssVar('--tint-2'),
    playhead: cssVar('--cv-playhead'), dim: cssVar('--cv-dim'),
  };
  palCache[theme] = pal;
  return pal;
}
let C: Pal;

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + k, y); g.arcTo(x + w, y, x + w, y + h, k); g.arcTo(x + w, y + h, x, y + h, k);
  g.arcTo(x, y + h, x, y, k); g.arcTo(x, y, x + w, y, k); g.closePath();
}

function noteName(m: number) { return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); }

/** min/max de cada coluna de pixel do trecho visível. */
function columnPeaks(data: Float32Array, sr: number, v: View, w: number) {
  const mins = new Float32Array(w), maxs = new Float32Array(w);
  const spp = sr / v.pps;
  for (let x = 0; x < w; x++) {
    const a = Math.floor((v.start + x / v.pps) * sr);
    const b = Math.min(data.length, Math.floor(a + spp) + 1);
    let lo = 0, hi = 0;
    const stride = Math.max(1, Math.floor((b - a) / 256));
    for (let i = Math.max(0, a); i < b; i += stride) { const s = data[i]; if (s < lo) lo = s; if (s > hi) hi = s; }
    mins[x] = lo; maxs[x] = hi;
  }
  return { mins, maxs };
}

export function Arrange(p: Props) {
  const theme = useTheme();
  C = palette(theme);
  const wrap = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const mono = useRef<Float32Array | null>(null);
  const hover = useRef<{ x: number; y: number } | null>(null);
  const scrub = useRef<{ active: boolean; last: number }>({ active: false, last: 0 });
  const live = useRef<PitchFrame[]>([]);
  const propsRef = useRef(p);
  propsRef.current = p;
  // edição de notas: arraste em andamento e nota selecionada (pelo instante do meio dela)
  const drag = useRef<{ b: NoteBlob; y0: number; d: number; moved: boolean } | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const edits = p.noteEdits || NO_EDITS;
  const blobs = useMemo(() => (p.mode === 'file' && p.editMode ? noteBlobs(p.curve, edits) : []), [p.mode, p.editMode, p.curve, edits]);
  const blobsRef = useRef(blobs);
  blobsRef.current = blobs;
  const selBlob = sel === null ? null : blobs.find((b) => sel >= b.t0 && sel < b.t1) || null;
  useEffect(() => {
    if (!p.editMode) { setSel(null); drag.current = null; if (wrap.current) wrap.current.style.cursor = ''; }
  }, [p.editMode]);

  const plotW = Math.max(1, size.w - GUTTER);
  const graphH = Math.max(60, size.h - RULER - WAVE_H - 2);
  const duration = p.buffer ? p.buffer.duration : 0;

  // tamanho
  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // mono do buffer para a forma de onda
  useEffect(() => {
    const b = p.buffer;
    if (!b) { mono.current = null; return; }
    if (b.numberOfChannels === 1) { mono.current = b.getChannelData(0); return; }
    const out = new Float32Array(b.length);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) out[i] += d[i] / b.numberOfChannels; }
    mono.current = out;
  }, [p.buffer]);

  // janela inicial / ao redimensionar
  useEffect(() => {
    if (!size.w || !duration) return;
    const v = p.view;
    if (!v) p.setView(fitView(duration, plotW));
    else {
      const c = clampView(v, duration, plotW);
      if (c.start !== v.start || c.pps !== v.pps) p.setView(c);
    }
  }, [size.w, duration]); // eslint-disable-line react-hooks/exhaustive-deps

  // faixa vertical (notas) do gráfico
  const range = (() => {
    const c = p.curve;
    let lo = 48, hi = 72;
    if (p.mode === 'file' && c && isFinite(c.min) && isFinite(c.max)) { lo = Math.floor(c.min) - 2; hi = Math.ceil(c.max) + 2; }
    if (p.mode === 'file') {
      for (const list of [p.synthNotes, p.chordNotes]) {
        if (list) for (const n of list) { if (n.n - 1 < lo) lo = n.n - 1; if (n.n + 1 > hi) hi = n.n + 1; }
      }
    }
    if (p.mode === 'mic') { lo = 40; hi = 76; }
    if (hi - lo < 14) { const mid = (lo + hi) / 2; lo = Math.floor(mid - 7); hi = lo + 14; }
    return { lo, hi };
  })();
  const yOf = useCallback((m: number) => RULER + graphH - ((m - range.lo + 0.5) / (range.hi - range.lo + 1)) * graphH, [graphH, range.lo, range.hi]);
  const rowH = graphH / (range.hi - range.lo + 1);

  // ------------------------------------------------------------ camada base
  useEffect(() => {
    const cv = base.current;
    if (!cv || !size.w) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(size.w * dpr); cv.height = Math.round(size.h * dpr);
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    const allowed = allowedNotes(p.settings);
    const rootPc = p.settings.scale === 'custom' || p.settings.scale === 'chromatic' ? -1 : p.settings.key;
    const waveTop = RULER + graphH + 1;

    // linhas das notas
    for (let m = range.lo; m <= range.hi; m++) {
      const pc = ((m % 12) + 12) % 12;
      const y = yOf(m) - rowH / 2;
      if (allowed[pc]) {
        g.fillStyle = pc === rootPc ? C.rowRoot : C.rowOn;
        g.fillRect(GUTTER, y + 0.5, plotW, rowH - 1);
      }
      g.fillStyle = pc === 0 ? C.gridStrong : C.grid;
      g.fillRect(GUTTER, Math.round(y + rowH) - 0.5, plotW, 1);
    }
    // teclado lateral
    g.fillStyle = C.bg1;
    g.fillRect(0, RULER, GUTTER, graphH);
    g.font = '500 10px "Source Sans Pro", system-ui, sans-serif';
    g.textBaseline = 'middle';
    for (let m = range.lo; m <= range.hi; m++) {
      const pc = ((m % 12) + 12) % 12;
      const y = yOf(m);
      const black = [1, 3, 6, 8, 10].includes(pc);
      if (black) { g.fillStyle = C.blackKey; g.fillRect(0, y - rowH / 2 + 0.5, 22, rowH - 1); }
      if (allowed[pc]) {
        g.fillStyle = pc === rootPc ? C.accent : C.accentDim;
        g.fillRect(GUTTER - 3, y - rowH / 2 + 1, 2, rowH - 2);
      }
      if (rowH >= 9 && (allowed[pc] || pc === 0)) {
        g.fillStyle = allowed[pc] ? (pc === rootPc ? C.accent : C.text2) : C.text4;
        g.textAlign = 'right';
        g.fillText(noteName(m), GUTTER - 8, y + 0.5);
      }
    }
    g.fillStyle = C.line;
    g.fillRect(GUTTER - 0.5, RULER, 1, size.h - RULER);

    // régua
    g.fillStyle = C.bg1;
    g.fillRect(0, 0, size.w, RULER);
    g.fillStyle = C.line;
    g.fillRect(0, RULER - 1, size.w, 1);
    g.font = '400 10px "Source Sans Pro", system-ui, sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';

    // forma de onda: fundo
    g.fillStyle = C.bg1;
    g.fillRect(0, waveTop, size.w, WAVE_H);
    g.fillStyle = C.line;
    g.fillRect(0, waveTop - 1, size.w, 1);
    g.fillStyle = C.text3;
    g.font = '500 10px "Source Sans Pro", system-ui, sans-serif';
    g.fillText('Onda', 10, waveTop + 16);

    if (p.mode === 'file' && p.buffer && p.view) {
      const v = p.view;
      const step = tickStep(v.pps);
      const first = Math.floor(v.start / step) * step;
      g.font = '400 10px "Source Sans Pro", system-ui, sans-serif';
      for (let t = first; t < v.start + plotW / v.pps + step; t += step) {
        const x = GUTTER + (t - v.start) * v.pps;
        if (x < GUTTER - 1) continue;
        g.fillStyle = C.text4;
        g.fillRect(Math.round(x) - 0.5, RULER - 7, 1, 6);
        g.fillStyle = C.shade;
        g.fillRect(Math.round(x) - 0.5, RULER, 1, graphH);
        g.fillStyle = C.text3;
        const dec = step === 0.25 ? 2 : step < 1 ? 1 : 0;
        if (x + 40 < size.w - 84) g.fillText(fmtClock(t + 1e-9, dec), x + 4, RULER - 10);
        for (let k = 1; k < 4; k++) {
          const xs = x + (k * step * v.pps) / 4;
          g.fillStyle = C.line;
          g.fillRect(Math.round(xs) - 0.5, RULER - 4, 1, 3);
        }
      }
      // forma de onda
      if (mono.current) {
        const { mins, maxs } = columnPeaks(mono.current, p.buffer.sampleRate, v, Math.ceil(plotW));
        const mid = waveTop + WAVE_H / 2, amp = WAVE_H / 2 - 8;
        g.fillStyle = C.waveHi;
        for (let x = 0; x < mins.length; x++) {
          const top = mid - maxs[x] * amp, bot = mid - mins[x] * amp;
          g.fillRect(GUTTER + x, top, 1, Math.max(1, bot - top));
        }
        g.fillStyle = C.tint;
        g.fillRect(GUTTER, mid, plotW, 1);
      }
      // faixas do teclado: synth em laranja, acordes do coro em azul
      for (const [list, fill, edge] of [[p.chordNotes, CHORD_FILL, CHORD_EDGE], [p.synthNotes, SYNTH_FILL, SYNTH_EDGE]] as const) {
        if (!list || !list.length) continue;
        g.save();
        g.beginPath(); g.rect(GUTTER, RULER, plotW, graphH); g.clip();
        const h = Math.max(3, rowH - 2);
        for (const n of list) {
          const x0 = GUTTER + (n.t - v.start) * v.pps, x1 = GUTTER + (n.t + n.d - v.start) * v.pps;
          if (x1 < GUTTER || x0 > GUTTER + plotW) continue;
          const y = yOf(n.n) - h / 2, w = Math.max(2, x1 - x0);
          g.fillStyle = fill; g.fillRect(x0, y, w, h);
          g.fillStyle = edge; g.fillRect(x0, y, Math.min(2, w), h);
          g.fillRect(x0, y, w, 1); g.fillRect(x0, y + h - 1, w, 1);
        }
        g.restore();
      }
      // notas para editar: bloco na nota que vai sair; editadas mostram onde estavam
      if (blobs.length) {
        g.save();
        g.beginPath(); g.rect(GUTTER, RULER, plotW, graphH); g.clip();
        const h = Math.max(4, rowH - 3), tr = Math.round(p.settings.transpose || 0);
        const acc = cssVar('--accent-rgb');
        for (const b of blobs) {
          const x0 = GUTTER + (b.t0 - v.start) * v.pps, x1 = GUTTER + (b.t1 - v.start) * v.pps;
          if (x1 < GUTTER || x0 > GUTTER + plotW) continue;
          const w = Math.max(3, x1 - x0 - 1);
          if (b.edited) {
            g.setLineDash([3, 3]);
            g.strokeStyle = C.text4; g.lineWidth = 1;
            roundRect(g, x0 + 0.5, yOf(b.auto + tr) - h / 2 + 0.5, w - 1, h - 1, 3); g.stroke();
            g.setLineDash([]);
          }
          const isSel = !!selBlob && selBlob.t0 === b.t0 && selBlob.t1 === b.t1;
          g.fillStyle = `rgba(${acc}, ${b.edited ? 0.42 : 0.2})`;
          roundRect(g, x0, yOf(b.n + tr) - h / 2, w, h, 3); g.fill();
          g.strokeStyle = isSel ? C.text : `rgba(${acc}, 0.9)`; g.lineWidth = isSel ? 2 : 1;
          roundRect(g, x0 + 0.5, yOf(b.n + tr) - h / 2 + 0.5, w - 1, h - 1, 3); g.stroke();
        }
        g.restore();
      }
      // para os testes automáticos (tests/e2e.cjs): onde está cada nota e o que sai nela
      (window as unknown as { __youtuneNotes?: unknown }).__youtuneNotes = blobs.map((b) => {
        const cv = p.curve, mid = (b.t0 + b.t1) / 2;
        const k = cv ? Math.round((mid - cv.t0) / cv.hop) : -1;
        return { ...b, x: GUTTER + (mid - v.start) * v.pps, y: yOf(b.n + Math.round(p.settings.transpose || 0)), rowH,
          out: cv && k >= 0 && k < cv.out.length ? cv.out[k] : NaN };
      });
      // curvas de afinação
      const c = p.curve;
      if (c) {
        const drawCurve = (arr: Float32Array, color: string, width: number) => {
          g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round';
          const i0 = Math.max(0, Math.floor((v.start - c.t0) / c.hop) - 1);
          const i1 = Math.min(arr.length - 1, Math.ceil((v.start + plotW / v.pps - c.t0) / c.hop) + 1);
          const stride = Math.max(1, Math.floor(1 / (c.hop * v.pps * 1.5)));
          g.save();
          g.beginPath(); g.rect(GUTTER, RULER, plotW, graphH); g.clip();
          g.beginPath();
          let pen = false;
          for (let i = i0; i <= i1; i += stride) {
            const m = arr[i];
            if (!(m === m)) { pen = false; continue; }
            const x = GUTTER + (c.t0 + i * c.hop - v.start) * v.pps, y = yOf(m);
            if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
          }
          g.stroke();
          g.restore();
        };
        drawCurve(c.inp, C.inp, 1.5);
        if (p.autotuneOn) drawCurve(c.out, C.accent, 2.2);
      }
    }
  }, [size, p.view, p.buffer, p.curve, p.settings, p.autotuneOn, p.mode, p.synthNotes, p.chordNotes, graphH, plotW, range.lo, range.hi, rowH, yOf, theme, blobs, selBlob]);

  // ------------------------------------------------------------ microfone: guarda os quadros recentes
  useEffect(() => {
    if (p.mode !== 'mic') return;
    live.current = [];
    return engine.onPitch((f) => {
      const arr = live.current;
      arr.push(f);
      while (arr.length && arr[0].t < f.t - LIVE_SPAN - 1) arr.shift();
    });
  }, [p.mode]);

  // ------------------------------------------------------------ camada animada (cursor, hover, modo ao vivo)
  useEffect(() => {
    const cv = over.current;
    if (!cv || !size.w) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(size.w * dpr); cv.height = Math.round(size.h * dpr);
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    let raf = 0;
    const waveTop = RULER + graphH + 1;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const q = propsRef.current;
      g.clearRect(0, 0, size.w, size.h);
      if (q.mode === 'mic') {
        const now = engine.ctx ? engine.ctx.currentTime : 0;
        const x0 = GUTTER, w = plotW;
        const xOf = (t: number) => x0 + w - ((now - t) / LIVE_SPAN) * w;
        const arr = live.current;
        const draw = (key: 'midiIn' | 'midiOut', color: string, lw: number) => {
          g.strokeStyle = color; g.lineWidth = lw; g.lineJoin = 'round';
          g.beginPath();
          let pen = false;
          for (const f of arr) {
            if (!f.voiced) { pen = false; continue; }
            const x = xOf(f.t), y = yOf(f[key]);
            if (x < x0) continue;
            if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
          }
          g.stroke();
        };
        g.save(); g.beginPath(); g.rect(GUTTER, RULER, plotW, graphH); g.clip();
        draw('midiIn', C.inp, 1.5);
        if (q.autotuneOn) draw('midiOut', C.accent, 2.2);
        g.restore();
        // nível de entrada como barras na faixa de onda
        const mid = waveTop + WAVE_H / 2;
        g.fillStyle = engine.recording ? 'rgba(255,95,95,0.5)' : C.dim;
        for (const f of arr) {
          const x = xOf(f.t);
          if (x < x0) continue;
          const a = Math.max(0, Math.min(1, (f.level + 60) / 60));
          const h = Math.max(1, a * (WAVE_H - 16));
          g.fillRect(Math.round(x), mid - h / 2, 1, h);
        }
        // régua relativa
        g.font = '400 10px "Source Sans Pro", system-ui, sans-serif';
        g.fillStyle = C.text3;
        for (let s = 0; s <= LIVE_SPAN; s += 2) {
          const x = x0 + w - (s / LIVE_SPAN) * w;
          g.fillText(s === 0 ? 'agora' : `−${s} s`, Math.min(x + 4, size.w - 34), RULER - 10);
        }
        if (!engine.micOn) {
          g.fillStyle = C.text3;
          g.font = '500 13px "Source Sans Pro", system-ui, sans-serif';
          g.textAlign = 'center';
          // na tela estreita a frase não cabe em uma linha
          const msg = plotW < 380 ? ['Ligue o microfone para ver', 'sua voz aqui em tempo real'] : ['Ligue o microfone para ver sua voz aqui em tempo real'];
          msg.forEach((t, i) => g.fillText(t, GUTTER + plotW / 2, RULER + graphH / 2 + (i - (msg.length - 1) / 2) * 18));
          g.textAlign = 'left';
        }
        return;
      }
      const v = q.view;
      if (!v || !q.buffer) return;
      const pos = scrub.current.active ? scrub.current.last : engine.position();
      // acompanha o cursor
      if (q.follow && engine.playing && !scrub.current.active) {
        const span = plotW / v.pps;
        if (pos > v.start + span * 0.92 || pos < v.start) q.setView(clampView({ ...v, start: pos - span * 0.08 }, q.buffer.duration, plotW));
      }
      const x = GUTTER + (pos - v.start) * v.pps;
      if (x >= GUTTER) {
        g.fillStyle = C.accentLive;
        g.fillRect(GUTTER, waveTop, Math.min(plotW, x - GUTTER), WAVE_H);
        if (x <= size.w) {
          g.fillStyle = C.text;
          g.fillRect(Math.round(x) - 0.5, RULER, 1, size.h - RULER);
          g.beginPath();
          g.moveTo(x - 5, RULER - 9); g.lineTo(x + 5, RULER - 9); g.lineTo(x + 5, RULER - 4); g.lineTo(x, RULER); g.lineTo(x - 5, RULER - 4);
          g.closePath(); g.fill();
        }
      }
      // ponto da nota atual durante a reprodução
      const f = engine.last;
      if (engine.playing && f && f.voiced && x >= GUTTER && x <= size.w) {
        g.fillStyle = C.accent;
        g.beginPath(); g.arc(x, yOf(q.autotuneOn ? f.midiOut : f.midiIn), 3.5, 0, Math.PI * 2); g.fill();
      }
      // nota sendo arrastada
      const dr = drag.current;
      if (dr && dr.moved) {
        const tr = Math.round(q.settings.transpose || 0);
        const rh = graphH / (range.hi - range.lo + 1), bh = Math.max(4, rh - 3);
        const x0 = GUTTER + (dr.b.t0 - v.start) * v.pps, w = Math.max(3, (dr.b.t1 - dr.b.t0) * v.pps - 1);
        const to = dr.b.n + dr.d, y = yOf(to + tr);
        g.fillStyle = C.accent;
        roundRect(g, x0, y - bh / 2, w, bh, 3); g.fill();
        const label = noteName(to + tr);
        g.font = '600 10px "Source Sans Pro", system-ui, sans-serif';
        const tw = g.measureText(label).width + 10;
        g.fillStyle = C.bg4;
        g.fillRect(x0, y - bh / 2 - 20, tw, 17);
        g.fillStyle = C.text;
        g.fillText(label, x0 + 5, y - bh / 2 - 8);
      }
      // hover
      const h = hover.current;
      if (h && h.x > GUTTER && !scrub.current.active && !drag.current) {
        const t = v.start + (h.x - GUTTER) / v.pps;
        g.fillStyle = C.playhead;
        g.fillRect(Math.round(h.x) - 0.5, RULER, 1, size.h - RULER);
        let label = fmtClock(t, 2);
        if (h.y > RULER && h.y < RULER + graphH) {
          const m = Math.round(range.lo - 0.5 + ((RULER + graphH - h.y) / graphH) * (range.hi - range.lo + 1));
          label += '  ' + noteName(m);
        }
        g.font = '500 10px "Source Sans Pro", system-ui, sans-serif';
        const tw = g.measureText(label).width + 10;
        const bx = Math.min(h.x + 8, size.w - tw - 4);
        g.fillStyle = C.bg4;
        g.fillRect(bx, RULER + 6, tw, 18);
        g.fillStyle = C.text;
        g.fillText(label, bx + 5, RULER + 19);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [size, graphH, plotW, yOf, range.lo, range.hi]);

  // ------------------------------------------------------------ interação
  const timeAt = (clientX: number) => {
    const r = wrap.current!.getBoundingClientRect();
    const v = p.view!;
    return Math.max(0, Math.min(duration, v.start + (clientX - r.left - GUTTER) / v.pps));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (p.mode !== 'file' || !p.view || !p.buffer || e.button !== 0) return;
    const r = wrap.current!.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (x < GUTTER) {
      // clique no teclado: liga/desliga a nota na escala
      if (y > RULER && y < RULER + graphH) {
        const m = Math.round(range.lo - 0.5 + ((RULER + graphH - y) / graphH) * (range.hi - range.lo + 1));
        p.onToggleNote(((m % 12) + 12) % 12);
      }
      return;
    }
    (e.target as Element).setPointerCapture(e.pointerId);
    const b = p.editMode ? blobAt(x, y) : null;
    if (b) {
      drag.current = { b, y0: y, d: 0, moved: false };
      setSel((b.t0 + b.t1) / 2);
      wrap.current!.focus({ preventScroll: true });
      return;
    }
    if (p.editMode) setSel(null);
    scrub.current = { active: true, last: timeAt(e.clientX) };
  };

  /** Nota do modo de edição embaixo do ponteiro (x, y relativos ao gráfico). */
  const blobAt = (x: number, y: number): NoteBlob | null => {
    const v = p.view;
    if (!v || y < RULER || y > RULER + graphH) return null;
    const t = v.start + (x - GUTTER) / v.pps;
    const tr = Math.round(p.settings.transpose || 0);
    let best: NoteBlob | null = null, bd = Infinity;
    for (const b of blobsRef.current) {
      if (t < b.t0 - 2 / v.pps || t > b.t1 + 2 / v.pps) continue;
      const d = Math.abs(yOf(b.n + tr) - y);
      if (d <= Math.max(rowH * 0.75, 6) && d < bd) { bd = d; best = b; }
    }
    return best;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const r = wrap.current!.getBoundingClientRect();
    hover.current = { x: e.clientX - r.left, y: e.clientY - r.top };
    const dr = drag.current;
    if (dr) {
      const dy = e.clientY - r.top - dr.y0;
      if (Math.abs(dy) > 3) dr.moved = true;
      dr.d = Math.round(-dy / rowH);
      return;
    }
    if (scrub.current.active) scrub.current.last = timeAt(e.clientX);
    if (p.editMode && wrap.current) wrap.current.style.cursor = blobAt(hover.current.x, hover.current.y) ? 'ns-resize' : '';
  };
  const onPointerUp = () => {
    const dr = drag.current;
    if (dr) {
      drag.current = null;
      if (dr.moved && dr.d !== 0) p.onMoveNote?.(dr.b, dr.b.n + dr.d);
      return;
    }
    if (!scrub.current.active) return;
    scrub.current.active = false;
    engine.seek(scrub.current.last);
  };

  // roda: rolar e (com Ctrl/⌘) zoom em volta do mouse
  useEffect(() => {
    const el = wrap.current!;
    const wheel = (e: WheelEvent) => {
      const q = propsRef.current;
      if (q.mode !== 'file' || !q.view || !q.buffer) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const v = q.view;
      const w = Math.max(1, r.width - GUTTER);
      if (e.ctrlKey || e.metaKey) {
        const t = v.start + (e.clientX - r.left - GUTTER) / v.pps;
        const pps = v.pps * Math.exp(-e.deltaY * 0.004);
        q.setView(clampView({ pps, start: t - (e.clientX - r.left - GUTTER) / pps }, q.buffer.duration, w));
      } else {
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        q.setView(clampView({ ...v, start: v.start + d / v.pps }, q.buffer.duration, w));
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  // nota selecionada: setas sobem/descem um semitom, Delete volta à nota da escala
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!p.editMode || !selBlob) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); e.stopPropagation();
      p.onMoveNote?.(selBlob, selBlob.n + (e.key === 'ArrowUp' ? 1 : -1));
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selBlob.edited) {
      e.preventDefault(); e.stopPropagation();
      p.onMoveNote?.(selBlob, selBlob.auto);
    } else if (e.key === 'Escape') setSel(null);
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    if (!p.editMode) return;
    const r = wrap.current!.getBoundingClientRect();
    const b = blobAt(e.clientX - r.left, e.clientY - r.top);
    if (b && b.edited) p.onMoveNote?.(b, b.auto);
  };

  const empty = p.mode === 'file' && !p.buffer;
  return (
    <div className={'arrange' + (p.editMode ? ' editing' : '')} ref={wrap} tabIndex={p.editMode ? 0 : undefined}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onPointerLeave={() => { hover.current = null; }} onKeyDown={onKeyDown} onDoubleClick={onDoubleClick}
      onMouseEnter={() => p.onInfo(p.editMode
        ? 'Editar notas: cada bloco é uma nota cantada. Arraste para cima ou para baixo para mudar a nota (de semitom em semitom), ou clique e use as setas. Duplo clique ou Delete volta a nota para a da escala. O contorno tracejado mostra onde a nota estava.'
        : 'Gráfico de afinação: linha cinza é a nota que foi cantada, linha verde é a nota depois do Auto-Tune. As faixas destacadas são as notas da escala; clique nos nomes à esquerda para ligar ou desligar uma nota. Clique na linha do tempo para pular para aquele ponto; Ctrl + roda dá zoom.')}
      onMouseLeave={() => p.onInfo(null)}
      role="application" aria-label="Linha do tempo com gráfico de afinação e forma de onda">
      <canvas ref={base} className="arrange-layer" />
      <canvas ref={over} className="arrange-layer" />
      {p.analyzing && p.mode === 'file' && (
        <div className="arrange-badge"><span className="spinner" /> Analisando afinação</div>
      )}
      {p.failed && !p.analyzing && p.mode === 'file' && p.buffer && (
        <div className="arrange-badge arrange-failed" role="alert" onPointerDown={(e) => e.stopPropagation()}>
          Não deu para analisar sua voz. O efeito funciona, mas sem o gráfico e o tom automático.
          <button type="button" className="btn btn-sm" onClick={p.onRetry}>Tentar de novo</button>
        </div>
      )}
      {empty && <div className="arrange-empty">Este projeto ainda não tem áudio.</div>}
    </div>
  );
}
