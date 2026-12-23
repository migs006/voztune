import { useMemo, useRef, useState } from 'react';
import { MenuButton, MiniWave } from '../components/Controls';
import { confirmDialog, promptDialog } from '../components/Dialogs';
import { Icon } from '../components/Icon';
import { toast } from '../components/Toasts';
import { ACCEPT } from '../lib/media';
import { musicPresetName } from '../lib/music';
import { go } from '../lib/router';
import type { MusicProject } from '../lib/types';
import { startMusicFromAudio, startMusicFromFiles, useUI } from '../lib/ui';
import { cx, fmtAgo, fmtClock } from '../lib/util';
import { actions, useStore } from '../store/store';

export async function renameMusic(m: MusicProject) {
  const name = await promptDialog('Renomear música', 'Nome', m.name);
  if (name && name !== m.name) actions.updateMusic(m.id, { name });
}

export async function deleteMusic(m: MusicProject) {
  if (await confirmDialog('Excluir música?', `"${m.name}" e os ajustes dela serão excluídos. O áudio original continua na Biblioteca.`, 'Excluir', true)) {
    actions.deleteMusic(m.id);
    toast('Música excluída.');
  }
}

function MusicDrop() {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const { importing } = useUI();
  const audio = useStore((s) => s.data.audio);
  const fromLibrary = audio.filter((a) => a.kind !== 'demo').slice(0, 12);
  return (
    <div
      className={cx('drop compact', over && 'over', importing && 'busy')}
      onDragEnter={(e) => { e.preventDefault(); depth.current++; setOver(true); }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
      onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); depth.current = 0; setOver(false); if (e.dataTransfer.files.length) startMusicFromFiles(e.dataTransfer.files); }}
    >
      <div className="drop-inner">
        {importing ? (
          <div className="drop-status" role="status"><span className="spinner" /><span>Lendo <strong>{importing}</strong>…</span></div>
        ) : (
          <>
            <div className="drop-icon"><Icon name="music" size={22} /></div>
            <div className="drop-text">
              <strong>{over ? 'Solte para abrir' : 'Arraste uma música para cá'}</strong>
              <span>ou <button type="button" className="link-btn" onClick={() => input.current?.click()}>escolha um arquivo</button> do computador · MP3, WAV, M4A, OGG, FLAC</span>
            </div>
            <div className="drop-actions">
              <button type="button" className="btn btn-primary" onClick={() => input.current?.click()}>
                <Icon name="upload" size={16} /> Importar música
              </button>
              {fromLibrary.length > 0 && (
                <MenuButton className="btn" label="Usar um áudio da Biblioteca" align="start" width={300}
                  items={[{ head: 'Da Biblioteca' }, ...fromLibrary.map((a) => ({ label: a.name, icon: 'music' as const, onSelect: () => startMusicFromAudio(a.id) }))]}>
                  <Icon name="library" size={16} /> Usar da Biblioteca
                </MenuButton>
              )}
            </div>
          </>
        )}
      </div>
      <input ref={input} type="file" accept={ACCEPT} multiple hidden aria-label="Arquivo de música"
        onChange={(e) => { if (e.target.files?.length) startMusicFromFiles(e.target.files); e.target.value = ''; }} />
    </div>
  );
}

export function Music() {
  const music = useStore((s) => s.data.music);
  const audio = useStore((s) => s.data.audio);
  const byId = useMemo(() => new Map(audio.map((a) => [a.id, a])), [audio]);
  const list = useMemo(() => [...music].sort((a, b) => b.updatedAt - a.updatedAt), [music]);
  return (
    <div className="page">
      <header className="page-head">
        <div className="grow">
          <h1>Modificar música</h1>
          <p>Coloque uma música pronta e mexa no grave, no agudo, no volume, na velocidade e no espaço. O arquivo original não muda: você exporta uma cópia.</p>
        </div>
      </header>

      <section className="section">
        <MusicDrop />
      </section>

      <section className="section">
        <div className="section-head"><h2>Suas músicas<span className="count">{list.length}</span></h2></div>
        {list.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Música</th><th className="hide-md">Preset</th><th className="num">Duração</th><th className="num hide-sm">Editada</th><th className="act"><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>
                {list.map((m) => {
                  const a = m.audioId ? byId.get(m.audioId) : undefined;
                  return (
                    <tr key={m.id} className="clickable" onClick={() => go({ page: 'musicEditor', id: m.id })}>
                      <td>
                        <div className="cell-main">
                          {a ? <MiniWave peaks={a.peaks} width={64} height={30} /> : <span className="wave-empty"><Icon name="music" size={14} /></span>}
                          <div style={{ display: 'grid', minWidth: 0 }}>
                            <a className="cell-title row-link" href={'#/musica/' + encodeURIComponent(m.id)} onClick={(e) => e.stopPropagation()}>{m.name}</a>
                            <span className="cell-sub">{a ? a.name : 'Áudio não encontrado'}</span>
                          </div>
                        </div>
                      </td>
                      <td className="hide-md"><span className="tag">{musicPresetName(m.preset)}</span></td>
                      <td className="num">{a ? fmtClock(a.duration) : '–'}</td>
                      <td className="num hide-sm">{fmtAgo(m.updatedAt)}</td>
                      <td className="act" onClick={(e) => e.stopPropagation()}>
                        <MenuButton className="icon-btn" label={`Ações de ${m.name}`} items={[
                          { label: 'Abrir', icon: 'sliders', onSelect: () => go({ page: 'musicEditor', id: m.id }) },
                          { label: 'Renomear', icon: 'edit', onSelect: () => renameMusic(m) },
                          { label: 'Duplicar', icon: 'copy', onSelect: () => { const d = actions.duplicateMusic(m.id); if (d) toast(`"${d.name}" criada.`); } },
                          { sep: true },
                          { label: 'Excluir', icon: 'trash', danger: true, onSelect: () => deleteMusic(m) },
                        ]}><Icon name="more" size={18} /></MenuButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty"><span className="empty-ico"><Icon name="music" size={18} /></span><strong>Nenhuma música ainda</strong>Importe uma música acima para começar.</div>
        )}
      </section>
    </div>
  );
}
