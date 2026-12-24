import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Modal, Seg, Switch } from '../components/Controls';
import { Icon } from '../components/Icon';
import { Knob } from '../components/Knob';
import { toast } from '../components/Toasts';
import type { ControlDef } from '../lib/controls';
import { ACCEPT, MAX_SOUND, importFile } from '../lib/media';
import { clamp, cx, fmtClock } from '../lib/util';
import { actions, getState, useStore } from '../store/store';
import { EQ_MIN, FX_BEATS, PADS, SOUNDS, PAD_FX, PAD_JUMPS, SPIN, TEMPO_RANGES, dj, type DeckId, type FxType, type PadMode } from './dj';
import { DECK_COLOR, HOT, HOT_VARS, drawOverview, drawWave, jogAngle, useFrame } from './draw';
import { DEMOS, SAMPLES } from './sounds';
import { MODEL_MB, comeback, isolate, stems, weakDevice } from './stems';

const useDj = () => useSyncExternalStore(dj.subscribe, dj.snapshot);
const fail = (e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error');
const num = (v: number, d: number) => v.toFixed(d).replace('.', ',').replace('-', '−');
const sign = (v: number, d: number) => (v > 0 ? '+' : '') + num(v, d);

dj.onError = fail;
stems.onNotice = (t) => toast(t, 'error', 8000);
// a gravação pode terminar de salvar depois de a pessoa sair da página
dj.onRecSaved = ({ item, error, full }) => {
  if (item) toast(`${full ? 'A gravação chegou a 30 minutos e parou. ' : ''}"${item.name}" salva na Biblioteca.`);
  else toast(error || 'Não consegui salvar a gravação.', 'error', 8000);
};

/** Botão que funciona enquanto está apertado (mouse, dedo ou Espaço/Enter). */
function hold(down: () => void, up: () => void) {
  return {
    onPointerDown: (e: React.PointerEvent) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture?.(e.pointerId); down(); },
    onPointerUp: up, onPointerCancel: up, onLostPointerCapture: up,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) down(); } },
    onKeyUp: (e: React.KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); up(); } },
    onBlur: up,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}

/** A tecla que faz o mesmo que o botão. */
const Key = ({ k }: { k: string }) => <kbd className="dj-kbd" aria-hidden="true">{k}</kbd>;

type Info = (t: string | null) => void;
const tip = (setInfo: Info, t: string) => ({ onMouseEnter: () => setInfo(t), onMouseLeave: () => setInfo(null) });

// ------------------------------------------------------------------ fader
function Fader({ value, min, max, step, zero, onChange, label, text, horizontal, className }: {
  value: number; min: number; max: number; step: number; zero: number; onChange: (v: number) => void;
  label: string; text: string; horizontal?: boolean; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const grab = useRef<{ at: number; v: number } | null>(null);
  const set = (v: number) => onChange(clamp(Math.round(v / step) * step, min, max));
  const pct = (v: number) => ((v - min) / (max - min)) * 100;
  const size = () => { const r = ref.current!.getBoundingClientRect(); return (horizontal ? r.width : r.height) - 26; };
  return (
    <div ref={ref} role="slider" tabIndex={0} className={cx('fader', horizontal && 'h', className)} aria-label={label} aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={Math.round(value * 100) / 100} aria-valuetext={text} title={`${label}. Duplo clique volta ao normal.`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect(), at = horizontal ? e.clientX : -e.clientY;
        // clicar no trilho leva o fader até ali; pegar no botão dele não dá salto
        const p = horizontal ? (e.clientX - r.left - 13) / size() : 1 - (e.clientY - r.top - 13) / size();
        let v = value;
        if (Math.abs(p - pct(value) / 100) * size() > 14) { v = min + clamp(p, 0, 1) * (max - min); set(v); }
        grab.current = { at, v };
      }}
      onPointerMove={(e) => { const g = grab.current; if (g) set(g.v + (((horizontal ? e.clientX : -e.clientY) - g.at) / size()) * (max - min) * (e.shiftKey ? 0.2 : 1)); }}
      onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }}
      onDoubleClick={() => onChange(zero)}
      onKeyDown={(e) => {
        const big = (max - min) / 10;
        const to = { ArrowUp: value + step, ArrowRight: value + step, ArrowDown: value - step, ArrowLeft: value - step, PageUp: value + big, PageDown: value - big, Home: min, End: max }[e.key];
        if (to !== undefined) { e.preventDefault(); set(to); }
      }}>
      <span className="fader-zero" style={{ ['--p' as string]: pct(zero) / 100 }} />
      <span className="fader-cap" style={{ ['--p' as string]: pct(value) / 100 }} />
    </div>
  );
}

function Meter({ get, label }: { get: () => number; label: string }) {
  const ref = useRef<HTMLSpanElement>(null), v = useRef(0);
  useFrame(() => {
    const p = get(), d = p > 1e-4 ? clamp(1 + Math.log10(p) / 2.2, 0, 1) : 0;
    v.current = Math.max(d, v.current - 0.025);
    if (ref.current) { ref.current.style.clipPath = `inset(${(1 - v.current) * 100}% 0 0 0)`; }
  });
  return <span className="dj-meter" role="img" aria-label={label}><span ref={ref} /></span>;
}

// ------------------------------------------------------------------ ondas
const beatsText = (n: number) => { const f: Record<string, string> = { 0.5: '½', 0.25: '¼', 0.125: '⅛', 0.0625: '1/16' }; return `${f[n.toFixed(4).replace(/0+$/, '')] || num(n, n % 1 > 0.01 && n % 1 < 0.99 ? 1 : 0)} ${n > 1.01 ? 'batidas' : 'batida'}`; };
function WaveRow({ d, setInfo, onGrid }: { d: DeckId; setInfo: Info; onGrid: () => void }) {
  useDj();
  const k = dj.decks[d], cv = useRef<HTMLCanvasElement>(null), clock = useRef<HTMLSpanElement>(null), beats = useRef<HTMLSpanElement>(null);
  const drag = useRef<number | null>(null);
  useFrame(() => {
    if (cv.current) drawWave(cv.current, d);
    if (clock.current) clock.current.textContent = k.id ? `${fmtClock(dj.pos(d))} / ${fmtClock(k.duration)}` : '';
    if (beats.current) {
      const n = k.track.bpm ? Math.floor(((dj.pos(d) - k.track.off) * k.track.bpm) / 60 + 1e-3) : -1;
      const on = n >= 0 ? String(n % 4) : '';
      if (beats.current.dataset.on !== on) beats.current.dataset.on = on;
    }
  });
  const loopBeats = k.loop && k.track.bpm ? ((k.loop.b - k.loop.a) * k.track.bpm) / 60 : 0;
  const now = k.loading ? 'Lendo…' : !k.id ? 'Vazio' : k.preview ? 'Ouvindo o cue' : !k.playing ? 'Parado'
    : k.loop ? `Loop${loopBeats ? `: ${beatsText(loopBeats)}` : ''}` : k.from !== null ? `Hot cue ${HOT[k.from]}` : 'Tocando';
  const status = k.id && !dj.audible(d) ? `${now}, sem volume` : now;
  const move = (e: React.PointerEvent) => {
    if (drag.current === null) return;
    dj.hand(d, (-(e.clientX - drag.current) / 120) * (1 + k.tempo / 100));
    drag.current = e.clientX;
  };
  const drop = () => { if (drag.current !== null) { drag.current = null; dj.release(d); } };
  return (
    <div className="dj-wave" data-deck={d + 1} style={{ ['--deck' as string]: `var(${DECK_COLOR[d]})` }}>
      <div className="dj-wave-head">
        <span className="dj-num">{d + 1}</span>
        <button type="button" className="icon-btn sm dj-mini-play" disabled={!k.id || !!k.loading} aria-label={`${k.playing ? 'Pausar' : 'Tocar'} (deck ${d + 1})`} onClick={() => void dj.play(d).catch(fail)}><Icon name={k.playing ? 'pause' : 'play'} size={16} /></button>
        <strong className="dj-name">{k.loading || k.name || 'Nenhuma música'}</strong>
        {k.id && !k.loading && <button type="button" className="link-btn dj-fix" onClick={onGrid} {...tip(setInfo, 'Se os números das batidas não caem junto com o som, acerte aqui.')}>Ajustar batida</button>}
        {stemText(d) && <span className="dj-status dj-stem-now" role="status">{stemText(d)}</span>}
        <span className={cx('dj-status', k.playing && 'on')}>{status}</span>
        <span className="dj-beats" ref={beats} aria-hidden="true"><i /><i /><i /><i /></span>
        <span className="mono dj-clock" ref={clock} />
        <button type="button" className="mono dj-bpm" disabled={!k.id || !!k.loading} aria-label={`BPM do deck ${d + 1}: ajustar`} onClick={onGrid} {...tip(setInfo, 'BPM: a velocidade em batidas por minuto. Clique para ajustar se as batidas não caem junto com o som.')}>{k.track.bpm ? <><b>{num(dj.bpm(d), 1)}</b> BPM</> : '– BPM'}</button>
      </div>
      <canvas ref={cv} aria-label={`Onda do deck ${d + 1}`} role="img"
        {...tip(setInfo, 'A linha vermelha é o que está tocando agora. Os números são as batidas: o número cheio marca o começo de cada compasso (4 batidas). Arraste a onda para andar na música, como quem mexe no disco.')}
        onPointerDown={(e) => { if (e.button !== 0 || !k.id) return; e.currentTarget.setPointerCapture?.(e.pointerId); drag.current = e.clientX; void dj.grab(d).catch(fail); }}
        onPointerMove={move} onPointerUp={drop} onPointerCancel={drop} />
    </div>
  );
}

function Overview({ d, setInfo }: { d: DeckId; setInfo: Info }) {
  const cv = useRef<HTMLCanvasElement>(null), n = useRef(0);
  useFrame(() => { if (cv.current && n.current++ % 4 === 0) drawOverview(cv.current, d); });
  return (
    <canvas ref={cv} className="dj-over" role="img" aria-label={`Música inteira do deck ${d + 1}. Clique para ir a um ponto.`}
      {...tip(setInfo, 'A música inteira. Clique em um ponto para pular para ele.')}
      onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); dj.seek(d, ((e.clientX - r.left) / r.width) * dj.decks[d].duration); }} />
  );
}

// ------------------------------------------------------------------ disco
function Jog({ d, setInfo }: { d: DeckId; setInfo: Info }) {
  const mark = useRef<HTMLDivElement>(null), last = useRef<number | null>(null), moves = useRef<{ t: number; by: number }[]>([]), k = dj.decks[d];
  const bpm = useRef<number | null>(null), turn = useRef(0);   // na função BPM: valor enquanto a mão está no disco, e o quanto ela já girou
  useEffect(() => { turn.current = 0; }, [k.jogBpm, k.id]);
  useFrame(() => { if (mark.current) mark.current.style.transform = `rotate(${dj.decks[d].id ? jogAngle(d) + turn.current : 0}deg)`; });
  const ang = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2); };
  /** Velocidade da mão ao largar: o quanto girou nos últimos 0,12 s. Mão parada antes de soltar = 0. */
  const flick = (now: number) => {
    // em computador lento os avisos do mouse chegam espaçados: usa pelo menos os 3 últimos
    const all = moves.current, m = all.filter((x, i) => now - x.t < 120 || i >= all.length - 3), sum = m.slice(1).reduce((s, x) => s + x.by, 0);
    if (m.length < 2) return 0;
    const gap = (m[m.length - 1].t - m[0].t) / (m.length - 1);
    if (now - m[m.length - 1].t > Math.max(70, Math.min(200, 1.6 * gap)) || Math.abs(sum) < 0.1) return 0;
    return ((sum / (2 * Math.PI)) * SPIN) / Math.max(0.02, (m[m.length - 1].t - m[0].t) / 1000);
  };
  const drop = (v = 0) => { if (last.current === null) return; last.current = null; if (bpm.current !== null) bpm.current = null; else dj.release(d, v); };
  return (
    <div className={cx('jog', k.playing && 'on', k.jogBpm && 'bpm')} role="img" aria-label={`Disco do deck ${d + 1}`}
      {...tip(setInfo, k.jogBpm ? 'Disco na função BPM: gire para a direita (como o relógio) para acelerar e para a esquerda para desacelerar. Uma volta inteira muda 10 BPM. A música não para.' : 'Disco: segure e gire para mexer a música com a mão (o "scratch"). Solte no meio do giro e ele continua no embalo. Jogado para trás, a música toca ao contrário até o disco parar, e volta na hora. Encoste para parar.')}
      onPointerDown={(e) => { if (e.button !== 0 || !k.id) return; e.currentTarget.setPointerCapture?.(e.pointerId); last.current = ang(e); moves.current = []; if (k.jogBpm) { bpm.current = k.track.bpm ? dj.bpm(d) : k.tempo; return; } void dj.grab(d).catch(fail); }}
      onPointerMove={(e) => {
        if (last.current === null) return;
        const a = ang(e);
        let by = a - last.current;
        if (by > Math.PI) by -= 2 * Math.PI; else if (by < -Math.PI) by += 2 * Math.PI;
        last.current = a;
        if (bpm.current !== null) { turn.current += (by * 180) / Math.PI; bpm.current = dj.jogTempo(d, bpm.current + (by / (2 * Math.PI)) * 10); return; }
        moves.current.push({ t: e.timeStamp, by });
        if (moves.current.length > 60) moves.current.shift();
        dj.hand(d, (by / (2 * Math.PI)) * SPIN);
      }} onPointerUp={(e) => drop(flick(e.timeStamp))} onPointerCancel={() => drop()}>
      <div className="jog-disc" ref={mark}><span /></div>
      <div className="jog-hub">{k.jogBpm ? <><small>BPM</small><span>{k.track.bpm ? num(dj.bpm(d), 1) : `${sign(k.tempo, 0)}%`}</span></> : <><small>Deck</small>{d + 1}</>}</div>
    </div>
  );
}

// ------------------------------------------------------------------ pads
const MODES: { value: PadMode; label: string; help: string }[] = [
  { value: 'hot', label: 'Hot cue', help: 'Hot cue: aperte um pad vazio para marcar o ponto onde a música está. Aperte de novo para voltar a ele na hora. O × apaga a marca. As marcas ficam guardadas com a música.' },
  { value: 'fx', label: 'Efeitos', help: 'Efeitos: valem enquanto você segura o pad. Ao soltar, a música volta para onde estaria, sem sair do ritmo. O Freio é diferente: a música para e, ao soltar, continua de onde parou.' },
  { value: 'jump', label: 'Pular', help: 'Pular: anda para trás ou para a frente um número certo de batidas, sem sair do ritmo.' },
  { value: 'sampler', label: 'Sons', help: 'Sons: tocam por cima da música. Os 4 da última fileira são seus: clique em um vazio para colocar um arquivo (MP3, WAV…). O lápis troca qualquer som por um seu. Os de mais de 2 segundos param se você apertar de novo.' },
];
function Pads({ d, setInfo, onSlot }: { d: DeckId; setInfo: Info; onSlot: (i: number) => void }) {
  const k = dj.decks[d], sounds = k.pads === 'sampler', keys = d === 0 ? '1234ZXCV' : '7890NM,.';
  const face = (i: number): { main: ReactNode; sub: string; on: boolean; label: string } => {
    if (k.pads === 'hot') {
      const t = k.track.hot[i];
      return { main: HOT[i], sub: t === null ? 'marcar' : fmtClock(t), on: t !== null, label: t === null ? `Marcar hot cue ${HOT[i]}` : `Ir para o hot cue ${HOT[i]}` };
    }
    if (k.pads === 'jump') { const b = PAD_JUMPS[i]; return { main: (b > 0 ? '+' : '−') + Math.abs(b), sub: Math.abs(b) === 1 ? 'batida' : 'batidas', on: false, label: `Pular ${b} batidas` }; }
    if (k.pads === 'sampler') {
      const name = dj.slot(i)?.name ?? SAMPLES[i]?.name;
      return name ? { main: name, sub: '', on: dj.soundOn(i), label: `Tocar ${name}` } : { main: <Icon name="plus" size={15} />, sub: 'som', on: false, label: `Colocar um som no pad ${i + 1}` };
    }
    const f = PAD_FX[i];
    return { main: f.name, sub: 'segure', on: dj.held[d].has(f.kind + (f.kind === 'roll' ? f.beats : '')), label: f.name };
  };
  const off = k.pads === 'sampler' ? false : !k.id || (k.pads === 'jump' && !k.track.bpm);
  return (
    <div className="dj-pads-box" {...tip(setInfo, MODES.find((m) => m.value === k.pads)!.help)}>
      <Seg<PadMode> label={`Função dos pads do deck ${d + 1}`} value={k.pads} onChange={(v) => { dj.setPads(d, v); setInfo(MODES.find((m) => m.value === v)!.help); }} options={MODES} />
      <div className={cx('dj-pads', sounds && 'sounds')} role="group" aria-label={`Pads do deck ${d + 1}`}>
        {Array.from({ length: sounds ? SOUNDS : PADS }, (_, i) => {
          const f = face(i), mine = sounds, own = mine && !!dj.slot(i), empty = mine && !own && i >= SAMPLES.length;
          return (
            <div key={i} className="pad-wrap" onDrop={mine ? (e) => { const x = e.dataTransfer.files[0]; if (x) { e.preventDefault(); e.stopPropagation(); void loadSound(i, x); } } : undefined}>
              <button type="button" className={cx('pad', f.on && 'on', k.pads === 'hot' && 'hot', (k.pads === 'fx' || k.pads === 'sampler') && 'word', empty && 'empty')} title={own ? dj.slot(i)!.name : undefined} disabled={off} aria-label={f.label}
                style={k.pads === 'hot' ? { ['--pad' as string]: `var(${HOT_VARS[i]})` } : undefined} {...(empty ? { onClick: () => onSlot(i) } : hold(() => dj.padDown(d, i), () => dj.padUp(d, i)))}>
                <b>{f.main}</b>{f.sub && <span>{f.sub}</span>}
                <Key k={i < (sounds ? 8 : 4) ? keys[i] : '⇧' + keys[i % 4]} />
              </button>
              {k.pads === 'hot' && f.on && <button type="button" className="pad-x" aria-label={`Apagar hot cue ${HOT[i]}`} title="Apagar" onClick={() => dj.clearHot(d, i)}><Icon name="close" size={11} stroke={2.2} /></button>}
              {mine && !empty && <button type="button" className="pad-x swap" aria-label={`Trocar o som do pad ${i + 1}`} title="Trocar este som" onClick={() => onSlot(i)}><Icon name="edit" size={11} stroke={1.8} /></button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ deck
const leftText = (s: number | null) => (s === null ? '' : s < 50 ? ', menos de 1 min' : `, uns ${Math.round(s / 60) || 1} min`);

/** Em que pé está a separação desta música, em palavras ('' se não há nada acontecendo). */
function stemText(d: DeckId): string {
  const k = dj.decks[d], s = k.loading || k.stem ? null : stems.status(k.id);
  return !s ? '' : s.kind === 'queue' ? 'Na fila para separar a voz' : s.kind === 'error' ? 'A separação não deu certo'
    : `${s.kind === 'down' ? 'Baixando a IA' : 'Separando a voz'}: ${Math.floor(s.pct)}%${leftText(s.left)}`;
}

/** Sync, Acapella e Instrumental. Os dois últimos só funcionam depois que a IA separou a música. */
function Stems({ d, setInfo, onAsk }: { d: DeckId; setInfo: Info; onAsk: () => void }) {
  const k = dj.decks[d], s = stems.status(k.id);
  const text = stemText(d), pct = s?.kind === 'work' || s?.kind === 'down' ? s.pct : 0, block = dj.syncBlock(d);
  const why = k.stem ? null : text ? `${text}. Os botões acendem quando terminar; a música inteira já pode tocar.` : dj.stemBlock(d) || 'Clique para separar a voz do instrumental desta música.';
  return (
    <div className="dj-stems" style={{ ['--pct' as string]: `${pct}%` }}>
        <button type="button" className={cx('btn btn-sm dj-sync', k.sync && 'btn-on')} disabled={!!block && !k.sync} aria-pressed={k.sync} title={block || undefined} onClick={() => dj.toggleSync(d)}
          {...tip(setInfo, block || `Sync: deixa esta música na mesma velocidade da do deck ${2 - d} e encaixa as batidas das duas.`)}>Sync<Key k={d ? 'H' : 'F'} /></button>
      {(['voice', 'inst'] as const).map((p) => {
        const name = p === 'voice' ? 'Acapella' : 'Instrumental';
        return (
          <button key={p} type="button" className={cx('btn btn-sm', k.part === p && 'btn-on', !k.stem && 'wait')} disabled={!k.id || !!k.loading} aria-pressed={k.part === p}
            onClick={() => pressStem(d, p, onAsk)}
            {...tip(setInfo, why || (p === 'voice' ? 'Acapella: toca só a voz da música. Clique de novo para voltar à música inteira.' : 'Instrumental: toca a música sem a voz. Clique de novo para voltar à música inteira.'))}>
            {name}<Key k={p === 'voice' ? (d ? '⇧Y' : '⇧R') : (d ? '⇧U' : '⇧T')} /></button>
        );
      })}
      {pct > 0 && <span className="mono dj-stems-st" aria-hidden="true">{Math.floor(pct)}%</span>}
    </div>
  );
}
function pressStem(d: DeckId, p: 'voice' | 'inst', onAsk: () => void) {
  const k = dj.decks[d], s = stems.status(k.id), mode = getState().prefs.stems;
  if (!k.id || k.loading) return;
  if (k.stem) dj.setPart(d, p);
  else if (dj.stemBlock(d)) toast(dj.stemBlock(d)!);
  else if (s && s.kind !== 'error') toast(`${stemText(d)}. Os botões acendem quando terminar.`);
  else if (!mode || mode === 'no') onAsk();
  else dj.separateDecks(d);
}

/** Pergunta antes de baixar a IA; depois vira a janela de opções. */
function StemsModal({ onClose }: { onClose: () => void }) {
  const mode = useStore((x) => x.prefs.stems), on = mode === 'auto' || mode === 'manual', [use, setUse] = useState<{ songs: number; mb: number } | null>(null);
  useEffect(() => { void stems.usage().then(setUse, () => {}); }, []);
  const no = () => { if (!mode) actions.setPrefs({ stems: 'no' }); onClose(); };
  if (!on) return (
    <Modal title="Separar voz e instrumental" onClose={no} footer={<>
      <button type="button" className="btn" onClick={no}>Agora não</button>
      <button type="button" className="btn btn-primary" data-autofocus onClick={() => { actions.setPrefs({ stems: 'auto' }); onClose(); void dj.startStems().catch(fail); }}><Icon name="download" size={15} /> Baixar a IA e ligar</button></>}>
      <p>Uma IA separa a voz do resto da música. Cada deck ganha dois botões: <strong>Acapella</strong>, só a voz, e <strong>Instrumental</strong>, a música sem a voz.</p>
      <ul className="dj-steps">
        <li>Na primeira vez, o navegador baixa a IA ({MODEL_MB} MB) do site Hugging Face. A página pode recarregar sozinha uma vez.</li>
        <li>A separação começa quando você põe uma música no deck e leva alguns minutos, conforme o computador. Cada música é separada uma vez só.</li>
        <li>Sua música não sai do computador.</li>
      </ul>
      <p className="muted">{weakDevice() ? 'Em celular e tablet provavelmente não funciona: a IA precisa de até 5 GB de memória livre.' : 'Precisa de 3 a 5 GB de memória livre enquanto separa. Num computador fraco, separe as músicas antes de começar a mixar.'}</p>
    </Modal>
  );
  return (
    <Modal title="Separação de voz" onClose={onClose}>
      <Switch checked={mode === 'auto'} onChange={(v) => { actions.setPrefs({ stems: v ? 'auto' : 'manual' }); if (v) dj.separateDecks(); else stems.cancelAll(); }} label="Separar sozinha quando a música entra no deck" />
      <p className="muted">Desligado, a separação só começa quando você clica em Acapella ou Instrumental. Ela usa bastante o computador: se o som falhar enquanto separa, desligue aqui.</p>
      {use && <p>{use.songs === 1 ? '1 música separada guardada' : `${use.songs} músicas separadas guardadas`}. Com a IA, ocupam {use.mb} MB neste navegador.</p>}
      <button type="button" className="btn" onClick={() => { onClose(); void stems.wipe().then(() => toast('IA e separações apagadas. Suas músicas continuam na Biblioteca.'), fail); }}><Icon name="trash" size={14} /> Apagar a IA e as separações</button>
    </Modal>
  );
}

function DeckPanel({ d, setInfo, onLoad, onSlot, onAsk }: { d: DeckId; setInfo: Info; onLoad: () => void; onAsk: () => void; onSlot: (i: number) => void }) {
  const k = dj.decks[d], has = !!k.id && !k.loading;
  const [over, setOver] = useState(false);
  const bend = (v: number) => hold(() => dj.bend(d, v), () => dj.bend(d, 0));
  return (
    <section className={cx('dj-deck', over && 'over')} data-deck={d + 1} aria-label={`Deck ${d + 1}`} style={{ ['--deck' as string]: `var(${DECK_COLOR[d]})` }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void loadFile(d, f); }}>
      <div className="dj-deck-head">
        <span className="dj-num">{d + 1}</span>
        {k.loading ? <><span className="spinner" /><span className="dj-name">Lendo {k.loading}…</span></>
          : has ? <><Overview d={d} setInfo={setInfo} /><button type="button" className="btn btn-sm" onClick={onLoad} {...tip(setInfo, 'Troca a música deste deck. Também dá para arrastar um arquivo para cá.')}><Icon name="music" size={14} /> Trocar</button></>
            : <button type="button" className="btn btn-sm btn-primary dj-pick" onClick={onLoad}><Icon name="music" size={14} /> Escolher música</button>}
      </div>

      <div className="dj-loops" role="group" aria-label={`Loop do deck ${d + 1}`} {...tip(setInfo, 'Loop: repete um trecho sem parar. "4 batidas" começa na batida mais próxima; ½ e 2× mudam o tamanho; "Sair" segue a música. Entrada e Saída marcam o trecho à mão.')}>
        <button type="button" className={cx('btn btn-sm', (k.loop || k.loopIn !== null) && 'btn-on')} disabled={!has} onClick={() => dj.loopInAt(d)}>Entrada<Key k={d ? 'J' : 'A'} /></button>
        <button type="button" className={cx('btn btn-sm', k.loop && 'btn-on')} disabled={!has || k.loopIn === null || !!k.loop} onClick={() => dj.loopOutAt(d)}>Saída<Key k={d ? 'K' : 'D'} /></button>
        <button type="button" className={cx('btn btn-sm dj-loop4', k.loop && 'btn-on')} disabled={!has} onClick={() => dj.autoLoop(d, 4)}><Icon name="loop" size={14} /> {k.loop ? 'Sair' : '4 batidas'}<Key k={d ? 'I' : 'E'} /></button>
        <button type="button" className="btn btn-sm" disabled={!k.loop} aria-label="Loop pela metade" onClick={() => dj.resizeLoop(d, 0.5)}>½<Key k={d ? 'U' : 'R'} /></button>
        <button type="button" className="btn btn-sm" disabled={!k.loop} aria-label="Loop em dobro" onClick={() => dj.resizeLoop(d, 2)}>2×<Key k={d ? 'Y' : 'T'} /></button>
      </div>

      <Stems d={d} setInfo={setInfo} onAsk={onAsk} />

      <div className="dj-main">
        <div className="dj-side">
          <div className="dj-push" {...tip(setInfo, 'Empurrar: segure para adiantar ou atrasar a música um pouquinho e encaixar a batida de ouvido.')}>
            <span>Empurrar</span>
            <span className="dj-duo">
              <button type="button" className="btn btn-sm" disabled={!has} aria-label="Atrasar um pouco (segure)" {...bend(-0.04)}><Icon name="chevronLeft" size={14} /></button>
              <button type="button" className="btn btn-sm" disabled={!has} aria-label="Adiantar um pouco (segure)" {...bend(0.04)}><Icon name="chevronRight" size={14} /></button>
            </span>
          </div>
          <div {...tip(setInfo, 'Manter o tom: a velocidade muda sem deixar a voz fina ou grossa. Desligado, soa como disco de vinil acelerado.')}>
            <Switch checked={k.keylock} onChange={(v) => dj.setKeylock(d, v)} label="Manter o tom" />
          </div>
          <button type="button" className={cx('btn btn-sm dj-jogbpm', k.jogBpm && 'btn-on')} aria-pressed={k.jogBpm} onClick={() => dj.setJogBpm(d, !k.jogBpm)}
            {...tip(setInfo, 'Disco BPM: ligado, girar o disco muda a velocidade da música em vez de mexer nela com a mão. Clique de novo para o disco voltar ao normal.')}>Disco BPM<Key k={d ? '⇧K' : '⇧D'} /></button>
        </div>
        <Jog d={d} setInfo={setInfo} />
        <div className="dj-tempo">
          <span className="mono dj-tempo-v">{sign(k.tempo, 1)}%</span>
          <div {...tip(setInfo, 'Velocidade: para cima a música acelera, para baixo fica mais lenta. Duplo clique volta ao normal.')}>
            <Fader label={`Velocidade do deck ${d + 1}`} value={k.tempo} min={-k.range} max={k.range} step={0.05} zero={0} text={sign(k.tempo, 1) + '%'} onChange={(v) => dj.setTempo(d, v)} />
          </div>
          <button type="button" className="link-btn mono" aria-label={`Alcance da velocidade: ${k.range}%`} onClick={() => dj.setRange(d, TEMPO_RANGES[(TEMPO_RANGES.indexOf(k.range) + 1) % TEMPO_RANGES.length])}
            {...tip(setInfo, 'Alcance: até quanto o controle de velocidade vai. Clique para trocar entre 6, 10, 16 e 50%.')}>±{k.range}%</button>
        </div>
      </div>

      <div className="dj-hands">
        <div className="dj-transport">
          <button type="button" className="dj-cue" disabled={!has} aria-label={`Cue do deck ${d + 1}`} {...hold(() => void dj.cueDown(d).catch(fail), () => dj.cueUp(d))}
            onMouseEnter={() => setInfo('Cue: o ponto de partida. Com a música parada, marca o ponto onde ela está. Tocando, volta para ele e para. Parado nele, toca enquanto você segura.')} onMouseLeave={() => setInfo(null)}>Cue<Key k={d ? 'O' : 'Q'} /></button>
          <button type="button" className={cx('dj-play', k.playing && !k.preview && 'on')} disabled={!has} aria-label={k.playing && !k.preview ? `Pausar deck ${d + 1}` : `Tocar deck ${d + 1}`} onClick={() => void dj.play(d).catch(fail)}
            {...tip(setInfo, 'Tocar ou pausar.')}><Icon name={k.playing && !k.preview ? 'pause' : 'play'} size={22} /><Key k={d ? 'P' : 'W'} /></button>
        </div>
        <Pads d={d} setInfo={setInfo} onSlot={onSlot} />
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ mixer
const dbFmt = (v: number) => sign(v, 0) + ' dB';
const eq = (label: string, short: string, help: string): ControlDef => ({ label, short, min: EQ_MIN, max: 6, step: 1, bipolar: true, fmt: (v) => (v <= EQ_MIN ? 'cortado' : dbFmt(v)), help });
const DEFS = {
  trim: { label: 'Ganho de entrada', short: 'Ganho', min: -12, max: 12, step: 1, bipolar: true, fmt: dbFmt, help: 'iguala o volume das duas músicas antes de misturar. Use se uma for bem mais baixa que a outra.' },
  hi: eq('Agudo', 'Agudo', 'pratos, brilho da voz. Todo para a esquerda, some.'),
  mid: eq('Médio', 'Médio', 'voz, guitarra, teclado. Todo para a esquerda, some.'),
  low: eq('Grave', 'Grave', 'bumbo e baixo. Truque de DJ: deixe só uma das músicas com grave por vez.'),
  cfx: { label: 'Filtro', short: 'Filtro', min: -100, max: 100, step: 1, bipolar: true, fmt: (v) => (v === 0 ? 'normal' : v < 0 ? 'abaf. ' + -v : 'fino ' + v), help: 'para a esquerda o som fica abafado, como atrás da porta; para a direita sobra só o fininho. No meio, não faz nada.' },
  master: { label: 'Volume geral', short: 'Geral', min: -40, max: 6, step: 1, fmt: (v) => (v <= -40 ? 'mudo' : dbFmt(v)), help: 'o volume de tudo que sai da mesa, inclusive na gravação.' },
  mic: { label: 'Volume do microfone', short: 'Volume', min: -20, max: 20, step: 1, bipolar: true, fmt: dbFmt, help: 'quanto da sua voz entra na mixagem.' },
  depth: { label: 'Força do efeito', short: 'Força', min: 0, max: 100, step: 1, fmt: (v) => v + '%', help: 'quanto do efeito aparece.' },
} satisfies Record<string, ControlDef>;

function Channel({ d, setInfo }: { d: DeckId; setInfo: Info }) {
  const k = dj.decks[d];
  const kn = (p: 'trim' | 'hi' | 'mid' | 'low' | 'cfx') => <Knob key={p} id={`dj-${p}-${d}`} def={{ ...DEFS[p], label: `${DEFS[p].label} do deck ${d + 1}` }} size={38} value={k[p]} defaultValue={0} onChange={(v) => dj.setCh(d, { [p]: v })} onInfo={setInfo} />;
  return (
    <div className="dj-ch" data-deck={d + 1} style={{ ['--deck' as string]: `var(${DECK_COLOR[d]})` }} role="group" aria-label={`Canal ${d + 1}`}>
      <div className="dj-ch-knobs">{(['trim', 'hi', 'mid', 'low', 'cfx'] as const).map(kn)}</div>
      <div className="dj-ch-fader">
        <div {...tip(setInfo, `Volume do deck ${d + 1}.`)}>
          <Meter get={() => dj.deckLevel(d)} label={`Nível do deck ${d + 1}`} />
          <Fader label={`Volume do deck ${d + 1}`} value={k.cut ? 0 : k.fader} min={0} max={100} step={1} zero={100} text={(k.cut ? 0 : k.fader) + '%'} onChange={(v) => dj.setCh(d, { fader: v })} />
        </div>
        <button type="button" className={cx('btn btn-sm dj-cut', k.cut && 'on')} aria-pressed={k.cut} aria-label={`${k.cut ? 'Voltar' : 'Cortar'} o volume do deck ${d + 1}`} onClick={() => dj.toggleCut(d)}
          {...tip(setInfo, 'Cortar: tira o volume deste deck na hora, e devolve no próximo clique. A música continua correndo por baixo. É o jeito rápido de baixar o volume na troca.')}>{k.cut ? 'Voltar' : 'Cortar'}<Key k={d ? 'L' : 'S'} /></button>
      </div>
    </div>
  );
}

/** Liga ou desliga o BeatSync e conta o resultado. */
function beatSync() {
  const r = dj.beatSync();
  if (r.why) { toast(r.why); return; }
  if (!r.on || r.d === undefined) { toast('BeatSync desligado. As velocidades ficam como estão.'); return; }
  const o = (1 - r.d) as DeckId, a = dj.bpm(r.d), b = dj.bpm(o), f = (v: number) => v.toFixed(1).replace('.', ',');
  toast(Math.abs(a - b) < 0.05 ? `As duas músicas estão em ${f(b)} BPM. Quem mudou foi o deck ${r.d + 1}.`
    : `O deck ${r.d + 1} foi para ${f(a)} BPM, ${a < b ? 'a metade' : 'o dobro'} do deck ${o + 1}: as batidas caem juntas sem deformar a música.`);
}

function Mixer({ setInfo }: { setInfo: Info }) {
  const synced = dj.decks.some((k) => k.sync);
  return (
    <section className="dj-mixer" aria-label="Mixer">
      <div className="dj-chs">
        <Channel d={0} setInfo={setInfo} />
        <div className="dj-mid">
          <Knob id="dj-master" def={DEFS.master} size={46} value={dj.masterVol} defaultValue={0} onChange={(v) => dj.setMaster(v)} onInfo={setInfo} />
          <Meter get={() => dj.masterLevel()} label="Nível geral" />
          <button type="button" className={cx('btn btn-sm dj-beatsync', synced && 'btn-on')} aria-pressed={synced} onClick={beatSync}
            {...tip(setInfo, 'BeatSync: põe as duas músicas no mesmo BPM, com as batidas juntas. Quem muda de velocidade é a que está parada ou mais baixa. Clique de novo para soltar.')}>BeatSync<Key k="5" /></button>
          <button type="button" className={cx('btn btn-sm', dj.mic.on && 'btn-on')} aria-pressed={dj.mic.on} onClick={() => (dj.mic.on ? dj.micOff() : void dj.micOn().catch(fail))}
            {...tip(setInfo, 'Microfone: sua voz entra na mixagem. Use fone de ouvido, senão o microfone pega a caixa de som e apita.')}><Icon name="mic" size={14} /> Mic</button>
          {dj.mic.on && <Knob id="dj-mic" def={DEFS.mic} size={38} value={dj.mic.vol} defaultValue={0} onChange={(v) => dj.setMicVol(v)} onInfo={setInfo} />}
        </div>
        <Channel d={1} setInfo={setInfo} />
      </div>
      <div className="dj-x" {...tip(setInfo, 'Crossfader: todo para a esquerda só se ouve o deck 1, para a direita só o deck 2, no meio os dois. É com ele que se passa de uma música para a outra.')}>
        <span className="dj-num" style={{ ['--deck' as string]: 'var(--accent)' }}>1</span>
        <Fader horizontal label="Crossfader" value={dj.x} min={-100} max={100} step={1} zero={0} text={dj.x === 0 ? 'no meio' : `${Math.abs(dj.x)}% para o deck ${dj.x < 0 ? 1 : 2}`} onChange={(v) => dj.setX(v)} />
        <span className="dj-num" style={{ ['--deck' as string]: 'var(--warn)' }}>2</span>
      </div>
      <div className="dj-smart">
        <div {...tip(setInfo, 'Passagem automática do grave: quando você move o crossfader, o grave troca de uma música para a outra no meio do caminho. Dois graves juntos embolam o som.')}><Switch checked={dj.smart} onChange={(v) => dj.setSmart(v)} label="Troca o grave sozinho" /></div>
        <div {...tip(setInfo, 'Filtro com eco: girar o filtro traz também um eco.')}><Switch checked={dj.smartCfx} onChange={(v) => dj.setSmartCfx(v)} label="Filtro com eco" /></div>
      </div>
    </section>
  );
}

const FX: { value: FxType; label: string; help: string }[] = [
  { value: 'echo', label: 'Eco', help: 'Eco: a música se repete várias vezes, sumindo aos poucos, no ritmo.' },
  { value: 'delay', label: 'Delay', help: 'Delay: uma repetição só, no ritmo.' },
  { value: 'reverb', label: 'Reverb', help: 'Reverb: som de lugar enorme, como um ginásio.' },
  { value: 'flanger', label: 'Flanger', help: 'Flanger: um "avião passando" por dentro da música.' },
];
const FX_LABEL: Record<number, string> = { 0.25: '¼', 0.5: '½', 0.75: '¾', 1: '1', 2: '2', 4: '4' };
/** Só dá para sair com eco se o deck do efeito estiver tocando. */
const canEcho = () => dj.decks.some((k, d) => k.playing && (dj.fx.target === 'both' || dj.fx.target === String(d)));

function BeatFx({ setInfo }: { setInfo: Info }) {
  const f = dj.fx, i = FX_BEATS.indexOf(f.beats), help = FX.find((x) => x.value === f.type)!.help;
  return (
    <section className="dj-fx" aria-label="Efeitos no ritmo">
      <h2>Efeitos no ritmo</h2>
      <div {...tip(setInfo, help)}><Seg<FxType> label="Efeito" value={f.type} onChange={(v) => { dj.setFx({ type: v }); setInfo(FX.find((x) => x.value === v)!.help); }} options={FX} /></div>
      <span className="dj-duo" {...tip(setInfo, 'De quantas em quantas batidas o efeito se repete. O Reverb não usa.')}>
        <button type="button" className="btn btn-sm" aria-label="Efeito mais curto" disabled={i <= 0 || f.type === 'reverb'} onClick={() => dj.setFx({ beats: FX_BEATS[i - 1] })}><Icon name="chevronLeft" size={14} /></button>
        <span className="dj-duo-label">{FX_LABEL[f.beats]} {f.beats > 1 ? 'batidas' : 'batida'}</span>
        <button type="button" className="btn btn-sm" aria-label="Efeito mais longo" disabled={i >= FX_BEATS.length - 1 || f.type === 'reverb'} onClick={() => dj.setFx({ beats: FX_BEATS[i + 1] })}><Icon name="chevronRight" size={14} /></button>
      </span>
      <div {...tip(setInfo, 'Em qual deck o efeito entra.')}><Seg label="Deck do efeito" value={f.target} onChange={(v) => dj.setFx({ target: v })} options={[{ value: '0', label: 'Deck 1' }, { value: '1', label: 'Deck 2' }, { value: 'both', label: 'Os dois' }]} /></div>
      <Knob id="dj-depth" def={DEFS.depth} size={34} value={f.depth} defaultValue={50} onChange={(v) => dj.setFx({ depth: v })} onInfo={setInfo} />
      <button type="button" className={cx('btn dj-fx-on', f.on && 'btn-primary')} aria-pressed={f.on} onClick={() => dj.setFx({ on: !f.on })} {...tip(setInfo, 'Liga e desliga o efeito. Ao desligar, o que já estava ecoando termina sozinho.')}><Icon name="power" size={15} /> {f.on ? 'Ligado' : 'Ligar'}<Key k="B" /></button>
      <button type="button" className="btn" disabled={!canEcho()} onClick={() => dj.echoOut()}
        {...tip(setInfo, 'Sair com eco: a música do deck escolhido para, e só o eco dela fica no ar, sumindo. Bom para passar para a outra.')}>Sair com eco<Key k="G" /></button>
    </section>
  );
}

// ------------------------------------------------------------------ janelas
async function loadFile(d: DeckId, f: File) {
  try {
    if (dj.decks[d].playing) throw new Error(`Pause o deck ${d + 1} antes de trocar a música.`);
    toast(`Lendo "${f.name}"…`);
    const a = await importFile(f, 'music');
    await dj.load(d, a.id);
  } catch (e) { fail(e); }
}

function LoadModal({ d, onClose }: { d: DeckId; onClose: () => void }) {
  const audio = useStore((s) => s.data.audio), input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const list = audio.filter((a) => a.kind !== 'demo' && a.kind !== 'sound' && a.name.toLowerCase().includes(q.trim().toLowerCase()));
  const pick = (id: string) => { onClose(); void dj.load(d, id).catch(fail); };
  return (
    <Modal title={`Música do deck ${d + 1}`} onClose={onClose}>
      <button type="button" className="btn btn-primary btn-lg" data-autofocus onClick={() => input.current?.click()}><Icon name="upload" size={16} /> Escolher arquivo do computador</button>
      <input ref={input} type="file" accept={ACCEPT} hidden aria-label={`Arquivo do deck ${d + 1}`} onChange={(e) => { const f = e.target.files?.[0]; if (f) { onClose(); void loadFile(d, f); } }} />
      <div className="dj-list">
        <h3>Para experimentar</h3>
        {DEMOS.map((x) => <button key={x.id} type="button" className="beat-pick" onClick={() => pick(x.id)}><Icon name="disc" size={16} /><span className="beat-name">{x.name}</span><span className="mono dim">{x.bpm} BPM</span></button>)}
      </div>
      <div className="dj-list">
        <h3>Da sua Biblioteca</h3>
        {audio.length > 8 && <input className="input" placeholder="Procurar" aria-label="Procurar na Biblioteca" value={q} onChange={(e) => setQ(e.target.value)} />}
        <div className="dj-list-scroll">
          {list.map((a) => <button key={a.id} type="button" className="beat-pick" onClick={() => pick(a.id)}><Icon name="music" size={16} /><span className="beat-name">{a.name}</span><span className="mono dim">{a.dj?.bpm ? `${num(a.dj.bpm, a.dj.bpm % 1 ? 1 : 0)} BPM` : fmtClock(a.duration)}</span></button>)}
          {!list.length && <p className="muted">{q ? 'Nada com esse nome.' : 'Nenhum áudio ainda. As músicas que você abrir aqui ficam guardadas nela.'}</p>}
        </div>
      </div>
    </Modal>
  );
}

async function loadSound(i: number, f: File) {
  try { const a = await importFile(f, 'sound'); dj.setSlot(i, a.id); toast(`"${a.name}" está no pad ${i + 1}.`); } catch (e) { fail(e); }
}

/** Escolhe o som de um pad: um dos 4 da pessoa, ou um no lugar de um que já vem na mesa. */
function SoundModal({ i, onClose }: { i: number; onClose: () => void }) {
  const audio = useStore((s) => s.data.audio), input = useRef<HTMLInputElement>(null), now = dj.slot(i), stock = SAMPLES[i]?.name;
  const list = audio.filter((a) => a.kind !== 'demo' && a.duration <= MAX_SOUND && a.id !== now?.id);
  return (
    <Modal title={stock ? `Trocar "${stock}"` : `Som do pad ${i + 1}`} onClose={onClose}>
      <p className="muted">{now ? <>Agora: <strong>{now.name}</strong>. Escolha outro para trocar.</> : stock ? `Escolha um som seu para ficar no lugar deste, com até ${MAX_SOUND} segundos. Ele vale nos dois decks e fica guardado neste navegador. Dá para voltar ao original quando quiser.` : `Um som curto, de até ${MAX_SOUND} segundos, em MP3, WAV, M4A, OGG ou FLAC. Ele vale nos dois decks e fica guardado neste navegador.`}</p>
      <button type="button" className="btn btn-primary btn-lg" data-autofocus onClick={() => input.current?.click()}><Icon name="upload" size={16} /> Escolher arquivo do computador</button>
      <input ref={input} type="file" accept={ACCEPT} hidden aria-label={`Arquivo do pad ${i + 1}`} onChange={(e) => { const f = e.target.files?.[0]; if (f) { onClose(); void loadSound(i, f); } }} />
      {list.length > 0 && <div className="dj-list">
        <h3>Da sua Biblioteca</h3>
        <div className="dj-list-scroll">
          {list.map((a) => <button key={a.id} type="button" className="beat-pick" onClick={() => { dj.setSlot(i, a.id); onClose(); }}><Icon name="music" size={16} /><span className="beat-name">{a.name}</span><span className="mono dim">{fmtClock(a.duration)}</span></button>)}
        </div>
      </div>}
      {now && <button type="button" className="btn" onClick={() => { dj.setSlot(i, null); onClose(); }}><Icon name="close" size={14} /> {stock ? `Voltar para "${stock}"` : 'Tirar deste pad'}</button>}
      {now && <p className="muted">Tirar do pad não apaga o som: ele continua na Biblioteca.</p>}
    </Modal>
  );
}

/** Acerta as batidas à mão quando a detecção erra. */
function GridModal({ d, onClose }: { d: DeckId; onClose: () => void }) {
  useDj();
  const k = dj.decks[d], { bpm, off } = k.track, taps = useRef<number[]>([]);
  const [n, setN] = useState(0);
  const tap = () => {
    const t = dj.pos(d), l = taps.current;
    if (l.length && (t - l[l.length - 1] > 2.5 || t <= l[l.length - 1])) l.length = 0;
    l.push(t);
    setN(l.length);
    if (l.length < 8) return;
    // reta que melhor passa pelos toques: a inclinação é a duração da batida
    const m = l.length, mx = (m - 1) / 2, my = l.reduce((a, b) => a + b, 0) / m;
    const s = l.reduce((a, y, x) => a + (x - mx) * (y - my), 0) / l.reduce((a, _, x) => a + (x - mx) ** 2, 0);
    dj.setGrid(d, { bpm: 60 / s, off: my - mx * s });
  };
  return (
    <Modal title={`Batida do deck ${d + 1}`} onClose={onClose}>
      <p className="muted">{bpm ? 'O YouTune achou a batida sozinho. Se os números da onda não caem junto com o som, acerte aqui.' : 'Não achei a batida desta música. Digite o BPM ou bata junto com ela.'}</p>
      <div className="dj-grid-row">
        <label htmlFor="dj-bpm">BPM (batidas por minuto)</label>
        <input id="dj-bpm" key={bpm} className="input mono" type="number" step="0.01" min={30} max={300} defaultValue={bpm || ''} placeholder="?"
          onBlur={(e) => { const v = Number(e.target.value); if (v && v !== bpm) dj.setGrid(d, { bpm: v }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        <button type="button" className="btn" disabled={!bpm} title="Metade" onClick={() => dj.setGrid(d, { bpm: bpm / 2 })}>½</button>
        <button type="button" className="btn" disabled={!bpm} title="Dobro" onClick={() => dj.setGrid(d, { bpm: bpm * 2 })}>2×</button>
      </div>
      <div className="dj-grid-row">
        <span>Achar batendo junto</span>
        <button type="button" className="btn" onClick={() => void dj.play(d).catch(fail)}><Icon name={k.playing ? 'pause' : 'play'} size={14} /> {k.playing ? 'Pausar' : 'Tocar'}</button>
        <button type="button" className="btn btn-primary" disabled={!k.playing} onPointerDown={tap} onKeyDown={(e) => { if (e.key === ' ' && !e.repeat) { e.preventDefault(); tap(); } }}>Bater {n ? `(${n})` : ''}</button>
        <small className="dim">Toque a música e clique em cada batida, pelo menos 8 vezes.</small>
      </div>
      <div className="dj-grid-row">
        <span>Mover os números</span>
        <button type="button" className="btn" disabled={!bpm} aria-label="Mover batidas para trás" onClick={() => dj.setGrid(d, { off: off - 0.01 })}><Icon name="chevronLeft" size={14} /></button>
        <button type="button" className="btn" disabled={!bpm} aria-label="Mover batidas para a frente" onClick={() => dj.setGrid(d, { off: off + 0.01 })}><Icon name="chevronRight" size={14} /></button>
        <button type="button" className="btn" disabled={!bpm} onClick={() => dj.setGrid(d, { off: dj.pos(d) })}>O compasso começa aqui</button>
      </div>
    </Modal>
  );
}

function Help({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Como usar a mesa de DJ" onClose={onClose} wide>
      <p className="muted">A ideia: tocar duas músicas, uma em cada deck, e passar de uma para a outra sem parar o som.</p>
      <ol className="dj-steps">
        <li>Clique em <strong>Escolher música</strong> nos dois decks. Para testar sem arquivo nenhum, use os dois exemplos.</li>
        <li>Leve o <strong>crossfader</strong> (o controle deitado no meio) todo para a esquerda e aperte <strong>Tocar</strong> no deck 1.</li>
        <li>No deck 2, aperte <strong>Sync</strong> e depois <strong>Tocar</strong>. As duas ficam na mesma velocidade, com as batidas juntas.</li>
        <li>Arraste o crossfader devagar até a direita. Pronto: você passou de uma música para a outra.</li>
      </ol>
      <div className="dj-help-cols">
        <div><h3>Palavras de DJ</h3>
          <dl>
            <dt>Cue</dt><dd>O ponto de partida. O botão volta para ele.</dd>
            <dt>Hot cue</dt><dd>Até 8 pontos marcados, para pular direto ao refrão, por exemplo.</dd>
            <dt>Loop</dt><dd>Um trecho repetindo sem parar.</dd>
            <dt>Acapella</dt><dd>Só a voz da música. O instrumental é o contrário: tudo menos a voz.</dd>
            <dt>BPM</dt><dd>Batidas por minuto, a velocidade da música.</dd>
          </dl></div>
        <div><h3>Pelo teclado</h3>
          <table className="dj-keys"><tbody>
            <tr><th /><th>Deck 1</th><th>Deck 2</th></tr>
            <tr><td>Cue</td><td><kbd className="kbd">Q</kbd></td><td><kbd className="kbd">O</kbd></td></tr>
            <tr><td>Tocar / pausar</td><td><kbd className="kbd">W</kbd></td><td><kbd className="kbd">P</kbd></td></tr>
            <tr><td>Loop de 4 batidas / sair</td><td><kbd className="kbd">E</kbd></td><td><kbd className="kbd">I</kbd></td></tr>
            <tr><td>Loop ½ e 2×</td><td><kbd className="kbd">R</kbd> <kbd className="kbd">T</kbd></td><td><kbd className="kbd">U</kbd> <kbd className="kbd">Y</kbd></td></tr>
            <tr><td>Entrada e Saída do loop</td><td><kbd className="kbd">A</kbd> <kbd className="kbd">D</kbd></td><td><kbd className="kbd">J</kbd> <kbd className="kbd">K</kbd></td></tr>
            <tr><td>Disco BPM</td><td><kbd className="kbd">⇧D</kbd></td><td><kbd className="kbd">⇧K</kbd></td></tr>
            <tr><td>Acapella e Instrumental</td><td><kbd className="kbd">⇧R</kbd> <kbd className="kbd">⇧T</kbd></td><td><kbd className="kbd">⇧Y</kbd> <kbd className="kbd">⇧U</kbd></td></tr>
            <tr><td>Sync</td><td><kbd className="kbd">F</kbd></td><td><kbd className="kbd">H</kbd></td></tr>
            <tr><td>BeatSync</td><td colSpan={2}><kbd className="kbd">5</kbd> mesa toda</td></tr>
            <tr><td>Efeito no ritmo: ligar</td><td colSpan={2}><kbd className="kbd">B</kbd> mesa toda</td></tr>
            <tr><td>Sair com eco</td><td colSpan={2}><kbd className="kbd">G</kbd> mesa toda</td></tr>
            <tr><td>Cortar o volume</td><td><kbd className="kbd">S</kbd></td><td><kbd className="kbd">L</kbd></td></tr>
            <tr><td>Sons da fileira do meio</td><td><kbd className="kbd">Z</kbd> a <kbd className="kbd">V</kbd></td><td><kbd className="kbd">N</kbd> a <kbd className="kbd">.</kbd></td></tr>
            <tr><td>Pads de cima (com Shift ⇧, os de baixo)</td><td><kbd className="kbd">1</kbd> a <kbd className="kbd">4</kbd></td><td><kbd className="kbd">7</kbd> a <kbd className="kbd">0</kbd></td></tr>
          </tbody></table></div>
      </div>
      <h3>Duas trocas para treinar</h3>
      <ol className="dj-steps">
        <li><strong>Hot cue e solta:</strong> deixe o deck 2 pronto no começo do refrão. No deck 1, marque o hot cue A e aperte ele a cada 4 batidas, 3 vezes. Na próxima, toque o deck 2 (<kbd className="kbd">P</kbd>) e corte o 1 (<kbd className="kbd">S</kbd>).</li>
        <li><strong>Loop que encurta:</strong> no deck 2, ligue o loop de 4 batidas (<kbd className="kbd">I</kbd>), deixe repetir e corte pela metade (<kbd className="kbd">U</kbd>). Depois aperte o hot cue A do deck 1 (<kbd className="kbd">1</kbd>) e, junto, corte o 2 (<kbd className="kbd">L</kbd>).</li>
      </ol>
      <p className="muted">Passe o mouse em qualquer botão: a explicação aparece embaixo da mesa.</p>
    </Modal>
  );
}

function RecButton({ setInfo }: { setInfo: Info }) {
  const t = useRef<HTMLSpanElement>(null), r = dj.rec;
  useFrame(() => { if (t.current && dj.rec) t.current.textContent = fmtClock(dj.recSeconds()); });
  return (
    <button type="button" className={cx('btn dj-rec', r && 'on')} disabled={r?.saving} onClick={() => (r ? dj.stopRec() : void dj.startRec().catch(fail))}
      {...tip(setInfo, 'Grava tudo que sai da mesa e guarda na Biblioteca (até 30 minutos).')}>
      <Icon name={r ? 'stop' : 'record'} size={14} /> {r ? r.saving ? 'Salvando…' : <>Parar <span className="mono" ref={t} /></> : 'Gravar mixagem'}
    </button>
  );
}

// ------------------------------------------------------------------ página
type Act = 'beatsync' | 'in' | 'out' | 'sync' | 'fx' | 'echo' | 'cue' | 'play' | 'loop' | 'half' | 'double' | 'cut' | number;
const KEYS: Record<string, [DeckId, Act]> = {
  KeyE: [0, 'loop'], KeyR: [0, 'half'], KeyT: [0, 'double'], KeyS: [0, 'cut'], KeyI: [1, 'loop'], KeyU: [1, 'half'], KeyY: [1, 'double'], KeyL: [1, 'cut'],
  KeyA: [0, 'in'], KeyD: [0, 'out'], KeyF: [0, 'sync'], KeyJ: [1, 'in'], KeyK: [1, 'out'], KeyH: [1, 'sync'], KeyB: [0, 'fx'], KeyG: [0, 'echo'], Digit5: [0, 'beatsync'],   // B, G e 5 valem para a mesa toda
  KeyQ: [0, 'cue'], KeyW: [0, 'play'], KeyO: [1, 'cue'], KeyP: [1, 'play'],
  KeyZ: [0, 4], KeyX: [0, 5], KeyC: [0, 6], KeyV: [0, 7], KeyN: [1, 4], KeyM: [1, 5], Comma: [1, 6], Period: [1, 7],   // só na aba Sons
  Digit1: [0, 0], Digit2: [0, 1], Digit3: [0, 2], Digit4: [0, 3], Digit7: [1, 0], Digit8: [1, 1], Digit9: [1, 2], Digit0: [1, 3],
};
/** Com Shift. */
const STEM_KEYS: Record<string, [DeckId, 'voice' | 'inst']> = { KeyR: [0, 'voice'], KeyT: [0, 'inst'], KeyY: [1, 'voice'], KeyU: [1, 'inst'] };
type Tab = '0' | 'mix' | '1';

export function DjPage() {
  useDj();
  const [info, setInfoState] = useState<string | null>(null);
  const [modal, setModal] = useState<{ kind: 'load' | 'grid'; d: DeckId } | { kind: 'sound'; i: number } | 'help' | 'stems' | null>(null);
  const [tab, setTab] = useState<Tab>('0');
  const setInfo = useCallback<Info>((t) => setInfoState(t), []);
  const close = () => setModal(null);

  const ask = dj.askStems;
  useEffect(() => { if (ask) { dj.askStems = false; setModal((m) => m || 'stems'); } }, [ask]);
  useEffect(() => {
    const back = comeback(), mode = getState().prefs.stems;
    void (async () => {
      if (!back.length && (mode === 'auto' || mode === 'manual') && !dj.decks.some((k) => k.id || k.loading) && await isolate([])) return;
      for (const d of [0, 1] as DeckId[]) if (back[d] && !dj.decks[d].id) await dj.load(d, back[d]!).catch(fail);
    })();
  }, []);
  useEffect(() => { dj.away = false; dj.warmSounds(); return () => { dj.away = true; dj.leave(); }; }, []);
  useEffect(() => {
    const held = new Map<string, Act>();
    const down = (e: KeyboardEvent) => {
      const k = KEYS[e.code], t = e.target as HTMLElement | null;
      if (!k || (typeof k[1] === 'number' && k[1] > 3 && dj.decks[k[0]].pads !== 'sampler') || e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.scrim') || t?.closest('input, select, textarea')) return;
      e.preventDefault();
      if (e.shiftKey && (e.code === 'KeyD' || e.code === 'KeyK')) { const j: DeckId = e.code === 'KeyD' ? 0 : 1; dj.setJogBpm(j, !dj.decks[j].jogBpm); return; }
      const sk = e.shiftKey ? STEM_KEYS[e.code] : undefined;
      if (sk) { pressStem(sk[0], sk[1], () => setModal('stems')); return; }
      const [d] = k, x = dj.decks[d], act = typeof k[1] === 'number' && k[1] < 4 && e.shiftKey ? k[1] + (x.pads === 'sampler' ? SAMPLES.length : PADS / 2) : k[1];
      held.set(e.code, act);
      if (act === 'cue') void dj.cueDown(d).catch(fail);
      else if (act === 'play') void dj.play(d).catch(fail);
      else if (act === 'loop') dj.autoLoop(d, 4);
      else if (act === 'half' || act === 'double') dj.resizeLoop(d, act === 'half' ? 0.5 : 2);
      else if (act === 'cut') dj.toggleCut(d);
      else if (act === 'in') dj.loopInAt(d);
      else if (act === 'out') { if (x.loopIn !== null && !x.loop) dj.loopOutAt(d); }
      else if (act === 'sync') { const why = x.sync ? null : dj.syncBlock(d); if (why) toast(why); else dj.toggleSync(d); }
      else if (act === 'beatsync') beatSync();
      else if (act === 'fx') dj.setFx({ on: !dj.fx.on });
      else if (act === 'echo') { if (canEcho()) dj.echoOut(); }
      else if (x.pads === 'sampler' && act >= SAMPLES.length && !dj.slot(act)) setModal({ kind: 'sound', i: act });
      else if (x.id || x.pads === 'sampler') dj.padDown(d, act);
    };
    const release = (code: string) => { const a = held.get(code); if (a === undefined) return; held.delete(code); const [d] = KEYS[code]; if (a === 'cue') dj.cueUp(d); else if (typeof a === 'number') dj.padUp(d, a); };
    const up = (e: KeyboardEvent) => release(e.code);
    const blur = () => [...held.keys()].forEach(release);
    const unload = (e: BeforeUnloadEvent) => { if (dj.rec) e.preventDefault(); };   // fechar a aba perderia a gravação
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur); window.addEventListener('beforeunload', unload);
    return () => { blur(); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); window.removeEventListener('beforeunload', unload); };
  }, []);

  const deck = (d: DeckId) => <DeckPanel d={d} setInfo={setInfo} onLoad={() => setModal({ kind: 'load', d })} onAsk={() => setModal('stems')} onSlot={(i) => setModal({ kind: 'sound', i })} />;
  return (
    <div className="page dj" data-tab={tab}>
      <header className="dj-head">
        <h1>Mesa de DJ</h1>
        <button type="button" className="btn" onClick={() => setModal('help')}><Icon name="info" size={15} /> Como usar</button>
        <button type="button" className="btn" onClick={() => setModal('stems')} {...tip(setInfo, 'Separar voz: a IA que divide a música em voz e instrumental. Aqui você liga, desliga e apaga.')}><Icon name="mic" size={15} /> Separar voz</button>
        <div {...tip(setInfo, 'Encaixar na batida: cues, loops e pulos caem sempre em cima da batida, mesmo se você apertar um pouco fora.')}><Switch checked={dj.quantize} onChange={(v) => dj.setQuantize(v)} label="Encaixar na batida" /></div>
        <RecButton setInfo={setInfo} />
      </header>
      <div className="dj-waves">{([0, 1] as DeckId[]).map((d) => <WaveRow key={d} d={d} setInfo={setInfo} onGrid={() => setModal({ kind: 'grid', d })} />)}</div>
      <div className="dj-tabs"><Seg<Tab> label="Parte da mesa" value={tab} onChange={setTab} options={[{ value: '0', label: 'Deck 1' }, { value: 'mix', label: 'Mixer' }, { value: '1', label: 'Deck 2' }]} /></div>
      <div className="dj-console">{deck(0)}<Mixer setInfo={setInfo} />{deck(1)}</div>
      <BeatFx setInfo={setInfo} />
      <p className="dj-info" aria-live="polite"><Icon name="info" size={15} /> <span>{info || 'Passe o mouse (ou toque) em um controle para ver o que ele faz.'}</span></p>
      {modal === 'help' ? <Help onClose={close} /> : modal === 'stems' ? <StemsModal onClose={close} /> : modal?.kind === 'load' ? <LoadModal d={modal.d} onClose={close} /> : modal?.kind === 'grid' ? <GridModal d={modal.d} onClose={close} /> : modal?.kind === 'sound' ? <SoundModal i={modal.i} onClose={close} /> : null}
    </div>
  );
}
