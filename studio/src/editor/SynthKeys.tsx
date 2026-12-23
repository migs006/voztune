/*
 * Teclado do synth embaixo da linha do tempo: piano na tela (clique ou arraste)
 * e teclas do computador (A W S E D F T G Y H U J K O L P Ç; Z e X mudam a oitava).
 * Também grava a faixa do synth tocando junto com o áudio do projeto.
 */
import { useEffect, useRef, useState } from 'react';
import { confirmDialog } from '../components/Dialogs';
import { Icon } from '../components/Icon';
import { engine, type KeyTarget } from '../engine/engine';
import { KEYMAP } from '../lib/synth';
import { cx } from '../lib/util';

const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
// Com teclado físico o piano mostra só as notas que as letras tocam (Dó até Mi da oitava de cima).
// Em tela de toque (sem teclado) mostra duas oitavas inteiras.
const KEY_SPAN = Math.max(...Object.values(KEYMAP));
const TOUCH_SPAN = 24;
const touchOnly = () => typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;
// letra impressa na tecla do computador que toca cada nota (a partir do Dó da esquerda)
const PC_LABEL: Record<number, string> = Object.fromEntries(
  Object.entries(KEYMAP).map(([code, off]) => [off, code === 'Semicolon' ? 'Ç' : code.replace('Key', '')]),
);

interface Props {
  target: KeyTarget;       // synth (aba Synth) ou coro (harmonizador no modo Teclado)
  canRecord: boolean;
  recordHint: string;
  recording: boolean;
  onRecord: () => void;
  onStop: () => void;
  notes: number;
  onClear: () => void;
  onInfo: (t: string | null) => void;
  solo?: boolean;          // página Synths: sem projeto por trás
}

const noteLabel = (m: number) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

export function SynthKeys({ target, canRecord, recordHint, recording, onRecord, onStop, notes, onClear, onInfo, solo }: Props) {
  const [base, setBase] = useState(48); // Dó 3
  const [down, setDown] = useState<Set<number>>(new Set());
  const [span, setSpan] = useState(() => (touchOnly() ? TOUCH_SPAN : KEY_SPAN));
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(hover: none)');
    const upd = () => setSpan(mq.matches ? TOUCH_SPAN : KEY_SPAN);
    mq.addEventListener?.('change', upd);
    return () => mq.removeEventListener?.('change', upd);
  }, []);
  const targetRef = useRef(target);
  targetRef.current = target;
  const baseRef = useRef(base);
  baseRef.current = base;
  const pcKeys = useRef(new Map<string, number>()); // tecla do computador -> nota tocada
  const mouse = useRef<number | null>(null);

  // pitch bend: faixa de arrastar (volta ao meio ao soltar) e setas ↑ ↓ (sobem até o fim em ~0,2 s)
  const [bend, setBendState] = useState(0);
  const bendRef = useRef(0);
  const setBend = (v: number) => {
    v = Math.max(-1, Math.min(1, v));
    if (v === bendRef.current) return;
    bendRef.current = v; setBendState(v); engine.synthBend(v);
  };
  const arrow = useRef(0);   // −1, 0 ou 1: seta segurada
  const raf = useRef(0);
  const stepArrow = () => {
    raf.current = 0;
    const want = arrow.current, cur = bendRef.current;
    if (want === cur) return;
    const step = 1 / 12; // ~0,2 s a 60 quadros por segundo
    setBend(Math.abs(want - cur) <= step ? want : cur + Math.sign(want - cur) * step);
    raf.current = requestAnimationFrame(stepArrow);
  };
  const goArrow = (v: number) => { arrow.current = v; if (!raf.current) raf.current = requestAnimationFrame(stepArrow); };
  const bendDrag = useRef(false);
  const bendAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setBend((r.top + r.height / 2 - e.clientY) / (r.height / 2 - 6));
  };

  const press = (n: number, on: boolean) => {
    void engine.synthKey(n, on);
    setDown((d) => { const x = new Set(d); if (on) x.add(n); else x.delete(n); return x; });
  };

  // teclado do computador
  useEffect(() => {
    const busy = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    };
    const kd = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || busy(e) || document.querySelector('.scrim')) return;
      if (targetRef.current === 'synth' && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
        e.preventDefault();
        if (!e.repeat) goArrow(e.code === 'ArrowUp' ? 1 : -1);
        return;
      }
      if (e.code === 'KeyZ' || e.code === 'KeyX') {
        e.preventDefault();
        if (!e.repeat) setBase((b) => Math.max(24, Math.min(84, b + (e.code === 'KeyZ' ? -12 : 12))));
        return;
      }
      const off = KEYMAP[e.code];
      if (off === undefined) return;
      e.preventDefault();
      if (e.repeat || pcKeys.current.has(e.code)) return;
      const n = baseRef.current + off;
      pcKeys.current.set(e.code, n);
      press(n, true);
    };
    const ku = (e: KeyboardEvent) => {
      if ((e.code === 'ArrowUp' && arrow.current === 1) || (e.code === 'ArrowDown' && arrow.current === -1)) { goArrow(0); return; }
      const n = pcKeys.current.get(e.code);
      if (n === undefined) return;
      pcKeys.current.delete(e.code);
      press(n, false);
    };
    const blur = () => { pcKeys.current.clear(); mouse.current = null; setDown(new Set()); engine.synthAllOff(); arrow.current = 0; bendRef.current = 0; setBendState(0); };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
      if (engine.synthRecording) engine.stopSynthRec();
      engine.synthAllOff();
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, []);

  // mouse/toque: aperta, arrasta de uma tecla para outra, solta em qualquer lugar
  useEffect(() => {
    const up = () => { if (mouse.current !== null) { press(mouse.current, false); mouse.current = null; } };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);
  const keyDown = (n: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    if (mouse.current !== null) press(mouse.current, false);
    mouse.current = n;
    press(n, true);
  };
  const keyEnter = (n: number) => () => {
    if (mouse.current === null || mouse.current === n) return;
    press(mouse.current, false);
    mouse.current = n;
    press(n, true);
  };

  // brancas da esquerda para a direita; cada preta fica na divisa depois da branca anterior
  const whites: number[] = [];
  const blackAt: { n: number; w: number }[] = [];
  for (let off = 0; off <= span; off++) {
    if (WHITE_PCS.includes(off % 12)) whites.push(base + off);
    else blackAt.push({ n: base + off, w: whites.length });
  }
  const W = whites.length;
  const blacks = blackAt.map(({ n, w }) => ({ n, left: w / W }));

  return (
    <div className={cx('synth-keys', target === 'coro' && 'sk-coro')} onMouseEnter={() => onInfo(target === 'coro'
      ? 'Teclado do coro: segure as notas do acorde (até 4) e cante. Cada nota vira uma cópia da sua voz, como o harmonizador da Imogen Heap em Hide and Seek. Sem tecla segurada, só sai a sua voz. Use o teclado do computador (A = Dó, W = Dó#… até Ç; Z e X mudam a oitava). No Microfone, os acordes tocados durante a gravação entram junto; no Arquivo, use "Gravar acordes".'
      : solo ? 'Teclado do synth: clique nas teclas ou use o teclado do computador (A = Dó, W = Dó#, S = Ré… até Ç). Z e X descem e sobem uma oitava. Setas ↑ e ↓ (ou a faixa ao lado do piano) entortam a nota. "Gravar" guarda o que você tocar.'
      : 'Teclado do synth: clique nas teclas ou use o teclado do computador (A = Dó, W = Dó#, S = Ré… até Ç). Z e X descem e sobem uma oitava. Setas ↑ e ↓ (ou a faixa ao lado do piano) fazem pitch bend. Em "Gravar faixa" o áudio do projeto toca e o que você tocar vira a faixa do synth.')} onMouseLeave={() => onInfo(null)}>
      <div className="sk-side">
        <span className="sk-title">{target === 'coro' ? 'Teclado do coro' : 'Teclado do synth'}</span>
        <div className="sk-oct" role="group" aria-label="Oitava do teclado">
          <kbd className="sk-kbd" aria-hidden="true">Z</kbd>
          <button type="button" className="icon-btn" aria-label="Oitava abaixo (Z)" title="Oitava abaixo (Z)" disabled={base <= 24} onClick={() => setBase((b) => b - 12)}><Icon name="chevronLeft" size={16} /></button>
          <span className="mono sk-oct-label">{noteLabel(base)}</span>
          <button type="button" className="icon-btn" aria-label="Oitava acima (X)" title="Oitava acima (X)" disabled={base >= 84} onClick={() => setBase((b) => b + 12)}><Icon name="chevronRight" size={16} /></button>
          <kbd className="sk-kbd" aria-hidden="true">X</kbd>
        </div>
        {recording ? (
          <button type="button" className="btn btn-sm sk-rec on" onClick={onStop}><Icon name="stop" size={13} /> Parar</button>
        ) : (
          <button type="button" className="btn btn-sm sk-rec" disabled={!canRecord} title={recordHint} onClick={onRecord}><Icon name="record" size={13} /> {target === 'coro' ? 'Gravar acordes' : solo ? 'Gravar' : 'Gravar faixa'}</button>
        )}
        {!solo && <div className="sk-track">
          <span className="sk-count">{notes ? `${notes} ${notes === 1 ? 'nota' : 'notas'} na faixa` : 'Faixa vazia'}</span>
          {notes > 0 && !recording && (
            <button type="button" className="link-btn" onClick={async () => {
              if (await confirmDialog(target === 'coro' ? 'Apagar os acordes do coro?' : 'Apagar a faixa do synth?', `As ${notes} notas gravadas serão apagadas. Ctrl+Z desfaz.`, 'Apagar', true)) onClear();
            }}>Apagar</button>
          )}
        </div>}
      </div>
      {target === 'synth' && (
        <div className={cx('sk-bend', bend !== 0 && 'on')} role="slider" tabIndex={-1} aria-label="Pitch bend" aria-orientation="vertical"
          aria-valuemin={-1} aria-valuemax={1} aria-valuenow={Math.round(bend * 100) / 100}
          title="Pitch bend: arraste para cima ou para baixo (volta ao meio ao soltar). Setas ↑ e ↓ também."
          onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); bendDrag.current = true; bendAt(e); }}
          onPointerMove={(e) => { if (bendDrag.current) bendAt(e); }}
          onPointerUp={() => { bendDrag.current = false; setBend(0); }}
          onPointerCancel={() => { bendDrag.current = false; setBend(0); }}>
          <span className="sk-bend-mid" aria-hidden="true" />
          <span className="sk-bend-dot" aria-hidden="true" style={{ top: `calc(50% - ${bend * 50}% + ${bend * 6}px)` }} />
        </div>
      )}
      <div className="sk-piano" role="group" aria-label={target === 'coro' ? 'Teclado do coro' : 'Teclado do synth'}>
        {whites.map((n) => (
          <button key={n} type="button" tabIndex={-1} className={cx('sk-w', down.has(n) && 'down')} aria-label={`Tocar ${noteLabel(n)}`}
            onPointerDown={keyDown(n)} onPointerEnter={keyEnter(n)}>
            {PC_LABEL[n - base] !== undefined && <kbd className="sk-k" aria-hidden="true">{PC_LABEL[n - base]}</kbd>}
            {n % 12 === 0 && <span>{noteLabel(n)}</span>}
          </button>
        ))}
        {blacks.map(({ n, left }) => (
          <button key={n} type="button" tabIndex={-1} className={cx('sk-b', down.has(n) && 'down')} aria-label={`Tocar ${noteLabel(n)}`}
            style={{ left: `calc(${left * 100}% - ${0.32 * 100 / W}%)`, width: `${0.64 * 100 / W}%` }}
            onPointerDown={keyDown(n)} onPointerEnter={keyEnter(n)}>
            {PC_LABEL[n - base] !== undefined && <kbd className="sk-k" aria-hidden="true">{PC_LABEL[n - base]}</kbd>}
          </button>
        ))}
      </div>
    </div>
  );
}
