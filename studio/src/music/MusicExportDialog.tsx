import { useEffect, useRef, useState } from 'react';
import { Modal, Seg, Switch } from '../components/Controls';
import { Icon } from '../components/Icon';
import { toast } from '../components/Toasts';
import { renderMusic } from '../engine/music';
import { saveExport } from '../lib/exportFile';
import { loadMp3 } from '../lib/mp3';
import { musicPresetName, musicTail } from '../lib/music';
import type { MusicProject } from '../lib/types';
import { downloadBlob, fmtBytes, fmtClock } from '../lib/util';
import { actions, useStore } from '../store/store';

type Stage = { kind: 'idle' } | { kind: 'work'; label: string; p: number } | { kind: 'done'; blob: Blob; name: string; kept: boolean } | { kind: 'error'; msg: string };

export function MusicExportDialog({ music, buffer, onClose }: { music: MusicProject; buffer: AudioBuffer; onClose: () => void }) {
  const prefs = useStore((s) => s.prefs);
  const s = music.settings;
  const [format, setFormat] = useState(prefs.exportFormat);
  const [tail, setTail] = useState(prefs.reverbTail);
  const preset = musicPresetName(music.preset);
  const [name, setName] = useState(`${music.name} (${preset})`);
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const working = stage.kind === 'work';
  const abort = useRef<AbortController | null>(null);
  // fechar a janela (ou sair da página) no meio da exportação cancela o trabalho
  useEffect(() => () => abort.current?.abort(), []);
  const cancel = () => abort.current?.abort();
  const hasTail = s.revMix > 0 || s.echoMix > 0;
  const outDur = buffer.duration / s.speed + (tail && hasTail ? musicTail(s) : 0.05);

  const run = async () => {
    actions.setPrefs({ exportFormat: format, reverbTail: tail });
    const ctrl = new AbortController();
    abort.current = ctrl;
    const signal = ctrl.signal;
    const label = 'Aplicando os efeitos';
    try {
      setStage({ kind: 'work', label, p: 0 });
      if (format === 'mp3') await loadMp3();
      const mix = await renderMusic(buffer, s, {
        tail, signal, onProgress: (f) => setStage({ kind: 'work', label, p: format === 'mp3' ? f * 0.5 : f }),
      });
      if (format === 'mp3') setStage({ kind: 'work', label: 'Gerando MP3 (320 kbps)', p: 0.5 });
      const { blob, file, kept } = await saveExport(mix, {
        format, name, projectId: music.id, projectName: music.name, preset, signal,
        onEncode: (f) => setStage({ kind: 'work', label: 'Gerando MP3 (320 kbps)', p: 0.5 + f * 0.5 }),
      });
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
    <Modal title="Exportar música" onClose={() => { cancel(); onClose(); }}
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
            <label htmlFor="mx-name">Nome do arquivo</label>
            <input id="mx-name" className="input" value={name} maxLength={80} disabled={working} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="ex-grid">
            <div className="field">
              <span className="field-label">Formato</span>
              <Seg label="Formato" value={format} onChange={(v) => !working && setFormat(v)}
                options={[{ value: 'wav', label: 'WAV · 16 bits' }, { value: 'mp3', label: 'MP3 · 320 kbps' }]} />
            </div>
            <div className="ex-opts">
              {hasTail && <Switch checked={tail} onChange={(v) => !working && setTail(v)} label="Deixar o eco e o reverb terminarem" />}
            </div>
          </div>
          <dl className="ex-summary">
            <div><dt>Duração</dt><dd className="mono">{fmtClock(outDur, 1)}</dd></div>
            <div><dt>Qualidade</dt><dd>{(buffer.sampleRate / 1000).toFixed(1).replace('.', ',')} kHz, estéreo</dd></div>
            <div><dt>Preset</dt><dd>{preset}</dd></div>
            <div><dt>Teto</dt><dd>{s.loud === 'clip' ? 'Estourado (0 dB)' : 'Limpo (−1 dB)'}</dd></div>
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
