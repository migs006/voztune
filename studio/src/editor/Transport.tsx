import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Seg } from '../components/Controls';
import { Icon } from '../components/Icon';
import { engine } from '../engine/engine';
import { CONTROLS, INFO } from '../lib/controls';
import { fmtClock } from '../lib/util';
import { actions, useStore } from '../store/store';
import type { View } from './view';

export function useEngine() {
  return useSyncExternalStore(
    (l) => engine.subscribe(l),
    () => `${engine.playing}|${engine.loop}|${engine.comparing}|${engine.micOn}|${engine.recording}|${engine.mode}|${engine.buffer ? engine.buffer.length : 0}|${engine.beat ? engine.beat.length : 0}|${engine.beatPlaying}|${engine.synthRecording}`,
  );
}

/** Medidor de saída (atualizado fora do React). */
export function OutMeter() {
  const fill = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0, held = -60;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const db = Math.max(-60, engine.outputLevel());
      held = db > held ? db : held - 1.2;
      const el = fill.current;
      if (!el) return;
      el.style.width = ((held + 60) / 60) * 100 + '%';
      el.classList.toggle('hot', held > -3);
      el.classList.toggle('low', held < -45);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div className="meter out-meter" title="Nível de saída"><span className="meter-fill" ref={fill} /></div>;
}

/** Tempo atual e cursor da barra de progresso (atualizados fora do React). */
function useFrame(fn: () => void) {
  useEffect(() => {
    let raf = 0;
    const tick = () => { raf = requestAnimationFrame(tick); fn(); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
function TimeText() {
  const cur = useRef<HTMLSpanElement>(null);
  useFrame(() => { const s = fmtClock(engine.position(), 2); if (cur.current && cur.current.textContent !== s) cur.current.textContent = s; });
  return <span className="t-cur mono" ref={cur}>0:00.00</span>;
}
function Head() {
  const el = useRef<HTMLSpanElement>(null);
  useFrame(() => {
    const d = engine.duration, t = engine.position();
    if (el.current) { el.current.style.left = (d ? (t / d) * 100 : 0) + '%'; }
    const fill = el.current?.previousElementSibling as HTMLElement | null;
    if (fill) fill.style.width = (d ? (t / d) * 100 : 0) + '%';
  });
  return <><span className="pb-fill" /><span ref={el} className="pb-head" /></>;
}

export function Transport({ view, plotW, onInfo }: {
  view: View | null; plotW: number; onInfo: (t: string | null) => void;
}) {
  useEngine();
  const volume = useStore((s) => s.prefs.volume);
  const [lastVol, setLastVol] = useState(volume > -40 ? volume : 0);
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const d = engine.duration;
  const has = !!engine.buffer;

  const seekAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    engine.seek(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * d);
  };
  const setVol = (v: number) => { actions.setPrefs({ volume: v }); engine.setVolume(v); if (v > -40) setLastVol(v); };
  const winL = view && d ? (view.start / d) * 100 : 0;
  const winW = view && d ? Math.min(100, (plotW / view.pps / d) * 100) : 100;

  return (
    <div className="transport">
      <div className="tp-group">
        <button type="button" className="icon-btn hide-xs" disabled={!has} onClick={() => engine.seek(0)} title="Voltar ao início (Home)" aria-label="Voltar ao início">
          <Icon name="toStart" size={18} />
        </button>
        <button type="button" className="play-btn" disabled={!has} onClick={() => engine.toggle()} aria-label={engine.playing ? 'Pausar' : 'Tocar'} title={(engine.playing ? 'Pausar' : 'Tocar') + ' (Espaço)'}>
          <Icon name={engine.playing ? 'pause' : 'play'} size={18} stroke={2.4} />
        </button>
        <button type="button" className={'icon-btn hide-xs' + (engine.loop ? ' on' : '')} disabled={!has} aria-pressed={engine.loop}
          onClick={() => engine.setLoop(!engine.loop)} title="Repetir" aria-label="Repetir">
          <Icon name="loop" size={18} />
        </button>
      </div>

      <div className="tp-time">
        <TimeText />
        <span className="t-dur mono">/ {fmtClock(d, 2)}</span>
      </div>

      <div className="pb" ref={track} role="slider" aria-label="Posição" aria-valuemin={0} aria-valuemax={Math.round(d)} tabIndex={has ? 0 : -1}
        aria-valuenow={Math.round(engine.position())}
        onKeyDown={(e) => { if (e.key === 'ArrowRight') engine.seek(engine.position() + 5); if (e.key === 'ArrowLeft') engine.seek(engine.position() - 5); }}
        onPointerDown={(e) => { if (!has) return; dragging.current = true; (e.target as Element).setPointerCapture(e.pointerId); seekAt(e.clientX); }}
        onPointerMove={(e) => { if (dragging.current) seekAt(e.clientX); }}
        onPointerUp={() => { dragging.current = false; }}>
        <span className="pb-track" />
        {view && winW < 99.5 && <span className="pb-window" style={{ left: winL + '%', width: winW + '%' }} />}
        <Head />
      </div>

      <div className="tp-group" onMouseEnter={() => onInfo(INFO.compare)} onMouseLeave={() => onInfo(null)}>
        <Seg label="Comparar" value={engine.comparing ? 'a' : 'b'} onChange={(v) => engine.setCompare(v === 'a')}
          options={[{ value: 'a', label: 'Original' }, { value: 'b', label: 'Com efeito' }]} />
      </div>

      <div className="tp-group tp-vol" onMouseEnter={() => onInfo(CONTROLS.volume!.help)} onMouseLeave={() => onInfo(null)}>
        <button type="button" className="icon-btn sm" onClick={() => setVol(volume > -40 ? -40 : lastVol)} aria-label={volume > -40 ? 'Silenciar' : 'Ativar som'} title={volume > -40 ? 'Silenciar' : 'Ativar som'}>
          <Icon name={volume > -40 ? 'volume' : 'mute'} size={17} />
        </button>
        <div className="vol">
          <input type="range" min={-40} max={6} step={0.5} value={volume} aria-label="Volume" aria-valuetext={CONTROLS.volume!.fmt(volume)}
            style={{ ['--fill' as string]: ((volume + 40) / 46) * 100 + '%' }}
            onChange={(e) => setVol(parseFloat(e.target.value))} onDoubleClick={() => setVol(0)} title={CONTROLS.volume!.fmt(volume)} />
          <OutMeter />
        </div>
      </div>
    </div>
  );
}

/** Zoom da linha do tempo (fica no canto da régua). */
export function ZoomControls({ view, setView, plotW, children }: { view: View | null; setView: (v: View) => void; plotW: number; children?: ReactNode }) {
  useEngine();
  const d = engine.duration;
  const has = !!engine.buffer && !!view;
  const zoom = (k: number) => {
    if (!view || !d) return;
    const pos = engine.position();
    const minPps = plotW / d;
    const pps = Math.max(minPps, Math.min(600, view.pps * k));
    const span = plotW / pps;
    const center = pos >= view.start && pos <= view.start + plotW / view.pps ? pos : view.start + plotW / view.pps / 2;
    setView({ pps, start: Math.max(0, Math.min(center - span / 2, d - span)) });
  };
  return (
    <div className="zoom">
      {children}
      <button type="button" className="icon-btn sm" disabled={!has} onClick={() => zoom(1 / 1.6)} aria-label="Afastar" title="Afastar (Ctrl + roda)"><Icon name="zoomOut" size={15} /></button>
      <button type="button" className="icon-btn sm" disabled={!has} onClick={() => d && setView({ start: 0, pps: plotW / d })} aria-label="Ver o áudio inteiro" title="Ver o áudio inteiro"><Icon name="fit" size={15} /></button>
      <button type="button" className="icon-btn sm" disabled={!has} onClick={() => zoom(1.6)} aria-label="Aproximar" title="Aproximar (Ctrl + roda)"><Icon name="zoomIn" size={15} /></button>
    </div>
  );
}
