import { useEffect, useRef } from 'react';
import { engine } from '../engine/engine';

/** Visor de afinação: nota cantada, desvio corrigido e nota de saída (atualiza fora do React). */
export function Readout({ active, autotuneOn }: { active: boolean; autotuneOn: boolean }) {
  const inN = useRef<HTMLSpanElement>(null), inC = useRef<HTMLSpanElement>(null);
  const outN = useRef<HTMLSpanElement>(null), outC = useRef<HTMLSpanElement>(null);
  const needle = useRef<HTMLSpanElement>(null), fill = useRef<HTMLSpanElement>(null);
  const corr = useRef<HTMLSpanElement>(null);
  const on = useRef(autotuneOn);
  on.current = autotuneOn;

  useEffect(() => {
    let raf = 0, lastT = 0;
    const set = (el: HTMLElement | null, t: string) => { if (el && el.textContent !== t) el.textContent = t; };
    const cents = (c: number) => (c > 0 ? '+' : c < 0 ? '−' : '±') + Math.abs(c) + 'c';
    const tick = (ms: number) => {
      raf = requestAnimationFrame(tick);
      if (ms - lastT < 33) return;
      lastT = ms;
      const f = engine.last;
      const live = active && f && f.voiced && (engine.playing || engine.micOn);
      if (!live || !f) {
        set(inN.current, '–'); set(inC.current, ''); set(outN.current, '–'); set(outC.current, ''); set(corr.current, '');
        if (needle.current) needle.current.style.left = '50%';
        if (fill.current) fill.current.style.width = '0';
        return;
      }
      const a = midiToNoteName(f.midiIn);
      const outMidi = on.current ? f.midiOut : f.midiIn;
      const b = midiToNoteName(outMidi);
      set(inN.current, a.name); set(inC.current, cents(a.cents));
      set(outN.current, b.name); set(outC.current, cents(b.cents));
      // desvio do que foi cantado em relação à nota-alvo
      const dev = f.target >= 0 ? Math.max(-50, Math.min(50, (f.midiIn - f.target) * 100)) : a.cents;
      if (needle.current) needle.current.style.left = 50 + dev + '%';
      const shift = on.current ? Math.round((f.midiOut - f.midiIn) * 100) : 0;
      if (fill.current) {
        const w = Math.min(50, Math.abs(dev));
        fill.current.style.width = w + '%';
        fill.current.style.left = dev < 0 ? 50 - w + '%' : '50%';
      }
      set(corr.current, on.current ? `correção ${shift > 0 ? '+' : shift < 0 ? '−' : ''}${Math.abs(shift)}c` : 'sem correção');
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  return (
    <div className="readout" aria-live="off">
      <div className="ro-cell">
        <span className="ro-label">Cantado</span>
        <span className="ro-note mono" ref={inN}>–</span>
        <span className="ro-cents mono" ref={inC} />
      </div>
      <div className="ro-meter">
        <div className="ro-scale">
          <span className="ro-fill" ref={fill} />
          <span className="ro-center" />
          <span className="ro-needle" ref={needle} />
        </div>
        <div className="ro-ticks mono"><span>−50</span><span>0</span><span>+50</span></div>
        <span className="ro-corr mono" ref={corr} />
      </div>
      <div className="ro-cell out">
        <span className="ro-label">Saída</span>
        <span className="ro-note mono" ref={outN}>–</span>
        <span className="ro-cents mono" ref={outC} />
      </div>
    </div>
  );
}
