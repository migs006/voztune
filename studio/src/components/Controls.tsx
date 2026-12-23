import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ControlDef } from '../lib/controls';
import { cx } from '../lib/util';
import { Pill, useGhost } from '../lib/motion';
import { Icon } from './Icon';

export function HSlider({ id, def, value, defaultValue, onChange, onInfo, label }: {
  id: string; def: ControlDef; value: number; defaultValue: number; onChange: (v: number, discrete?: boolean) => void;
  onInfo?: (t: string | null) => void; label?: string;
}) {
  const pct = ((value - def.min) / (def.max - def.min)) * 100;
  const info = () => onInfo?.(`${def.label}: ${def.help}`);
  return (
    <div className="hslider" onMouseEnter={info} onMouseLeave={() => onInfo?.(null)}>
      <label htmlFor={id}>{label || def.label}</label>
      <output htmlFor={id}>{def.fmt(value)}</output>
      <input
        id={id} type="range" min={def.min} max={def.max} step={def.step} value={value}
        style={{ ['--fill' as string]: pct + '%' }}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onDoubleClick={() => onChange(defaultValue, true)}
        onFocus={info} onBlur={() => onInfo?.(null)}
        aria-valuetext={def.fmt(value)}
      />
    </div>
  );
}

export function Switch({ checked, onChange, label, id, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; id?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" id={id} aria-checked={checked} className="switch" disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="switch-track" />
      {label && <span>{label}</span>}
    </button>
  );
}

export function Power({ on, onChange, label, title }: { on: boolean; onChange: (v: boolean) => void; label: string; title?: string }) {
  return (
    <button type="button" className="power" aria-pressed={on} onClick={() => onChange(!on)} title={title}>
      <span className="led" />
      {label}
    </button>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
      <Pill active={'[aria-pressed="true"]'} value={value} />
    </div>
  );
}

// ------------------------------------------------------------------ menu flutuante
export interface MenuItem {
  label?: ReactNode;
  icon?: Parameters<typeof Icon>[0]['name'];
  onSelect?: () => void;
  danger?: boolean;
  sep?: boolean;
  head?: string;
  checked?: boolean;
  className?: string;
}

export function Menu({ anchor, items, onClose, align = 'end', width }: {
  anchor: HTMLElement; items: MenuItem[]; onClose: () => void; align?: 'start' | 'end'; width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; origin: string } | null>(null);
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const m = { width: ref.current!.offsetWidth, height: ref.current!.offsetHeight }; // sem a escala da animação de abrir
    let left = align === 'end' ? r.right - m.width : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - m.width - 8));
    let top = r.bottom + 6;
    const up = top + m.height > window.innerHeight - 8;
    if (up) top = Math.max(8, r.top - m.height - 6);
    // o menu cresce a partir do botão que o abriu
    setPos({ left, top, origin: `${Math.round(r.left + r.width / 2 - left)}px ${up ? '100%' : '0'}` });
  }, [anchor, align]);
  useGhost(ref, 'menu');
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); anchor.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const els = Array.from(ref.current?.querySelectorAll<HTMLElement>('.menu-item') || []);
        const i = els.indexOf(document.activeElement as HTMLElement);
        const n = e.key === 'ArrowDown' ? (i + 1) % els.length : (i - 1 + els.length) % els.length;
        els[n]?.focus();
      }
    };
    const t = setTimeout(() => ref.current?.querySelector<HTMLElement>('.menu-item')?.focus(), 0);
    window.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', down); window.removeEventListener('keydown', key); window.removeEventListener('resize', onClose); };
  }, [anchor, onClose]);
  return createPortal(
    <div ref={ref} className="menu" role="menu" style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width, transformOrigin: pos?.origin }}>
      {items.map((it, i) => {
        if (it.sep) return <div key={i} className="menu-sep" />;
        if (it.head) return <div key={i} className="menu-head">{it.head}</div>;
        return (
          <button key={i} type="button" role={it.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={it.checked}
            className={cx('menu-item', it.danger && 'danger', it.className)}
            onClick={() => { onClose(); it.onSelect?.(); }}>
            {it.icon && <Icon name={it.icon} size={16} />}
            <span style={{ flex: 1, minWidth: 0 }}>{it.label}</span>
            {it.checked && <Icon name="check" size={16} className="menu-check" />}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

/** Botão que abre um menu. */
export function MenuButton({ items, children, className, label, align, width }: {
  items: MenuItem[]; children: ReactNode; className?: string; label: string; align?: 'start' | 'end'; width?: number;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button" className={className} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
        {children}
      </button>
      {open && ref.current && <Menu anchor={ref.current} items={items} onClose={() => setOpen(false)} align={align} width={width} />}
    </>
  );
}

// ------------------------------------------------------------------ modal
export function Modal({ title, onClose, children, footer, wide, labelledBy }: {
  title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; labelledBy?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // onClose costuma ser uma função nova a cada render. Se o efeito dependesse dela, cada letra
  // digitada numa janela o refaria, e a limpeza tiraria o cursor do campo.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
      if (e.key === 'Tab' && ref.current) {
        const f = Array.from(ref.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter((el) => !el.hasAttribute('disabled'));
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', key, true);
    const t = setTimeout(() => {
      const el = ref.current?.querySelector<HTMLElement>('[data-autofocus], .modal-body input, .modal-body select, .modal-body button');
      el?.focus();
    }, 30);
    return () => { window.removeEventListener('keydown', key, true); clearTimeout(t); prev?.focus?.(); };
  }, []);
  const scrim = useRef<HTMLDivElement>(null);
  useGhost(scrim, 'scrim');
  const hid = labelledBy || 'modal-title';
  return createPortal(
    <div className="scrim" ref={scrim} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={cx('modal', wide && 'wide')} role="dialog" aria-modal="true" aria-labelledby={hid}>
        <div className="modal-head">
          <h2 id={hid}>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="close" size={16} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Miniatura de forma de onda a partir de picos 0..1. */
export function MiniWave({ peaks, width = 64, height = 28, active }: { peaks: number[]; width?: number; height?: number; active?: boolean }) {
  const n = Math.max(1, Math.floor(width / 2.5));
  const bars: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i / n) * peaks.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * peaks.length));
    let p = 0;
    for (let j = a; j < b; j++) p = Math.max(p, peaks[j] || 0);
    bars.push(p);
  }
  return (
    <svg className="miniwave" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <rect width={width} height={height} rx="3" fill="var(--bg-1)" />
      {bars.map((p, i) => {
        const h = Math.max(1.5, p * (height - 8));
        return <rect key={i} x={i * 2.5 + 1.5} y={(height - h) / 2} width="1.5" height={h} rx="0.75" fill={active ? 'var(--accent)' : 'var(--text-3)'} />;
      })}
    </svg>
  );
}
