import { useEffect, useRef, useState } from 'react';
import { ACCEPT } from '../lib/media';
import { startFromDemo, startFromFiles, startFromMic, useUI } from '../lib/ui';
import { cssVar, useTheme } from '../lib/theme';
import { cx } from '../lib/util';
import { Icon } from './Icon';

/**
 * Animação de fundo: uma voz "desafinada" (linha cinza, ondulando) e a mesma
 * voz depois do autotune (degraus verdes), rolando da direita para a esquerda.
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
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = light ? 'rgba(100,102,100,0.45)' : 'rgba(170,170,170,0.45)';
      ctx.beginPath();
      for (let x = 0; x <= w; x += 2) {
        const t = t0 + x / pxs;
        const gap = (t % segLen) > segLen - 0.09;
        if (gap) { ctx.stroke(); ctx.beginPath(); continue; }
        ctx.lineTo(x, y(sung(t)));
      }
      ctx.stroke();
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, `rgba(${acc},0)`);
      grad.addColorStop(0.35, `rgba(${acc},0.9)`);
      grad.addColorStop(1, `rgba(${acc},0.9)`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.2;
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
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
        // o ícone se inclina na direção do arquivo que está sendo arrastado
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--mx', (((e.clientX - r.left) / r.width - 0.5) * 16).toFixed(1) + 'px');
        e.currentTarget.style.setProperty('--my', (((e.clientY - r.top) / r.height - 0.5) * 16).toFixed(1) + 'px');
      }}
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
            <div className="drop-icon"><Icon name="upload" size={22} /></div>
            <div className="drop-text">
              <strong>{over ? 'Solte para abrir no editor' : 'Arraste um vocal para cá'}</strong>
              <span>ou <button type="button" className="link-btn" onClick={() => input.current?.click()}>escolha um arquivo</button> do computador · WAV, MP3, M4A, OGG, FLAC</span>
            </div>
            <div className="drop-actions">
              <button type="button" className="btn btn-primary" onClick={() => input.current?.click()}>
                <Icon name="upload" size={16} /> Importar áudio
              </button>
              <button type="button" className="btn" onClick={startFromMic}>
                <Icon name="mic" size={16} /> Gravar com microfone
              </button>
              <button type="button" className="btn btn-ghost" onClick={startFromDemo}>
                <Icon name="wave" size={16} /> Usar voz de exemplo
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
