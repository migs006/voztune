import { useMemo, useRef, useState } from 'react';
import { Modal } from '../components/Controls';
import { Icon } from '../components/Icon';
import { toast } from '../components/Toasts';
import { ACCEPT, importFile } from '../lib/media';
import type { AudioItem, Project } from '../lib/types';
import { fmtClock } from '../lib/util';
import { actions, useStore } from '../store/store';

/** Escolher, trocar ou tirar o beat (instrumental) do projeto, e o volume dele. */
export function BeatDialog({ project, bpm, setBpm, onClose }: {
  project: Project; bpm: number; setBpm: (bpm: number) => void; onClose: () => void;
}) {
  const audio = useStore((s) => s.data.audio);
  const beats = useMemo(() => audio.filter((a) => a.kind === 'beat'), [audio]);
  const current = beats.find((b) => b.id === project.beatId);
  const vol = project.beatVol ?? -6;
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const use = (item: AudioItem) => {
    actions.updateProject(project.id, { beatId: item.id });
    if (item.bpm && item.bpm !== bpm) {
      setBpm(item.bpm);
      toast(`Beat "${item.name}" no projeto. Andamento detectado: ${item.bpm} BPM (o eco já segue esse tempo).`, 'info', 6000);
    } else toast(`Beat "${item.name}" no projeto.`);
  };

  const pick = async (f: File) => {
    setBusy(true);
    try { use(await importFile(f, 'beat')); } catch (e) { toast((e as Error).message, 'error', 6000); } finally { setBusy(false); }
  };

  return (
    <Modal title="Beat" onClose={onClose}
      footer={<button type="button" className="btn btn-primary" onClick={onClose} data-autofocus>Pronto</button>}>
      <p className="muted" style={{ lineHeight: 1.6, marginTop: 0 }}>
        Importe o instrumental e cante por cima. No modo Microfone o beat começa junto com a gravação e a voz fica no tempo dele;
        no modo Arquivo ele toca junto com a voz, e você pode exportar a música pronta. <strong>Use fone de ouvido</strong>: sem fone o beat vaza no microfone.
      </p>

      {current ? (
        <div className="beat-card">
          <span className="beat-ico"><Icon name="music" size={18} /></span>
          <div className="beat-info">
            <strong>{current.name}</strong>
            <span className="muted mono">{fmtClock(current.duration)}{current.bpm ? ` · ${current.bpm} BPM` : ''}</span>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => actions.updateProject(project.id, { beatId: null })}>Tirar do projeto</button>
        </div>
      ) : (
        <p className="field-hint">Este projeto ainda não tem beat.</p>
      )}

      {current && (
        <div className="field">
          <label htmlFor="beat-vol">Volume do beat <span className="mono muted">{vol <= -40 ? 'mudo' : (vol > 0 ? '+' : '') + vol + ' dB'}</span></label>
          <input id="beat-vol" type="range" min={-40} max={6} step={1} value={vol} className="range"
            style={{ ['--fill' as string]: ((vol + 40) / 46) * 100 + '%' }}
            onChange={(e) => actions.updateProject(project.id, { beatVol: parseFloat(e.target.value) })}
            onDoubleClick={() => actions.updateProject(project.id, { beatVol: -6 })} />
          <span className="field-hint">Vale para o fone e para a música exportada. A voz não muda.</span>
          {current.bpm && current.bpm !== bpm && (
            <button type="button" className="btn btn-sm" style={{ justifySelf: 'start' }} onClick={() => setBpm(current.bpm!)}>
              Usar {current.bpm} BPM no eco (agora {bpm})
            </button>
          )}
        </div>
      )}

      <div className="beat-actions">
        <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <span className="spinner" /> : <Icon name="upload" size={16} />} {current ? 'Trocar por outro arquivo' : 'Importar beat'}
        </button>
        <input ref={input} type="file" accept={ACCEPT} hidden aria-label="Arquivo do beat"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ''; }} />
      </div>

      {beats.filter((b) => b.id !== project.beatId).length > 0 && (
        <div className="field">
          <span className="field-label">Beats da Biblioteca</span>
          <ul className="beat-list">
            {beats.filter((b) => b.id !== project.beatId).map((b) => (
              <li key={b.id}>
                <button type="button" className="beat-pick" onClick={() => use(b)}>
                  <Icon name="music" size={15} /> <span className="beat-name">{b.name}</span>
                  <span className="mono muted">{fmtClock(b.duration)}{b.bpm ? ` · ${b.bpm} BPM` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
