import { useEffect, useRef, useState } from 'react';
import { Modal, Seg, Switch } from '../components/Controls';
import { Icon } from '../components/Icon';
import { toast } from '../components/Toasts';
import { renderMix } from '../engine/offline';
import { normalizeSynth } from '../lib/synth';
import type { Project } from '../lib/types';
import { downloadBlob, fmtBytes, fmtClock, safeFileName } from '../lib/util';
import { actions, presetName, useStore } from '../store/store';

type Stage = { kind: 'idle' } | { kind: 'work'; label: string; p: number } | { kind: 'done'; blob: Blob; name: string; kept: boolean } | { kind: 'error'; msg: string };

export function ExportDialog({ project, buffer, beat, onClose }: { project: Project; buffer: AudioBuffer; beat: AudioBuffer | null; onClose: () => void }) {
  const prefs = useStore((s) => s.prefs);
  const [format, setFormat] = useState(prefs.exportFormat);
  const [fx, setFx] = useState(project.fxOn);
  const [tail, setTail] = useState(prefs.reverbTail);
  const [withBeat, setWithBeat] = useState(!!beat);
  const synth = normalizeSynth(project.synth);
  const notes = project.synthNotes || [];
  const hasTrack = notes.length > 0 && synth.keys > 0;
  const [withSynth, setWithSynth] = useState(hasTrack);
  const music = (withBeat && !!beat) || (withSynth && hasTrack);
  const trackEnd = hasTrack && withSynth ? Math.max(...notes.map((n) => n.t + n.d)) : 0;
  const preset = presetName(project.preset);
  const [name, setName] = useState(`${project.name} (${preset})`);
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const working = stage.kind === 'work';
  const abort = useRef<AbortController | null>(null);
  // fechar a janela (ou sair do editor) no meio da exportação cancela o trabalho
  useEffect(() => () => abort.current?.abort(), []);
  const cancel = () => abort.current?.abort();
  const tailS = tail && fx ? Math.min(3, Math.max(0.5, project.settings.revSize * 0.6)) : 0.05;

  const run = async () => {
    actions.setPrefs({ exportFormat: format, reverbTail: tail });
    const ctrl = new AbortController();
    abort.current = ctrl;
    const signal = ctrl.signal;
    try {
      setStage({ kind: 'work', label: 'Aplicando Auto-Tune e efeitos', p: 0 });
      const mix = await renderMix(buffer, project.settings, {
        autotune: project.autotuneOn, fx, tail: tailS,
        beat: withBeat && beat ? { buffer: beat, db: project.beatVol ?? -6 } : null,
        synth, synthNotes: withSynth && hasTrack ? notes : null, harmNotes: project.harmNotes || null,
        noteEdits: project.noteEdits || null, signal,
        onProgress: (f) => setStage({ kind: 'work', label: 'Aplicando Auto-Tune e efeitos', p: format === 'mp3' ? f * 0.5 : f }),
      });
      let blob: Blob;
      if (format === 'mp3') {
        setStage({ kind: 'work', label: 'Gerando MP3 (320 kbps)', p: 0.5 });
        blob = await encodeMp3(mix.L, mix.R, mix.sampleRate, (f) => setStage({ kind: 'work', label: 'Gerando MP3 (320 kbps)', p: 0.5 + f * 0.5 }), signal);
      } else {
        blob = encodeWav(mix.L, mix.R, mix.sampleRate);
      }
      if (signal.aborted) throw Object.assign(new Error('Exportação cancelada.'), { name: 'AbortError' });
      const file = safeFileName(name) + '.' + format;
      // o arquivo baixa primeiro: se não couber no histórico (navegador sem espaço), a exportação não se perde
      downloadBlob(blob, file);
      let kept = true;
      try {
        await actions.addHistory(blob, {
          projectId: project.id, projectName: project.name, fileName: file, format,
          duration: mix.L.length / mix.sampleRate, preset,
        });
      } catch (e) {
        kept = false;
        console.error('VozTune: a exportação não foi guardada em Arquivos processados', e);
      }
      setStage({ kind: 'done', blob, name: file, kept });
      if (kept) toast(`${file} exportado.`);
      else toast(`${file} foi baixado, mas não coube em Arquivos processados (o navegador está sem espaço).`, 'info', 7000);
    } catch (e) {
      if ((e as Error).name === 'AbortError') {
        if (abort.current === ctrl) { setStage({ kind: 'idle' }); toast('Exportação cancelada.', 'info'); }
        return;
      }
      console.error(e);
      setStage({ kind: 'error', msg: (e as Error).message || String(e) });
    } finally {
      if (abort.current === ctrl) abort.current = null;
    }
  };

  const pct = stage.kind === 'work' ? Math.round(stage.p * 100) : 0;
  return (
    <Modal title={music ? 'Exportar música' : 'Exportar vocal'} onClose={() => { cancel(); onClose(); }}
      footer={stage.kind === 'done' ? (
        <>
          <button type="button" className="btn btn-ghost" onClick={() => downloadBlob(stage.blob, stage.name)}><Icon name="download" size={16} /> Baixar de novo</button>
          <button type="button" className="btn btn-primary" onClick={onClose} data-autofocus>Concluir</button>
        </>
      ) : (
        <>
          <button type="button" className="btn btn-ghost" onClick={working ? cancel : onClose}>{working ? 'Cancelar exportação' : 'Cancelar'}</button>
          <button type="button" className="btn btn-primary" disabled={working || !name.trim()} onClick={run}>
            {working ? <span className="spinner" /> : <Icon name="download" size={16} />} Exportar {format.toUpperCase()}
          </button>
        </>
      )}>
      {stage.kind === 'done' ? (
        <div className="export-done">
          <span className="done-icon"><Icon name="check" size={22} stroke={2.2} /></span>
          <div>
            <strong>{stage.name}</strong>
            <p className="muted">{fmtBytes(stage.blob.size)} · {stage.kept ? 'salvo também em Arquivos processados' : 'baixado (não coube em Arquivos processados)'}</p>
          </div>
        </div>
      ) : (
        <>
          <div className="field">
            <label htmlFor="ex-name">Nome do arquivo</label>
            <input id="ex-name" className="input" value={name} maxLength={80} disabled={working} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="ex-grid">
            <div className="field">
              <span className="field-label">Formato</span>
              <Seg label="Formato" value={format} onChange={(v) => !working && setFormat(v)}
                options={[{ value: 'wav', label: 'WAV · 16 bits' }, { value: 'mp3', label: 'MP3 · 320 kbps' }]} />
            </div>
            <div className="ex-opts">
              <Switch checked={fx} onChange={(v) => !working && setFx(v)} label="Com efeitos (timbre, dobra, eco, reverb)" />
              <Switch checked={tail && fx} onChange={(v) => !working && setTail(v)} label="Deixar o eco e o reverb terminarem" />
              {beat && <Switch checked={withBeat} onChange={(v) => !working && setWithBeat(v)} label="Com o beat (música pronta)" />}
              {hasTrack && <Switch checked={withSynth} onChange={(v) => !working && setWithSynth(v)} label={`Com a faixa do synth (${notes.length} ${notes.length === 1 ? 'nota' : 'notas'})`} />}
            </div>
          </div>
          <dl className="ex-summary">
            <div><dt>Duração</dt><dd className="mono">{fmtClock(Math.max(buffer.duration + (fx ? tailS : 0), withBeat && beat ? beat.duration : 0, trackEnd), 1)}</dd></div>
            <div><dt>Qualidade</dt><dd>{(buffer.sampleRate / 1000).toFixed(1).replace('.', ',')} kHz, estéreo</dd></div>
            <div><dt>Auto-Tune</dt><dd>{project.autotuneOn ? preset : 'Desligado'}</dd></div>
          </dl>
          {stage.kind === 'work' && (
            <div className="field" role="status">
              <span className="field-label">{stage.label}… <span className="mono">{pct}%</span></span>
              <div className="progress"><i style={{ width: pct + '%' }} /></div>
            </div>
          )}
          {stage.kind === 'error' && <p className="ex-error">Não foi possível exportar: {stage.msg}</p>}
        </>
      )}
    </Modal>
  );
}
