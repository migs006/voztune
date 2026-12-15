import { useEffect, useRef, useState } from 'react';
import type { ControlDef } from '../lib/controls';
import { clamp, cx } from '../lib/util';

interface Props {
  def: ControlDef;
  value: number;
  defaultValue: number;
  onChange: (v: number, discrete?: boolean) => void;
  size?: number;
  large?: boolean;
  label?: string;
  onInfo?: (text: string | null) => void;
  id: string;
}

const START = -135, SWEEP = 270;

function arc(cx0: number, cy0: number, r: number, a0: number, a1: number) {
  const rad = (a: number) => ((a - 90) * Math.PI) / 180;
  const x0 = cx0 + r * Math.cos(rad(a0)), y0 = cy0 + r * Math.sin(rad(a0));
  const x1 = cx0 + r * Math.cos(rad(a1)), y1 = cy0 + r * Math.sin(rad(a1));
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  const sweep = a1 > a0 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} ${sweep} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * Knob de plugin: arraste para cima/baixo (Shift = ajuste fino), roda do mouse,
 * setas do teclado, duplo clique volta ao padrão.
 */
export function Knob({ def, value: raw, defaultValue, onChange, size = 64, large, label, onInfo, id }: Props) {
  // valor ausente (projeto salvo antes do controle existir): mostra o padrão em vez de NaN
  const value = Number.isFinite(raw) ? raw : Number.isFinite(defaultValue) ? defaultValue! : def.min;
  const [drag, setDrag] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const st = useRef({ y: 0, v: 0 });
  const range = def.max - def.min;
  const norm = clamp((value - def.min) / range, 0, 1);
  const angle = START + norm * SWEEP;
  const zero = def.bipolar ? START + ((0 - def.min) / range) * SWEEP : START;

  const quant = (v: number) => {
    const q = Math.round((v - def.min) / def.step) * def.step + def.min;
    return clamp(parseFloat(q.toFixed(4)), def.min, def.max);
  };
  const set = (v: number) => { const q = quant(v); if (q !== value) onChange(q); };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    ref.current?.focus();
    (e.target as Element).setPointerCapture(e.pointerId);
    st.current = { y: e.clientY, v: value };
    setDrag(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const px = e.shiftKey ? 900 : 180;
    set(st.current.v + ((st.current.y - e.clientY) / px) * range);
  };
  const end = () => setDrag(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const dir = e.deltaY < 0 ? 1 : -1;
      const stepN = range / def.step > 60 ? Math.max(def.step, Math.round(range / 100 / def.step) * def.step) : def.step;
      set(value + dir * stepN * (e.shiftKey ? 0.2 : 1));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const onKey = (e: React.KeyboardEvent) => {
    const big = Math.max(def.step, Math.round(range / 10 / def.step) * def.step);
    let v: number | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') v = value + (e.shiftKey ? big : def.step);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') v = value - (e.shiftKey ? big : def.step);
    else if (e.key === 'PageUp') v = value + big;
    else if (e.key === 'PageDown') v = value - big;
    else if (e.key === 'Home') v = def.min;
    else if (e.key === 'End') v = def.max;
    if (v !== null) { e.preventDefault(); set(v); }
  };

  const s = size, c = s / 2, r = s / 2 - 4, inner = r - (large ? 9 : 7);
  const rad = ((angle - 90) * Math.PI) / 180;
  const name = label || def.short || def.label;
  const info = () => onInfo?.(`${def.label}: ${def.help}`);

  return (
    <div className={cx('knob', large && 'lg', drag && 'dragging')} onMouseEnter={info} onMouseLeave={() => onInfo?.(null)}>
      <div
        ref={ref}
        className="knob-dial"
        role="slider"
        tabIndex={0}
        id={id}
        aria-label={def.label}
        aria-valuemin={def.min}
        aria-valuemax={def.max}
        aria-valuenow={value}
        aria-valuetext={def.fmt(value)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={() => onChange(defaultValue, true)}
        onKeyDown={onKey}
        onFocus={info}
        onBlur={() => onInfo?.(null)}
        title="Arraste para cima ou para baixo. Duplo clique volta ao padrão."
      >
        <svg width={s} height={s}>
          <path d={arc(c, c, r, START, START + SWEEP)} stroke="var(--knob-track)" strokeWidth={large ? 4 : 3} fill="none" strokeLinecap="round" />
          {Math.abs(angle - zero) > 0.5 && (
            <path d={arc(c, c, r, Math.min(zero, angle), Math.max(zero, angle))} stroke="var(--accent)" strokeWidth={large ? 4 : 3} fill="none" strokeLinecap="round" />
          )}
          <circle cx={c} cy={c} r={inner} fill="url(#kg)" stroke="var(--knob-edge)" style={{ filter: 'var(--knob-shadow)' }} />
          <defs>
            <radialGradient id="kg" cx="50%" cy="30%" r="75%">
              <stop offset="0" stopColor="var(--knob-top)" />
              <stop offset="1" stopColor="var(--knob-bottom)" />
            </radialGradient>
          </defs>
          <line x1={c + Math.cos(rad) * inner * 0.35} y1={c + Math.sin(rad) * inner * 0.35}
            x2={c + Math.cos(rad) * (inner - 3)} y2={c + Math.sin(rad) * (inner - 3)}
            stroke="var(--knob-tick)" strokeWidth={2} strokeLinecap="round" />
        </svg>
      </div>
      <span className="knob-label">{name}</span>
      <output className="knob-value" htmlFor={id}>{def.fmt(value)}</output>
    </div>
  );
}
