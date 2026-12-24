import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MenuButton, Seg } from '../components/Controls';
import { confirmDialog, promptDialog } from '../components/Dialogs';
import { Icon, Logo } from '../components/Icon';
import { toast } from '../components/Toasts';
import { engine, type KeyTarget } from '../engine/engine';
import { allowedNotes } from '../engine/dsp';
import { analyzePitch, keysFromCurve, type PitchCurve } from '../engine/offline';
import { INFO } from '../lib/controls';
import { LiveKey, nextKey } from '../lib/autokey';
import { ACCEPT, importFile, loadBuffer, mixdown, saveTake } from '../lib/media';
import { normalizeSynth, type SynthBend, type SynthNote, type SynthPatch } from '../lib/synth';
import { go, href } from '../lib/router';
import type { NoteEdit, TuneSettings } from '../lib/types';
import { moveNote, type NoteBlob } from '../lib/notes';
import { Pill } from '../lib/motion';
import { cx, fmtClock } from '../lib/util';
import { actions, defaultTune, flushSave, getState, holdOpen, isSaved, presetName, presetToSettings, useSaveStatus, useStore } from '../store/store';
import { Arrange } from './Arrange';
import { BeatDialog } from './BeatDialog';
import { ExportDialog } from './ExportDialog';
import { MicBar } from './MicBar';
import { FxRack, TuneRack, keyName, type KeyFrom, type RackProps } from './Rack';
import { SynthKeys } from './SynthKeys';
import { SynthRack } from './SynthRack';
import { Transport, ZoomControls, useEngine } from './Transport';
import { GUTTER, type View } from './view';

const SESSION_KEYS = new Set(['key', 'scale', 'customNotes', 'bpm']);
const PITCH_KEYS: (keyof TuneSettings)[] = ['retune', 'humanize', 'flex', 'transpose', 'key', 'scale', 'customNotes', 'vibDepth', 'vibRate', 'vibDelay'];

function sameSound(a: TuneSettings, b: TuneSettings) {
  for (const k of Object.keys(a) as (keyof TuneSettings)[]) {
    if (SESSION_KEYS.has(k)) continue;
    if (a[k] !== b[k]) return false;
  }
  return true;
}

const NO_NOTES: SynthNote[] = [];
const NO_BENDS: SynthBend[] = [];

/** Junta o bend de uma gravação (entre from e to) com o que já estava na faixa fora desse trecho. */
function mergeBends(cur: SynthBend[], from: number, to: number, take: SynthBend[]): SynthBend[] {
  const keep = cur.filter((b) => b.t < from || b.t >= to);
  if (!take.length && !keep.length) return [];
  // depois do trecho gravado, o bend volta para onde a faixa antiga estava nesse ponto
  let after = 0;
  for (const b of cur) { if (b.t < to) after = b.v; else break; }
  const out = [...keep, ...take];
  if (take.length) out.push({ t: to, v: after });
  out.sort((a, b) => a.t - b.t);
  // tira repetições (mesmo valor seguido não muda nada)
  return out.filter((b, i) => i === 0 ? b.v !== 0 || out.length > 1 : b.v !== out[i - 1]!.v);
}
const NO_EDITS: NoteEdit[] = [];

/** Um passo do desfazer: ajustes da voz, som do synth e faixa do synth. */
// o preset escolhido entra no desfazer: sem ele, desfazer a troca de preset voltava o som mas não o nome
interface Snap { settings: TuneSettings; autoKey?: boolean; preset?: string; synth?: SynthPatch; synthNotes?: SynthNote[]; synthBends?: SynthBend[]; harmNotes?: SynthNote[]; noteEdits?: NoteEdit[] }

export function Editor({ id }: { id: string }) {
  const project = useStore((s) => s.data.projects.find((p) => p.id === id));
  const audioItem = useStore((s) => (project?.audioId ? s.data.audio.find((a) => a.id === project.audioId) : undefined));
  const beatItem = useStore((s) => (project?.beatId ? s.data.audio.find((a) => a.id === project.beatId) : undefined));
  const userPresets = useStore((s) => s.data.userPresets);
  const prefs = useStore((s) => s.prefs);
  useEngine();

  const [buffer, setBuffer] = useState<AudioBuffer | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'none' | 'error'>(project?.audioId ? 'loading' : 'none');
  const [mode, setModeState] = useState<'file' | 'mic'>(project?.audioId ? 'file' : 'mic');
  const [curve, setCurve] = useState<PitchCurve | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [plotW, setPlotW] = useState(600);
  const [tab, setTab] = useState<'tune' | 'fx' | 'synth'>('tune');
  const [info, setInfoState] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [beatOpen, setBeatOpen] = useState(false);
  const [beatBuf, setBeatBuf] = useState<AudioBuffer | null>(null);
  const [beatKeys, setBeatKeys] = useState<RankedKey[] | null>(null);
  const [liveKeys, setLiveKeys] = useState<RankedKey[] | null>(null);
  const [editingName, setEditingName] = useState(false);
  const replaceInput = useRef<HTMLInputElement>(null);
  const arrangeBox = useRef<HTMLDivElement>(null);
  const infoTimer = useRef(0);

  const s = project?.settings || defaultTune();
  const autotuneOn = project?.autotuneOn ?? true;
  const fxOn = project?.fxOn ?? true;
  const synthRaw = project?.synth;
  const synth = useMemo(() => normalizeSynth(synthRaw), [synthRaw]);
  const synthNotes = project?.synthNotes || NO_NOTES;
  const synthBends = project?.synthBends || NO_BENDS;
  // o synth mora na página Synths; aqui a aba só aparece em projetos que já o usavam, para dar para mexer nele ou tirá-lo
  const synthOn = synth.voice > 0 || synthNotes.length > 0, synthProj = useRef('');
  if (synthOn && project) synthProj.current = project.id;
  const hasSynth = !!project && synthProj.current === project.id;
  const harmNotes = project?.harmNotes || NO_NOTES;
  const noteEdits = project?.noteEdits || NO_EDITS;
  const [editNotes, setEditNotes] = useState(false);

  // ---------------------------------------------------------------- ajuda
  const setInfo = useCallback((t: string | null) => {
    clearTimeout(infoTimer.current);
    if (t) setInfoState(t);
    else infoTimer.current = window.setTimeout(() => setInfoState(null), 250);
  }, []);

  // ---------------------------------------------------------------- desfazer / refazer
  // Mexer continuamente no mesmo controle vira um passo só; ações pontuais
  // (duplo clique, preset, tom) sempre viram um passo próprio.
  const undo = useRef<{ past: Snap[]; future: Snap[]; last: number; group: string }>({ past: [], future: [], last: 0, group: '' });
  const [, bump] = useState(0);
  const snap = (p: Snap): Snap => ({ settings: p.settings, autoKey: !!p.autoKey, preset: p.preset, synth: p.synth, synthNotes: p.synthNotes, synthBends: p.synthBends || [], harmNotes: p.harmNotes, noteEdits: p.noteEdits || [] });

  const record = useCallback((group: string) => {
    if (!project) return;
    const u = undo.current;
    const now = performance.now();
    if (!group || group !== u.group || now - u.last > 600) { u.past.push(snap(project)); if (u.past.length > 100) u.past.shift(); }
    u.last = now;
    u.group = group;
    u.future = [];
  }, [project]);

  const commit = useCallback((next: TuneSettings, extra: { preset?: string; autoKey?: boolean } = {}, group = '') => {
    if (!project) return;
    record(group);
    actions.updateProject(project.id, { settings: next, ...extra });
    bump((x) => x + 1);
  }, [project, record]);

  const setSynth = useCallback((patch: Partial<SynthPatch>, discrete = false) => {
    if (!project) return;
    record(discrete ? '' : 'synth:' + Object.keys(patch).sort().join(','));
    actions.updateProject(project.id, { synth: { ...synth, ...patch } });
    bump((x) => x + 1);
  }, [project, record, synth]);

  /** Troca a faixa do synth ou a de acordes do coro (sempre um passo próprio do desfazer). */
  const setNotes = useCallback((target: KeyTarget, fn: (cur: SynthNote[]) => SynthNote[], fnBends?: (cur: SynthBend[]) => SynthBend[]) => {
    const p = getState().data.projects.find((x) => x.id === id);
    if (!p) return;
    const u = undo.current;
    u.past.push(snap(p)); if (u.past.length > 100) u.past.shift();
    u.future = []; u.group = '';
    if (target === 'synth') actions.updateProject(p.id, { synthNotes: fn(p.synthNotes || []), synthBends: fnBends ? fnBends(p.synthBends || []) : p.synthBends || [] });
    else actions.updateProject(p.id, { harmNotes: fn(p.harmNotes || []) });
    bump((x) => x + 1);
  }, [id]);

  /** Nota arrastada no gráfico (cada arraste é um passo do desfazer). */
  const onMoveNote = useCallback((b: NoteBlob, to: number) => {
    const p = getState().data.projects.find((x) => x.id === id);
    if (!p) return;
    const u = undo.current;
    u.past.push(snap(p)); if (u.past.length > 100) u.past.shift();
    u.future = []; u.group = '';
    actions.updateProject(p.id, { noteEdits: moveNote(p.noteEdits || [], b, Math.max(0, Math.min(127, to))) });
    bump((x) => x + 1);
  }, [id]);
  const clearEdits = useCallback(() => {
    const p = getState().data.projects.find((x) => x.id === id);
    if (!p || !(p.noteEdits || []).length) return;
    const u = undo.current;
    u.past.push(snap(p)); if (u.past.length > 100) u.past.shift();
    u.future = []; u.group = '';
    actions.updateProject(p.id, { noteEdits: [] });
    bump((x) => x + 1);
    toast('Notas editadas voltaram para as da escala. Ctrl+Z desfaz.', 'info', 3000);
  }, [id]);

  const set = useCallback((patch: Partial<TuneSettings>, discrete = false) =>
    // mexer no tom ou na escala à mão desliga o tom automático
    commit({ ...s, ...patch }, 'key' in patch || 'scale' in patch ? { autoKey: false } : {}, discrete ? '' : Object.keys(patch).sort().join(',')), [commit, s]);

  const doUndo = useCallback(() => {
    const u = undo.current;
    const prev = u.past.pop();
    if (!prev || !project) return;
    u.future.push(snap(project));
    u.group = '';
    actions.updateProject(project.id, prev);
    bump((x) => x + 1);
  }, [project]);
  const doRedo = useCallback(() => {
    const u = undo.current;
    const next = u.future.pop();
    if (!next || !project) return;
    u.past.push(snap(project));
    u.group = '';
    actions.updateProject(project.id, next);
    bump((x) => x + 1);
  }, [project]);

  // ---------------------------------------------------------------- presets
  const presetBase = useMemo(() => presetToSettings(project?.preset || '', s), [project?.preset, s, userPresets]); // eslint-disable-line react-hooks/exhaustive-deps
  const modified = !!project?.preset && !sameSound(s, presetBase);
  const applyPreset = (pid: string) => { commit(presetToSettings(pid, s), { preset: pid }); toast(`Preset ${presetName(pid)} aplicado.`, 'info', 2500); };
  const reset = () => { commit(presetToSettings(project?.preset || 'natural', s)); toast('Parâmetros restaurados. Ctrl+Z desfaz.', 'info', 3000); };
  const savePreset = async () => {
    const n = await promptDialog('Salvar preset', 'Nome do preset', project?.preset && modified ? presetName(project.preset) + ' (meu)' : 'Meu preset');
    if (!n || !project) return;
    const p = actions.saveUserPreset(n, s);
    actions.updateProject(project.id, { preset: p.id });
    toast(`Preset "${n}" salvo.`);
  };
  const deletePreset = async (u: { id: string; name: string }) => {
    if (!(await confirmDialog('Apagar preset?', `O preset "${u.name}" será apagado. Os projetos que usam ele mantêm os ajustes.`, 'Apagar', true))) return;
    actions.deleteUserPreset(u.id);
    if (project?.preset === u.id) actions.updateProject(project.id, { preset: '' });
  };

  // ---------------------------------------------------------------- salvar
  // Projeto novo é rascunho: só vai para Meus projetos quando você salva (botão ou Ctrl+S).
  const saved = project ? isSaved(project) : true;
  const saveSt = useSaveStatus();
  const saveNow = useCallback(async () => {
    const p = id ? getState().data.projects.find((x) => x.id === id) : undefined;
    if (!p) return;
    if (isSaved(p)) {
      const r = await flushSave();
      if (r === 'saved') toast('Projeto salvo. Daqui em diante as mudanças dele são guardadas sozinhas.', 'info', 3500);
      else toast(r === 'backup' ? 'O navegador está sem espaço: o projeto foi para a cópia de segurança. Libere espaço na Biblioteca.' : 'Não foi possível salvar o projeto no navegador.', 'error', 7000);
      return;
    }
    const n = await promptDialog('Salvar projeto', 'Nome do projeto', p.name);
    if (!n) return;
    actions.saveProject(p.id, n.trim() || p.name);
    // só diz que salvou depois de gravar de verdade
    const r = await flushSave();
    if (r === 'saved') toast(`"${n.trim() || p.name}" salvo em Meus projetos.`);
    else if (r === 'backup') toast(`"${n.trim() || p.name}" está em Meus projetos, mas o navegador está sem espaço: ele foi para a cópia de segurança. Libere espaço na Biblioteca.`, 'error', 8000);
    else toast(`Não foi possível salvar "${n.trim() || p.name}" no navegador. Não feche o site e libere espaço na Biblioteca.`, 'error', 8000);
  }, [id]);
  // outra aba que abrir o site não descarta este projeto enquanto ele estiver aberto aqui
  useEffect(() => holdOpen(id), [id]);
  // saiu do editor sem salvar: o rascunho (e a gravação que só ele usava) é apagado
  useEffect(() => () => {
    const still = location.hash.replace(/^#\/?/, '') === 'editor/' + encodeURIComponent(id);
    if (still) return; // remontagem do React no modo de desenvolvimento, não saída
    const p = getState().data.projects.find((x) => x.id === id);
    if (p && !isSaved(p)) {
      void actions.discardDraft(id);
      toast('O teste não foi salvo, então foi descartado.', 'info', 3500);
    }
  }, [id]);

  // ---------------------------------------------------------------- áudio do projeto
  const alive = useRef(true);
  const takeRef = useRef<(buf: AudioBuffer | null) => void>(() => undefined);
  // fechar ou recarregar a página no meio de uma gravação: o navegador pergunta antes
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => { if (engine.recording) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, []);
  useEffect(() => {
    alive.current = true;
    engine.onInterruptedTake = (buf) => takeRef.current(buf);
    engine.onMicLost = (rec) => toast(rec ? 'O microfone foi desconectado e a gravação parou.' : 'O microfone foi desconectado. Ligue-o de novo para continuar.', 'error', 8000);
    engine.setVolume(prefs.volume);
    engine.setInputGain(prefs.inputGain);
    engine.setMonitorMic(prefs.monitor);
    engine.setMonitorVolume(prefs.monitorVol);
    engine.init().catch((e) => toast((e as Error).message, 'error', 8000));
    return () => {
      alive.current = false;
      engine.onMicLost = null;
      if (engine.synthRecording) engine.stopSynthRec();
      engine.synthAllOff();
      engine.setSynthNotes([]);
      engine.setHarmNotes([]);
      engine.pause();
      engine.stopMic();
      engine.stopCall();
      engine.setBuffer(null);
      engine.setBeat(null);
      if (engine.comparing) engine.setCompare(false);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const audioId = project?.audioId || null;
  useEffect(() => {
    let alive = true;
    if (!audioId) { setBuffer(null); setLoadState('none'); engine.setBuffer(null); return; }
    setLoadState('loading');
    loadBuffer(audioId)
      .then((b) => { if (!alive) return; setBuffer(b); setLoadState('ready'); setView(null); setCurve(null); engine.setBuffer(b); })
      .catch((e) => { if (!alive) return; setLoadState('error'); toast((e as Error).message, 'error', 7000); });
    return () => { alive = false; };
  }, [audioId]);

  // beat do projeto
  const beatId = beatItem ? beatItem.id : null;
  useEffect(() => {
    let alive = true;
    if (!beatId) { setBeatBuf(null); engine.setBeat(null); return; }
    loadBuffer(beatId)
      .then((b) => { if (!alive) return; setBeatBuf(b); engine.setBeat(b); })
      .catch((e) => { if (!alive) return; setBeatBuf(null); engine.setBeat(null); toast((e as Error).message, 'error', 7000); });
    return () => { alive = false; };
  }, [beatId]);
  useEffect(() => { engine.setBeatVolume(project?.beatVol ?? -6); }, [project?.beatVol]);

  // parâmetros -> motor
  useEffect(() => { engine.setSynth(synth); }, [synth]);
  useEffect(() => { engine.setSettings(s, { autotuneOn, fxOn }); }, [s, autotuneOn, fxOn]);
  useEffect(() => { engine.setSynthNotes(synthNotes, synthBends); }, [synthNotes, synthBends]);
  useEffect(() => { engine.setHarmNotes(harmNotes); }, [harmNotes]);
  useEffect(() => { engine.setNoteEdits(noteEdits); }, [noteEdits]);

  // ---------------------------------------------------------------- análise de afinação (arquivo inteiro)
  const pitchSig = PITCH_KEYS.map((k) => JSON.stringify(s[k])).join('|');
  const latest = useRef(s);
  latest.current = s;
  const latestEdits = useRef(noteEdits);
  latestEdits.current = noteEdits;
  const hasCurve = useRef(false);
  hasCurve.current = !!curve;
  const job = useRef({ running: false, pending: false, token: 0 });
  const [rerun, setRerun] = useState(0);
  const [pitchFailed, setPitchFailed] = useState(false);
  useEffect(() => {
    if (!buffer) return;
    const j = job.current;
    const token = ++j.token;
    const t = setTimeout(async () => {
      // uma análise por vez; se algo mudou no meio, roda de novo no fim
      if (j.running) { j.pending = true; return; }
      j.running = true;
      setAnalyzing(true);
      setPitchFailed(false);
      try {
        const c = await analyzePitch(buffer, latest.current, latestEdits.current);
        if (token === j.token) setCurve(c);
      } catch (e) {
        console.error('YouTune: a análise da voz falhou', e);
        if (token === j.token) setPitchFailed(true);
      } finally {
        j.running = false;
        if (j.pending) { j.pending = false; setRerun((x) => x + 1); } else setAnalyzing(false);
      }
    }, hasCurve.current ? 300 : 0);
    return () => clearTimeout(t);
  }, [buffer, pitchSig, noteEdits, rerun]);

  // ---------------------------------------------------------------- modo
  const setMode = async (m: 'file' | 'mic') => {
    if (m === 'file' && !buffer && engine.recording) { await engine.stopMic(); return; } // a gravação vira o áudio (onTake)
    if (m === 'file' && !buffer) { toast('Este projeto ainda não tem áudio. Grave pelo microfone ou importe um arquivo.', 'info'); return; }
    await engine.setMode(m);
    setModeState(m);
  };

  /** Troca o áudio do projeto. O desfazer recomeça: as notas editadas eram do áudio antigo. */
  const swapAudio = (pid: string, aid: string) => {
    undo.current = { past: [], future: [], last: 0, group: '' };
    actions.updateProject(pid, { audioId: aid, draftAudio: aid, noteEdits: [] });
  };

  const onTake = async (buf: AudioBuffer) => {
    const keys = engine.takeKeys(); // teclas tocadas durante a tomada
    let item;
    try {
      item = await saveTake(buf, `${project ? project.name : 'Gravação'}: tomada ${fmtClock(buf.duration)}`);
    } catch (e) {
      toast((e as Error).message, 'error', 10000);
      return;
    }
    // saiu do editor (ou o projeto foi excluído) no meio da gravação: ela fica na Biblioteca
    if (!project || !alive.current) { toast('A gravação que estava em andamento foi salva na Biblioteca.', 'info', 7000); return; }
    const had = getState().data.projects.find((x) => x.id === id)?.audioId;
    const n = had ? 2 : 1;
    if (had) {
      const ok = await confirmDialog('Usar a gravação nova?', 'Ela substitui o áudio deste projeto. O áudio anterior continua na Biblioteca.', 'Usar gravação nova');
      if (!ok || !alive.current) { toast('Gravação salva na Biblioteca.'); return; }
    }
    swapAudio(project.id, item.id);
    if (keys) setNotes(keys.target, () => keys.notes, () => keys.bends);
    await engine.stopMic();
    await engine.setMode('file');
    setModeState('file');
    toast((n === 1 ? 'Gravação salva. Agora ouça, ajuste e exporte.' : 'Gravação nova carregada no projeto.')
      + (keys ? ` As ${keys.notes.length} notas tocadas viraram a ${trackName(keys.target)}.` : ''));
  };

  takeRef.current = (buf) => {
    if (buf) void onTake(buf);
    else if (alive.current) toast('Gravação curta demais.', 'error');
  };

  const replaceAudio = async (f: File) => {
    if (!project) return;
    try {
      const item = await importFile(f);
      swapAudio(project.id, item.id);
      await engine.setMode('file');
      setModeState('file');
      toast(`Áudio trocado para "${item.name}".`);
    } catch (e) { toast((e as Error).message, 'error', 6000); }
  };

  // ---------------------------------------------------------------- tom automático
  // Quem manda, em ordem: o beat (a voz tem de combinar com ele), o que está sendo cantado no
  // microfone, a voz do arquivo e, sem nada disso, o tom da música do preset.
  const autoKey = !!project?.autoKey;
  useEffect(() => {
    setBeatKeys(null);
    if (!beatBuf) return;
    const t = setTimeout(() => setBeatKeys(detectBeatKey(mixdown(beatBuf), beatBuf.sampleRate)), 0);
    return () => clearTimeout(t);
  }, [beatBuf]);
  const micOn = engine.micOn;
  useEffect(() => {
    if (!micOn || mode !== 'mic') return;
    setLiveKeys(null);
    const live = new LiveKey();
    return engine.onPitch((f) => { if (live.push(f, 512 / engine.sampleRate)) setLiveKeys(live.ranked); });
  }, [micOn, mode]);
  const voiceKeys = useMemo(() => (curve ? keysFromCurve(curve) : null), [curve]);
  const songKey = FACTORY_PRESETS.find((f) => f.id === project?.preset)?.songKey;
  const heard: { from: KeyFrom; keys: RankedKey[] } | null = beatKeys ? { from: 'beat', keys: beatKeys }
    : mode === 'mic' && liveKeys ? { from: 'voz', keys: liveKeys }
      : voiceKeys ? { from: 'voz', keys: voiceKeys } : null;
  const keyFrom: KeyFrom | null = heard ? heard.from : songKey ? 'preset' : null;
  const best = heard ? { key: heard.keys[0]!.key, scale: heard.keys[0]!.mode as string } : songKey;
  const bestKey = best?.key, bestScale = best?.scale;
  useEffect(() => {
    if (!project || !autoKey || bestKey === undefined || !bestScale) return;
    if (sameNotes(s.key, s.scale, bestKey, bestScale)) return;
    // não entra no desfazer: não foi a pessoa que mexeu
    actions.updateProject(project.id, { settings: { ...s, key: bestKey, scale: bestScale, customNotes: null } });
  }, [project, autoKey, bestKey, bestScale, s]);
  /** Botão Detectar: liga o tom automático e conta o que ele achou. */
  const runDetectKey = () => {
    if (!autoKey) commit(best ? { ...s, key: best.key, scale: best.scale, customNotes: null } : s, { autoKey: true });
    if (heard && best) toast(`Tom detectado: ${keyName({ ...s, key: best.key, scale: best.scale })}. Se soar estranho, clique em "Tentar outro tom".`, 'info', 6000);
    else if (mode === 'mic') toast(micOn ? 'Cante um pouco: o tom aparece sozinho em alguns segundos.' : 'Ligue o microfone e cante um pouco: o tom aparece sozinho.', 'info', 6000);
    else toast(analyzing ? 'Ainda estou ouvindo a sua voz. O tom aparece sozinho.' : 'Não encontrei voz cantada suficiente para detectar o tom.', analyzing ? 'info' : 'error');
  };
  const tryOtherKey = () => {
    if (!heard) return;
    const n = nextKey(heard.keys, s.key, s.scale);
    commit({ ...s, key: n.key, scale: n.mode, customNotes: null }, { autoKey: false });
  };

  const toggleNote = (pc: number) => {
    const a = allowedNotes(s);
    a[pc] = !a[pc];
    set({ scale: 'custom', customNotes: a }, true);
  };

  // ---------------------------------------------------------------- atalhos
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      // Ctrl+S salva de qualquer lugar do editor (e nunca abre o "Salvar página" do navegador)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!document.querySelector('.scrim')) void saveNow();
        return;
      }
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (document.querySelector('.scrim')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
      if (mod) return;
      if (e.code === 'Space') {
        if (t.tagName === 'BUTTON' || t.tagName === 'A' || t.getAttribute('role') === 'menuitem') return;
        e.preventDefault();
        if (mode === 'file') engine.toggle();
      } else if (e.key === 'b' || e.key === 'B') {
        engine.setCompare(!engine.comparing);
      } else if (e.key === 'Home') {
        e.preventDefault(); engine.seek(0);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [doUndo, doRedo, mode, saveNow]);

  // largura útil da linha do tempo
  useEffect(() => {
    const el = arrangeBox.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setPlotW(Math.max(1, el.clientWidth - GUTTER)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [project?.id]);

  // O teclado embaixo do gráfico toca o synth (aba Synth) ou escolhe as notas do coro
  // (aba Auto-Tune com o harmonizador no modo Teclado).
  const keysTarget: KeyTarget = tab === 'synth' ? 'synth' : 'coro';
  useEffect(() => { engine.setKeyTarget(keysTarget); }, [keysTarget]);

  // daqui para baixo não pode haver hooks: o projeto pode sumir com o editor aberto
  if (!project) {
    return (
      <div className="page">
        <div className="empty">
          <strong>Projeto não encontrado</strong>
          Ele pode ter sido excluído.
          <a className="btn btn-sm" href={href({ page: 'projects' })}>Ver meus projetos</a>
        </div>
      </div>
    );
  }

  const showKeys = tab === 'synth' || (tab === 'tune' && s.harmMode === 3);
  const trackName = (t: KeyTarget) => (t === 'synth' ? 'faixa do synth' : 'faixa de acordes do coro');

  // grava por cima do trecho tocado (o resto da faixa fica)
  const recordKeys = () => {
    void engine.startSynthRec((r) => {
      setNotes(r.target, (cur) => [...cur.filter((n) => n.t < r.from || n.t >= r.to), ...r.notes].sort((a, b) => a.t - b.t),
        (cur) => mergeBends(cur, r.from, r.to, r.bends));
      toast(r.notes.length ? `${r.notes.length} ${r.notes.length === 1 ? 'nota gravada' : 'notas gravadas'} na ${trackName(r.target)}.` : 'Nenhuma nota tocada: a faixa não mudou nesse trecho.', 'info', 3500);
    });
  };
  const canRecordKeys = mode === 'file' && !!buffer;
  const keyNotes = keysTarget === 'synth' ? synthNotes : harmNotes;

  const rackProps: RackProps = {
    s, defaults: presetBase, set,
    autotuneOn, setAutotuneOn: (v) => actions.updateProject(project.id, { autotuneOn: v }),
    fxOn, setFxOn: (v) => actions.updateProject(project.id, { fxOn: v }),
    presetId: project.preset, modified, userPresets, applyPreset, savePreset, deletePreset, reset,
    autoKey, detectKey: runDetectKey, tryOtherKey: heard ? tryOtherKey : null, keyFrom, listening: mode === 'mic' ? micOn : analyzing && !curve,
    liveActive: true, info, setInfo, showInfo: prefs.showInfo,
  };

  return (
    <div className="editor">
      <header className="ed-head">
        <a className="ed-logo" href={href({ page: 'home' })} aria-label="YouTune, início" title="Voltar ao início"><Logo size={32} /></a>
        <div className="ed-title">
          {editingName ? (
            <input className="input ed-name-input" defaultValue={project.name} autoFocus maxLength={80} aria-label="Nome do projeto"
              onBlur={(e) => { const v = e.target.value.trim(); if (v) actions.updateProject(project.id, { name: v }); setEditingName(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditingName(false); }} />
          ) : (
            <button type="button" className="ed-name" onClick={() => setEditingName(true)} title="Clique para renomear">{project.name}</button>
          )}
          <span className="ed-meta">
            {audioItem ? <>{audioItem.name} · <span className="mono">{fmtClock(audioItem.duration)}</span> · <span className="mono">{(audioItem.sampleRate / 1000).toFixed(1).replace('.', ',')} kHz</span></> : 'Sem áudio ainda'}
            {beatItem && <> · beat: {beatItem.name}</>}
            {!saved
              ? <span className="unsaved" title="Rascunho: se você sair do editor sem salvar, ele é descartado.">Não salvo</span>
              : saveSt.state === 'failed'
                ? <span className="unsaved save-err" title="O navegador recusou a gravação. Veja o aviso no topo.">Não salvo no navegador</span>
                : saveSt.state === 'backup'
                  ? <span className="saved" title="O navegador está sem espaço: o projeto está na cópia de segurança."><span className="dot" /> Salvo na cópia de segurança</span>
                  : <span className="saved"><span className="dot" /> Salvo</span>}
          </span>
        </div>

        <Seg label="Fonte do áudio" value={mode} onChange={setMode} options={[
          { value: 'file', label: <><Icon name="wave" size={15} /> <span className="seg-text">Arquivo</span></>, title: 'Editar o áudio do projeto' },
          { value: 'mic', label: <><Icon name="mic" size={15} /> <span className="seg-text">Microfone</span></>, title: 'Cantar ao vivo e gravar' },
        ]} />

        <button type="button" className={cx('btn btn-sm beat-btn', beatItem && 'btn-on')} onClick={() => setBeatOpen(true)}
          title={beatItem ? `Beat: ${beatItem.name}` : 'Importar um beat para cantar por cima'}
          onMouseEnter={() => setInfo('Beat: importe o instrumental para cantar por cima. Ele toca junto com a voz, começa junto com a gravação e pode entrar na exportação.')} onMouseLeave={() => setInfo(null)}>
          <Icon name="music" size={15} /> <span className="hide-xs">{beatItem ? 'Beat' : 'Adicionar beat'}</span>
        </button>

        <div className="ed-actions">
          {!saved && (
            <button type="button" className="btn btn-sm save-btn" onClick={() => void saveNow()} title="Salvar em Meus projetos (Ctrl+S)">
              <Icon name="save" size={15} /> Salvar
            </button>
          )}
          <button type="button" className="icon-btn" disabled={!undo.current.past.length} onClick={doUndo} aria-label="Desfazer" title="Desfazer (Ctrl+Z)"><Icon name="undo" size={18} /></button>
          <button type="button" className="icon-btn" disabled={!undo.current.future.length} onClick={doRedo} aria-label="Refazer" title="Refazer (Ctrl+Shift+Z)"><Icon name="redo" size={18} /></button>
          <MenuButton className="icon-btn" label="Mais opções do projeto" items={[
            { label: 'Renomear', icon: 'edit', onSelect: () => setEditingName(true) },
            { label: 'Trocar o áudio…', icon: 'upload', onSelect: () => replaceInput.current?.click() },
            { label: 'Duplicar projeto', icon: 'copy', onSelect: () => { const d = actions.duplicateProject(project.id); if (d) { toast(`"${d.name}" criado.`); go({ page: 'editor', id: d.id }); } } },
            { sep: true },
            { label: 'Excluir projeto', icon: 'trash', danger: true, onSelect: async () => {
              if (await confirmDialog('Excluir projeto?', `"${project.name}" será excluído. O áudio continua na Biblioteca.`, 'Excluir', true)) {
                actions.deleteProject(project.id); go({ page: 'projects' }); toast('Projeto excluído.');
              }
            } },
          ]}><Icon name="more" size={18} /></MenuButton>
          <button type="button" className="btn btn-primary" disabled={!buffer} onClick={() => { engine.pause(); setExporting(true); }}>
            <Icon name="download" size={16} /> <span className="hide-xs">Exportar</span>
          </button>
        </div>
        <input ref={replaceInput} type="file" accept={ACCEPT} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) replaceAudio(f); e.target.value = ''; }} />
      </header>

      <div className="ed-main">
        <div className="ed-stage" ref={arrangeBox}>
          {loadState === 'loading' && mode === 'file' ? (
            <div className="arrange arrange-loading"><span className="spinner" /> Carregando áudio…</div>
          ) : loadState === 'error' && mode === 'file' ? (
            <div className="arrange arrange-loading">
              <div className="empty" style={{ maxWidth: 420 }}>
                <strong>O áudio deste projeto não foi encontrado</strong>
                Ele pode ter sido apagado da Biblioteca. Importe outro arquivo ou grave pelo microfone.
                <button type="button" className="btn btn-sm" onClick={() => replaceInput.current?.click()}><Icon name="upload" size={14} /> Escolher arquivo</button>
              </div>
            </div>
          ) : (
            <>
            <Arrange buffer={mode === 'file' ? buffer : null} curve={curve} analyzing={analyzing} failed={pitchFailed} onRetry={() => setRerun((x) => x + 1)} settings={s} autotuneOn={autotuneOn} synthNotes={synthNotes} chordNotes={s.harmMode === 3 ? harmNotes : undefined}
              mode={mode} follow={prefs.followPlayhead} view={view} setView={setView} onToggleNote={toggleNote} onInfo={setInfo}
              editMode={editNotes && mode === 'file'} noteEdits={noteEdits} onMoveNote={onMoveNote} />
            {mode === 'file' && buffer && (
              <ZoomControls view={view} setView={setView} plotW={plotW}>
                {editNotes && noteEdits.length > 0 && (
                  <button type="button" className="btn btn-sm btn-ghost edit-clear" onClick={clearEdits} title="Volta todas as notas editadas para as da escala">
                    Desfazer edições ({noteEdits.length})
                  </button>
                )}
                <button type="button" className={'btn btn-sm edit-toggle' + (editNotes ? ' on' : '')} aria-pressed={editNotes}
                  onClick={() => setEditNotes((v) => !v)}
                  onMouseEnter={() => setInfo('Editar notas: mostra cada nota cantada como um bloco no gráfico. Arraste um bloco para cima ou para baixo para a voz cantar outra nota naquele trecho, como no Melodyne. Vale no modo Arquivo e na exportação.')}
                  onMouseLeave={() => setInfo(null)}>
                  <Icon name="edit" size={13} /> {editNotes ? 'Editando notas' : 'Editar notas'}
                </button>
              </ZoomControls>
            )}
            {editNotes && mode === 'file' && buffer && !autotuneOn && (
              <div className="arrange-badge edit-warn">Ligue o Auto-Tune para ouvir as notas editadas</div>
            )}
            </>
          )}
        </div>
        {showKeys && (
          <SynthKeys target={keysTarget} canRecord={canRecordKeys} recording={engine.synthRecording}
            recordHint={canRecordKeys
              ? `Toca o áudio do projeto a partir do cursor e grava o que você tocar na ${trackName(keysTarget)}`
              : keysTarget === 'coro'
                ? 'No modo Microfone, os acordes que você tocar enquanto grava a voz entram junto com a tomada.'
                : 'Para gravar a faixa do synth, use o modo Arquivo (com um áudio no projeto): você toca junto com ele.'}
            onRecord={recordKeys} onStop={() => engine.stopSynthRec()}
            notes={keyNotes.length} onClear={() => setNotes(keysTarget, () => [], () => [])} onInfo={setInfo} />
        )}
        {mode === 'file'
          ? <Transport view={view} plotW={plotW} onInfo={setInfo} />
          : <MicBar onTake={onTake} onInfo={setInfo} hasBeat={!!beatBuf} />}
      </div>

      <aside className="rack" aria-label="Controles">
        <div className="rack-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'tune'} className={cx('rack-tab', tab === 'tune' && 'active')} onClick={() => setTab('tune')}>
            <span className={cx('tab-led', autotuneOn && 'on')} /> Auto-Tune
          </button>
          <button type="button" role="tab" aria-selected={tab === 'fx'} className={cx('rack-tab', tab === 'fx' && 'active')} onClick={() => setTab('fx')}>
            <span className={cx('tab-led', fxOn && 'on')} /> Efeitos
          </button>
          {hasSynth && <button type="button" role="tab" aria-selected={tab === 'synth'} className={cx('rack-tab', tab === 'synth' && 'active')} onClick={() => setTab('synth')}>
            <span className={cx('tab-led', synthOn && 'on')} /> Synth
          </button>}
          <Pill active='.active' value={tab} />
        </div>
        <div className="rack-scroll">
          {tab === 'tune' ? <TuneRack {...rackProps} /> : tab === 'fx' ? <FxRack {...rackProps} /> : <SynthRack synth={synth} set={setSynth} setInfo={setInfo} />}
        </div>
        {prefs.showInfo && (
          <div className="info-strip" aria-live="polite">
            <Icon name="info" size={15} />
            <p>{info || (mode === 'mic' && !engine.micOn ? 'Ligue o microfone na barra de baixo. Com fone, ative "Ouvir no fone" para se escutar com o Auto-Tune.' : !buffer && mode === 'file' ? 'Grave pelo microfone ou troque o áudio no menu (⋯) para começar.' : INFO.idle)}</p>
          </div>
        )}
      </aside>

      {exporting && buffer && <ExportDialog project={project} buffer={buffer} beat={beatBuf} onClose={() => setExporting(false)} />}
      {beatOpen && <BeatDialog project={project} bpm={s.bpm} setBpm={(bpm) => set({ bpm }, true)} onClose={() => setBeatOpen(false)} />}
    </div>
  );
}
