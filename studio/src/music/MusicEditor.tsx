import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Seg, Switch } from '../components/Controls';
import { Icon, SwapIcon } from '../components/Icon';
import { Knob } from '../components/Knob';
import { musicPlayer } from '../engine/music';
import { CONTROLS } from '../lib/controls';
import { loadBuffer } from '../lib/media';
import {
  EQ_BANDS, EQ_CONTROL, MUSIC_CONTROLS, MUSIC_DEFAULTS, MUSIC_INFO, MUSIC_PRESETS,
  effectiveSemis, musicPresetName, musicPresetSettings, normalizeMusic, type MusicNumKey,
} from '../lib/music';
import { href } from '../lib/router';
import { cssVar, useTheme } from '../lib/theme';
import type { MusicSettings } from '../lib/types';
import { cx, fmtClock } from '../lib/util';
import { renameMusic } from '../pages/Music';
import { actions, useStore } from '../store/store';
import { MusicExportDialog } from './MusicExportDialog';

function usePlayer() {
  return useSyncExternalStore(
    (l) => musicPlayer.subscribe(l),
    () => `${musicPlayer.playing}|${musicPlayer.loop}|${musicPlayer.comparing}|${musicPlayer.buffer ? musicPlayer.buffer.length : 0}|${musicPlayer.pitchOk}`,
  );
}

function useFrame(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let raf = 0;
    const tick = () => { raf = requestAnimationFrame(tick); ref.current(); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
}

/** Analisador de espectro (20 Hz a 20 kHz, escala logarítmica). */
function Spectrum() {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  const st = useRef<{ data: Float32Array | null; hold: Float32Array; colors: { acc: string; grid: string; text: string; low: string } | null }>({ data: null, hold: new Float32Array(72).fill(-120), colors: null });
  useEffect(() => {
    st.current.colors = { acc: cssVar('--accent-rgb'), grid: cssVar('--line'), text: cssVar('--text-3'), low: cssVar('--warn') };
  }, [theme]);
  useFrame(() => {
    const cv = ref.current, c = st.current.colors;
    if (!cv || !c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const bottom = h - 16, top = 6;
    const fx = (f: number) => (Math.log(f / 20) / Math.log(1000)) * w;
    const yOf = (db: number) => bottom - Math.max(0, Math.min(1, (db + 100) / 92)) * (bottom - top);
    // grade
    g.font = '10px ' + cssVar('--mono');
    g.textAlign = 'center';
    for (const [f, t] of [[50, '50'], [100, '100'], [250, '250'], [1000, '1k'], [4000, '4k'], [10000, '10k']] as [number, string][]) {
      const x = Math.round(fx(f)) + 0.5;
      g.strokeStyle = c.grid; g.beginPath(); g.moveTo(x, top); g.lineTo(x, bottom); g.stroke();
      g.fillStyle = c.text; g.fillText(t, x, h - 4);
    }
    // faixa do grave
    g.fillStyle = `rgba(${c.acc},0.05)`;
    g.fillRect(0, top, fx(120), bottom - top);
    const an = musicPlayer.analyser;
    const N = st.current.hold.length;
    const hold = st.current.hold;
    if (an && musicPlayer.playing) {
      if (!st.current.data || st.current.data.length !== an.frequencyBinCount) st.current.data = new Float32Array(an.frequencyBinCount);
      const d = st.current.data;
      an.getFloatFrequencyData(d);
      const binHz = (musicPlayer.ctx?.sampleRate || 48000) / an.fftSize;
      for (let i = 0; i < N; i++) {
        const f0 = 20 * Math.pow(1000, i / N), f1 = 20 * Math.pow(1000, (i + 1) / N);
        let b0 = Math.floor(f0 / binHz), b1 = Math.max(b0 + 1, Math.ceil(f1 / binHz));
        b0 = Math.min(b0, d.length - 1); b1 = Math.min(b1, d.length);
        let m = -140;
        for (let b = b0; b < b1; b++) if (d[b] > m) m = d[b];
        hold[i] = m > hold[i] ? m : hold[i] - 0.6;
      }
    } else {
      for (let i = 0; i < N; i++) hold[i] = Math.max(-120, hold[i] - 1.5);
    }
    const bw = w / N;
    for (let i = 0; i < N; i++) {
      const y = yOf(hold[i]);
      const x = i * bw;
      const fc = 20 * Math.pow(1000, (i + 0.5) / N);
      g.fillStyle = fc < 120 ? `rgba(${c.acc},0.95)` : `rgba(${c.acc},0.55)`;
      g.fillRect(x + 1, y, Math.max(1, bw - 2), bottom - y);
    }
  });
  return <canvas ref={ref} className="mu-spectrum" aria-label="Espectro da música (graves à esquerda, agudos à direita)" role="img" />;
}

/** Barra de posição com a forma de onda da música. */
function WaveSeek({ peaks, rate }: { peaks: number[]; rate: number }) {
  const base = useRef<HTMLCanvasElement>(null);
  const fill = useRef<HTMLCanvasElement>(null);
  const clip = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);
  const theme = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const d = musicPlayer.duration;
  const draw = useCallback(() => {
    for (const [cv, color] of [[base.current, cssVar('--cv-wave-hi')], [fill.current, cssVar('--accent')]] as [HTMLCanvasElement | null, string][]) {
      if (!cv || !box.current) continue;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = box.current.clientWidth, h = box.current.clientHeight;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      const g = cv.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = color;
      const n = peaks.length || 1, bw = w / n;
      for (let i = 0; i < n; i++) {
        const v = Math.max(0.04, peaks[i] || 0) * (h - 4);
        g.fillRect(i * bw + 0.5, (h - v) / 2, Math.max(1, bw - 1.2), v);
      }
    }
  }, [peaks]);
  useEffect(() => {
    draw();
    const ro = new ResizeObserver(draw);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [draw, theme]);
  useFrame(() => {
    const p = musicPlayer.position();
    if (clip.current) clip.current.style.width = (d ? (p / d) * 100 : 0) + '%';
    const s = fmtClock(p / rate, 1);
    if (time.current && time.current.textContent !== s) time.current.textContent = s;
  });
  const seekAt = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    musicPlayer.seek(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * d);
  };
  return (
    <div className="mu-seek-row">
      <span className="mono mu-time"><span ref={time}>0:00.0</span> <span className="dim">/ {fmtClock(d / rate, 1)}</span></span>
      <div ref={box} className="mu-seek" role="slider" tabIndex={0} aria-label="Posição na música" aria-valuemin={0} aria-valuemax={Math.round(d)}
        aria-valuenow={Math.round(musicPlayer.position())}
        onKeyDown={(e) => { if (e.key === 'ArrowRight') musicPlayer.seek(musicPlayer.position() + 5); if (e.key === 'ArrowLeft') musicPlayer.seek(musicPlayer.position() - 5); }}
        onPointerDown={(e) => { dragging.current = true; (e.target as Element).setPointerCapture(e.pointerId); seekAt(e.clientX); }}
        onPointerMove={(e) => { if (dragging.current) seekAt(e.clientX); }}
        onPointerUp={() => { dragging.current = false; }}>
        <canvas ref={base} />
        <div ref={clip} className="mu-seek-fill"><canvas ref={fill} /></div>
      </div>
    </div>
  );
}

function OutMeter() {
  const el = useRef<HTMLSpanElement>(null);
  const held = useRef(-60);
  useFrame(() => {
    const db = Math.max(-60, musicPlayer.outputLevel());
    held.current = db > held.current ? db : held.current - 1.2;
    const f = el.current;
    if (!f) return;
    f.style.width = ((held.current + 60) / 60) * 100 + '%';
    f.classList.toggle('hot', held.current > -1.5);
    f.classList.toggle('low', held.current < -45);
  });
  return <div className="meter out-meter" title="Nível de saída"><span className="meter-fill" ref={el} /></div>;
}

type Load = { state: 'loading' } | { state: 'ready' } | { state: 'error'; msg: string };

export function MusicEditor({ id }: { id: string }) {
  const m = useStore((st) => st.data.music.find((x) => x.id === id));
  const audio = useStore((st) => (m && m.audioId ? st.data.audio.find((a) => a.id === m.audioId) : undefined));
  const volume = useStore((st) => st.prefs.volume);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [info, setInfo] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [lastVol, setLastVol] = useState(volume > -40 ? volume : 0);
  usePlayer();
  const s = m ? m.settings : MUSIC_DEFAULTS;
  const audioId = m?.audioId || null;
  const sRef = useRef(s);
  sRef.current = s;

  useEffect(() => {
    if (!audioId) return;
    let alive = true;
    setLoad({ state: 'loading' });
    (async () => {
      try {
        const buf = await loadBuffer(audioId);
        if (!alive) return;
        await musicPlayer.load(buf, sRef.current);
        musicPlayer.setVolume(volume);
        if (alive) setLoad({ state: 'ready' });
      } catch (e) {
        console.error('YouTune: não deu para abrir a música', e);
        if (alive) setLoad({ state: 'error', msg: (e as Error).message || String(e) });
      }
    })();
    return () => { alive = false; void musicPlayer.leave(); };
  }, [audioId]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = useCallback((patch: Partial<MusicSettings>) => {
    const next = normalizeMusic({ ...sRef.current, ...patch });
    sRef.current = next;
    actions.updateMusic(id, { settings: next, preset: '' });
    musicPlayer.setParams(next);
  }, [id]);

  const applyPreset = (pid: string) => {
    const ps = musicPresetSettings(pid);
    if (!ps) return;
    sRef.current = ps;
    actions.updateMusic(id, { settings: ps, preset: pid });
    musicPlayer.setParams(ps);
  };

  // atalhos: Espaço toca/pausa, B compara, Home volta ao início
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || exporting) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (document.querySelector('.modal')) return;
      if (e.code === 'Space') { e.preventDefault(); musicPlayer.toggle(); }
      else if (e.key === 'b' || e.key === 'B') musicPlayer.setCompare(!musicPlayer.comparing);
      else if (e.key === 'Home') musicPlayer.seek(0);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [exporting]);

  if (!m) {
    return (
      <div className="page">
        <div className="empty"><strong>Música não encontrada</strong>Ela pode ter sido excluída em outra aba.<a className="btn btn-sm" href={href({ page: 'music' })}>Voltar para Música</a></div>
      </div>
    );
  }

  const setVol = (v: number) => { actions.setPrefs({ volume: v }); musicPlayer.setVolume(v); if (v > -40) setLastVol(v); };
  const knob = (k: MusicNumKey, size = 56, large = false) => (
    <Knob id={'mk-' + k} def={MUSIC_CONTROLS[k]} value={s[k]} defaultValue={MUSIC_DEFAULTS[k]}
      onChange={(v) => set({ [k]: v } as Partial<MusicSettings>)} size={size} large={large} onInfo={setInfo} />
  );
  const ready = load.state === 'ready' && !!audio;
  const rate = musicPlayer.comparing ? 1 : s.speed;
  const pitchWarn = ready && !musicPlayer.pitchOk && Math.abs(effectiveSemis(s)) > 1e-6;

  return (
    <div className="page mu-page">
      <header className="mu-head">
        <a className="icon-btn" href={href({ page: 'music' })} aria-label="Voltar para Música" title="Voltar para Música"><Icon name="chevronLeft" size={18} /></a>
        <div className="mu-title">
          <button type="button" className="ed-name" onClick={() => renameMusic(m)} title="Renomear">{m.name}</button>
          <span className="ed-meta">
            {audio ? <>{audio.name} · <span className="mono">{fmtClock(audio.duration)}</span> · <span className="mono">{(audio.sampleRate / 1000).toFixed(1).replace('.', ',')} kHz</span></> : 'sem áudio'}
          </span>
        </div>
        <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => { musicPlayer.pause(); setExporting(true); }}>
          <Icon name="download" size={16} /> Exportar
        </button>
      </header>

      {!audio ? (
        <div className="empty"><strong>Áudio não encontrado</strong>O arquivo desta música foi excluído da Biblioteca. Importe a música de novo na página Música.</div>
      ) : load.state === 'error' ? (
        <div className="empty"><strong>Não deu para abrir a música</strong>{load.msg}</div>
      ) : (
        <>
          <section className="mu-player" aria-busy={load.state === 'loading'}>
            <div className="mu-transport">
              <button type="button" className="icon-btn" disabled={!ready} onClick={() => musicPlayer.seek(0)} title="Voltar ao início (Home)" aria-label="Voltar ao início">
                <Icon name="toStart" size={18} />
              </button>
              <button type="button" className="play-btn" disabled={!ready} onClick={() => musicPlayer.toggle()}
                aria-label={musicPlayer.playing ? 'Pausar' : 'Tocar'} title={(musicPlayer.playing ? 'Pausar' : 'Tocar') + ' (Espaço)'}>
                {load.state === 'loading' ? <span className="spinner" /> : <SwapIcon on={musicPlayer.playing} a="play" b="pause" size={18} stroke={2.4} />}
              </button>
              <button type="button" className={cx('icon-btn', musicPlayer.loop && 'on')} disabled={!ready} aria-pressed={musicPlayer.loop}
                onClick={() => musicPlayer.setLoop(!musicPlayer.loop)} title="Repetir" aria-label="Repetir">
                <Icon name="loop" size={18} />
              </button>
              <div className="mu-compare" onMouseEnter={() => setInfo(MUSIC_INFO.compare)} onMouseLeave={() => setInfo(null)}>
                <Seg label="Comparar" value={musicPlayer.comparing ? 'a' : 'b'} onChange={(v) => musicPlayer.setCompare(v === 'a')}
                  options={[{ value: 'a', label: 'Original' }, { value: 'b', label: 'Com efeitos' }]} />
              </div>
              <div className="tp-group tp-vol mu-vol" onMouseEnter={() => setInfo(CONTROLS.volume!.help)} onMouseLeave={() => setInfo(null)}>
                <button type="button" className="icon-btn sm" onClick={() => setVol(volume > -40 ? -40 : lastVol)} aria-label={volume > -40 ? 'Silenciar' : 'Ativar som'} title={volume > -40 ? 'Silenciar' : 'Ativar som'}>
                  <SwapIcon on={volume <= -40} a="volume" b="mute" size={17} />
                </button>
                <div className="vol">
                  <input type="range" min={-40} max={6} step={0.5} value={volume} aria-label="Volume de escuta" aria-valuetext={CONTROLS.volume!.fmt(volume)}
                    style={{ ['--fill' as string]: ((volume + 40) / 46) * 100 + '%' }}
                    onChange={(e) => setVol(parseFloat(e.target.value))} onDoubleClick={() => setVol(0)} title={CONTROLS.volume!.fmt(volume)} />
                  <OutMeter />
                </div>
              </div>
            </div>
            <WaveSeek peaks={audio.peaks} rate={rate} />
            <Spectrum />
          </section>

          <section className="mu-presets" aria-label="Presets" onMouseEnter={() => setInfo(MUSIC_INFO.preset)} onMouseLeave={() => setInfo(null)}>
            {MUSIC_PRESETS.map((p) => (
              <button key={p.id} type="button" className={cx('mu-preset', m.preset === p.id && 'on')} aria-pressed={m.preset === p.id}
                onClick={() => applyPreset(p.id)} title={p.desc}>
                <strong>{p.name}</strong>
                <span>{p.desc}</span>
              </button>
            ))}
          </section>

          <p className="mu-info" aria-live="polite">
            {pitchWarn ? <span className="warn-text">A mudança de tom não carregou neste navegador: o som sai sem mudar o tom.</span>
              : info || (m.preset ? `Preset: ${musicPresetName(m.preset)}. ` : 'Ajustes personalizados. ') + MUSIC_INFO.idle}
          </p>

          <section className="mu-rack">
            <div className="mu-module">
              <h3>Grave e agudo</h3>
              <div className="mu-knobs">
                {knob('bass', 76, true)}
                {knob('bassFreq')}
                {knob('treble')}
              </div>
              <div className="mu-eq" role="group" aria-label="Equalizador">
                {EQ_BANDS.map((b, i) => (
                  <Knob key={b.f} id={'mk-eq' + i} def={{ ...EQ_CONTROL, label: 'Equalizador ' + b.label, short: b.label }}
                    value={s.eq[i]} defaultValue={0} size={44} onInfo={setInfo}
                    onChange={(v) => { const eq = s.eq.slice(); eq[i] = v; set({ eq }); }} />
                ))}
              </div>
            </div>

            <div className="mu-module">
              <h3>Volume e força</h3>
              <div className="mu-knobs">
                {knob('volume', 76, true)}
                {knob('comp')}
                {knob('drive')}
              </div>
              <div className="mu-row" onMouseEnter={() => setInfo(MUSIC_INFO.loud)} onMouseLeave={() => setInfo(null)}>
                <span className="field-label">Teto</span>
                <Seg label="Teto do volume" value={s.loud} onChange={(v) => set({ loud: v })}
                  options={[{ value: 'limit', label: 'Limpo', title: 'Limitador em −1 dB, sem distorcer' }, { value: 'clip', label: 'Estourado', title: 'Corta em 0 dB e distorce, como os remixes bass boosted' }]} />
              </div>
            </div>

            <div className="mu-module">
              <h3>Velocidade e tom</h3>
              <div className="mu-knobs">
                {knob('speed', 76, true)}
                {knob('semis')}
              </div>
              <div className="mu-row" onMouseEnter={() => setInfo(MUSIC_INFO.keepPitch)} onMouseLeave={() => setInfo(null)}>
                <Switch checked={s.keepPitch} onChange={(v) => set({ keepPitch: v })} label="Manter o tom ao mudar a velocidade" />
              </div>
            </div>

            <div className="mu-module mu-wide">
              <h3>Espaço</h3>
              <div className="mu-knobs mu-knobs-4">
                {knob('revMix')}
                {knob('revSize')}
                {knob('echoMix')}
                {knob('echoTime')}
                {knob('echoFb')}
                {knob('width')}
                {knob('eightD')}
                {knob('eightRate')}
              </div>
            </div>
          </section>
        </>
      )}

      {exporting && musicPlayer.buffer && (
        <MusicExportDialog music={m} buffer={musicPlayer.buffer} onClose={() => setExporting(false)} />
      )}
    </div>
  );
}
