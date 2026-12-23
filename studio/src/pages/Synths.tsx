/* Página Synths: tocar os sons do synth sem precisar de um projeto de voz. */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { toast } from '../components/Toasts';
import { SynthKeys } from '../editor/SynthKeys';
import { SynthRack } from '../editor/SynthRack';
import { engine } from '../engine/engine';
import { renderSynth } from '../engine/offline';
import { normalizeSynth, soundOf, SYNTH_SOUNDS, type SynthPatch } from '../lib/synth';
import { computePeaks, downloadBlob, fmtClock, safeFileName } from '../lib/util';
import { actions, getState } from '../store/store';

interface Take { name: string; blob: Blob; url: string; duration: number; sampleRate: number; peaks: number[]; saved: boolean }

export function Synths() {
  const [st, setSt] = useState(() => { const p = getState().prefs.synthPage; return { patch: { ...normalizeSynth(p?.patch), voice: 0 }, bpm: p?.bpm || 120 }; });
  const [info, setInfo] = useState<string | null>(null);
  const [rec, setRec] = useState(false);
  const [busy, setBusy] = useState(false);
  const [take, setTake] = useState<Take | null>(null);
  const ref = useRef(st);

  useEffect(() => { engine.setKeyTarget('synth'); engine.setSynth(ref.current.patch, ref.current.bpm); return () => { engine.stopFreeRec(); }; }, []);
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (n: { patch: SynthPatch; bpm: number }) => { ref.current = n; setSt(n); engine.setSynth(n.patch, n.bpm); actions.setPrefs({ synthPage: n }); };
  const start = async () => { try { await engine.startFreeRec(); setRec(true); } catch (e) { toast((e as Error).message, 'error'); } };
  const stop = async () => {
    const r = engine.stopFreeRec(), { patch, bpm } = ref.current;
    setRec(false);
    if (!r) { toast('Nenhuma nota tocada. Aperte Gravar e toque no teclado.', 'error'); return; }
    setBusy(true);
    try {
      const { L, R, sampleRate } = await renderSynth(patch, bpm, r.notes, r.bends);
      const blob = encodeWav(L, R, sampleRate), snd = SYNTH_SOUNDS.find((x) => x.id === soundOf(patch));
      setTake({ name: `Synth ${snd ? snd.name : 'personalizado'}`, blob, url: URL.createObjectURL(blob), duration: L.length / sampleRate, sampleRate, peaks: computePeaks(L, 120), saved: false });
    } catch (e) { toast('Não consegui gerar o áudio. ' + (e as Error).message, 'error'); }
    setBusy(false);
  };
  const save = async () => {
    if (!take) return;
    try {
      await actions.addAudio(take.blob, { name: take.name, kind: 'music', duration: take.duration, sampleRate: take.sampleRate, channels: 2, peaks: take.peaks });
      setTake({ ...take, saved: true });
      toast(`"${take.name}" salvo na Biblioteca.`);
    } catch (e) { toast('Não coube no navegador. Use "Baixar WAV". ' + (e as Error).message, 'error'); }
  };

  return (
    <div className="page synths">
      <header className="page-head"><div className="grow">
        <h1>Synths</h1>
        <p>Escolha um som e toque clicando nas teclas ou pelo teclado do computador. Dá para gravar o que você tocar.</p>
      </div></header>
      <div className="synths-keys">
        <SynthKeys solo target="synth" canRecord={!busy} recordHint="Grava o que você tocar" recording={rec} onRecord={() => void start()} onStop={() => void stop()} notes={0} onClear={() => {}} onInfo={setInfo} />
        {busy && <div className="synths-take" role="status"><span className="spinner" /> Gerando o áudio…</div>}
        {take && !busy && (
          <div className="synths-take">
            <strong>{take.name}</strong><span className="mono dim">{fmtClock(take.duration)}</span>
            <audio controls src={take.url} aria-label="Ouvir a gravação" />
            <button type="button" className="btn btn-primary btn-sm" disabled={take.saved} onClick={() => void save()}><Icon name={take.saved ? 'check' : 'library'} size={14} /> {take.saved ? 'Salvo' : 'Salvar na Biblioteca'}</button>
            <button type="button" className="btn btn-sm" onClick={() => downloadBlob(take.blob, safeFileName(take.name) + '.wav')}><Icon name="download" size={14} /> Baixar WAV</button>
          </div>
        )}
      </div>
      <div className="synths-rack">
        <SynthRack synth={st.patch} set={(p) => change({ ...ref.current, patch: { ...ref.current.patch, ...p } })} setInfo={setInfo}
          solo={{ bpm: st.bpm, setBpm: (bpm) => change({ ...ref.current, bpm }) }} />
      </div>
      <p className="dj-info synths-info" aria-live="polite"><Icon name="info" size={15} /> <span>{info || 'Passe o mouse (ou toque) em um controle para ver o que ele faz.'}</span></p>
    </div>
  );
}
