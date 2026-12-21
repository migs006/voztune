import { useEffect, useRef, useState } from 'react';
import { ACCEPT } from '../lib/media';
import { startFromDemo, startFromFiles, startFromMic, useUI } from '../lib/ui';
import { cssVar, useTheme } from '../lib/theme';
import { cx } from '../lib/util';
import { Icon } from './Icon';

/**
 * Animação de fundo: uma voz "desafinada" (linha rosa, ondulando) e a mesma
 * voz depois do autotune (degraus amarelos), rolando da direita para a esquerda.
 */
function PitchAnimation() {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  useEffect(() => {
    const acc = cssVar('--accent-rgb');
    const light = theme === 'light';
    const cv = ref.current!;
    const ctx = cv.getContext('2d')!;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, w = 0, h = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(() => { resize(); if (reduce) draw(4); });
    ro.observe(cv);
    resize();
    const notes = [0, 3, 5, 7, 5, 3, 7, 10, 8, 7, 5, 3, 0, 2, 3, 5];
    const segLen = 1.15;
    const noteAt = (t: number) => notes[Math.floor(t / segLen) % notes.length];
    const sung = (t: number) => {
      const i = Math.floor(t / segLen), local = t - i * segLen;
      const n = noteAt(t), prev = notes[(i - 1 + notes.length) % notes.length];
      const scoop = (prev - n) * Math.exp(-local / 0.11);
      const det = Math.sin(i * 12.9898) * 0.42;
      const vib = local > 0.4 ? 0.28 * Math.sin(local * 33) : 0;
      return n + det + scoop + vib;
    };
    function draw(time: number) {
      ctx.clearRect(0, 0, w, h);
      const span = Math.max(6, w / 90);
      const pxs = w / span;
      const lo = -3, hi = 13;
      const y = (m: number) => h - 22 - ((m - lo) / (hi - lo)) * (h - 44);
      ctx.lineWidth = 1;
      for (let m = lo + 1; m < hi; m++) {
        ctx.strokeStyle = [0, 2, 3, 5, 7, 8, 10].includes(((m % 12) + 12) % 12) ? (light ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.045)') : (light ? 'rgba(0,0,0,0.025)' : 'rgba(255,255,255,0.018)');
        ctx.beginPath(); ctx.moveTo(0, y(m) + 0.5); ctx.lineTo(w, y(m) + 0.5); ctx.stroke();
      }
      const t0 = time * 0.55;
      ctx.lineWidth = 2;
      ctx.strokeStyle = cssVar('--cv-inp');
      ctx.beginPath();
      for (let x = 0; x <= w; x += 2) {
        const t = t0 + x / pxs;
        const gap = (t % segLen) > segLen - 0.09;
        if (gap) { ctx.stroke(); ctx.beginPath(); continue; }
        ctx.lineTo(x, y(sung(t)));
      }
      ctx.stroke();
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      // à direita a voz como foi cantada; no meio da tela ela passa a sair afinada
      grad.addColorStop(0, `rgba(${acc},1)`);
      grad.addColorStop(0.58, `rgba(${acc},1)`);
      grad.addColorStop(0.66, `rgba(${acc},0)`);
      grad.addColorStop(1, `rgba(${acc},0)`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let x = 0; x <= w; x += 2) {
        const t = t0 + x / pxs;
        const gap = (t % segLen) > segLen - 0.09;
        if (gap) { ctx.stroke(); ctx.beginPath(); continue; }
        const s = sung(t), n = noteAt(t);
        const local = t % segLen;
        const k = 1 - Math.exp(-local / 0.03);
        ctx.lineTo(x, y(s + (n - s) * k));
      }
      ctx.stroke();
    }
    const loop = (ms: number) => { draw(ms / 1000); raf = requestAnimationFrame(loop); };
    if (reduce) draw(4); else raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [theme]);
  return <canvas ref={ref} className="drop-anim" aria-hidden="true" />;
}

export function Dropzone({ compact }: { compact?: boolean }) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const { importing } = useUI();

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    depth.current = 0;
    setOver(false);
    if (e.dataTransfer.files.length) startFromFiles(e.dataTransfer.files);
  };

  return (
    <div
      className={cx('drop', over && 'over', importing && 'busy', compact && 'compact')}
      onDragEnter={(e) => { e.preventDefault(); depth.current++; setOver(true); }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
      onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); }}
      onDrop={onDrop}
    >
      {!compact && <PitchAnimation />}
      <div className="drop-inner">
        {importing ? (
          <div className="drop-status" role="status">
            <span className="spinner" />
            <span>Lendo <strong>{importing}</strong>…</span>
          </div>
        ) : (
          <>
            {!compact && <h1>Cante do seu jeito, saia afinado</h1>}
            <p>{over ? 'Solte para abrir no editor.' : compact
              ? 'Também dá para arrastar um arquivo para cá.'
              : 'Grave ou abra a sua voz, escolha um estilo e pronto. Também dá para arrastar um arquivo de áudio para cá.'}</p>
            <div className="drop-actions">
              <button type="button" className="btn btn-lg btn-primary" onClick={startFromMic}>
                <Icon name="mic" size={20} /> Gravar minha voz
              </button>
              <button type="button" className="btn btn-lg" onClick={() => input.current?.click()}>
                <Icon name="upload" size={20} /> Abrir um áudio
              </button>
              <button type="button" className="btn btn-lg btn-ghost" onClick={startFromDemo}>
                Testar com um exemplo
              </button>
            </div>
          </>
        )}
      </div>
      <input ref={input} type="file" accept={ACCEPT} multiple hidden
        onChange={(e) => { if (e.target.files?.length) startFromFiles(e.target.files); e.target.value = ''; }} />
    </div>
  );
}
