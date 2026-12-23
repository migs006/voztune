import { useEffect, useMemo, useRef, useState } from 'react';
import { MenuButton, MiniWave, Seg } from '../components/Controls';
import { confirmDialog, promptDialog } from '../components/Dialogs';
import { Icon } from '../components/Icon';
import { toast } from '../components/Toasts';
import { Pill } from '../lib/motion';
import { ACCEPT, audioBlob, forget, importFile } from '../lib/media';
import type { AudioItem, AudioKind } from '../lib/types';
import { setUI, startFromAudio, startMusicFromAudio } from '../lib/ui';
import { downloadBlob, fmtAgo, fmtBytes, fmtClock, safeFileName } from '../lib/util';
import { actions, useStore } from '../store/store';
import { HistoryList, PreviewButton } from './shared';

const KIND: Record<AudioKind, string> = { import: 'Importado', take: 'Gravação', demo: 'Exemplo', beat: 'Beat', music: 'Música', sound: 'Som' };
type Filter = 'all' | AudioKind;

export function Library() {
  const audio = useStore((s) => s.data.audio);
  const projects = useStore((s) => s.data.projects);
  const history = useStore((s) => s.data.history);
  const music = useStore((s) => s.data.music);
  const [tab, setTab] = useState<'audio' | 'exports'>(location.hash.includes('exportacoes') ? 'exports' : 'audio');
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const h = () => setTab(location.hash.includes('exportacoes') ? 'exports' : 'audio');
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);

  const list = useMemo(() => (filter === 'all' ? audio : audio.filter((a) => a.kind === filter)), [audio, filter]);
  const total = audio.reduce((n, a) => n + a.size, 0);

  const importMany = async (files: FileList) => {
    setBusy(true);
    let ok = 0;
    for (const f of Array.from(files)) {
      try { await importFile(f); ok++; } catch (e) { toast((e as Error).message, 'error', 6000); }
    }
    setBusy(false);
    if (ok) toast(ok === 1 ? 'Áudio adicionado à biblioteca.' : `${ok} áudios adicionados.`);
  };

  const usage = (a: AudioItem) => ({
    projects: projects.filter((p) => p.audioId === a.id || p.beatId === a.id).length,
    music: music.filter((m) => m.audioId === a.id).length,
  });
  const usageText = (u: { projects: number; music: number }) => [
    u.projects ? `${u.projects} ${u.projects === 1 ? 'projeto' : 'projetos'}` : '',
    u.music ? `${u.music} ${u.music === 1 ? 'música' : 'músicas'} da seção Música` : '',
  ].filter(Boolean).join(' e ');

  const remove = async (a: AudioItem) => {
    const u = usage(a);
    const n = u.projects + u.music;
    const msg = n
      ? `"${a.name}" é usado em ${usageText(u)}. ${n === 1 ? 'Ele vai' : 'Eles vão'} ficar sem ${a.kind === 'beat' ? 'o beat' : 'áudio'}.`
      : `"${a.name}" será apagado deste navegador.`;
    if (await confirmDialog('Excluir áudio?', msg, 'Excluir', true)) {
      await actions.deleteAudio(a.id);
      forget(a.id);
      toast('Áudio excluído.');
    }
  };

  const download = async (a: AudioItem) => {
    const b = await audioBlob(a.id);
    if (!b) { toast('Arquivo não encontrado.', 'error'); return; }
    const ext = b.type.includes('wav') ? 'wav' : b.type.includes('mpeg') ? 'mp3' : (b.type.split('/')[1] || 'audio').replace(/^x-/, '');
    downloadBlob(b, safeFileName(a.name) + '.' + ext);
  };

  return (
    <div className="page">
      <header className="page-head">
        <div className="grow">
          <h1>Biblioteca</h1>
          <p>Os áudios que você importou ou gravou, e tudo o que já foi exportado.</p>
        </div>
        <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <span className="spinner" /> : <Icon name="upload" size={16} />} Importar áudio
        </button>
        <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files?.length) importMany(e.target.files); e.target.value = ''; }} />
      </header>

      <div className="tabs" role="tablist">
        <button role="tab" type="button" aria-selected={tab === 'audio'} className="tab" onClick={() => setTab('audio')}>
          Áudios <span className="mono dim">{audio.length}</span>
        </button>
        <button role="tab" type="button" aria-selected={tab === 'exports'} className="tab" onClick={() => setTab('exports')}>
          Exportações <span className="mono dim">{history.length}</span>
        </button>
        <Pill active='[aria-selected="true"]' value={tab} />
      </div>

      {tab === 'audio' ? (
        <section className="section">
          <div className="toolbar">
            <Seg<Filter> label="Filtrar por tipo" value={filter} onChange={setFilter} options={[
              { value: 'all', label: 'Todos' }, { value: 'import', label: 'Importados' }, { value: 'take', label: 'Gravações' }, { value: 'beat', label: 'Beats' }, { value: 'music', label: 'Músicas' }, { value: 'sound', label: 'Sons' }, { value: 'demo', label: 'Exemplo' },
            ]} />
            <span className="dim mono" style={{ marginLeft: 'auto', fontSize: 12 }}>{fmtBytes(total)}</span>
          </div>
          {list.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Áudio</th><th className="hide-sm">Tipo</th><th className="num">Duração</th><th className="num hide-sm">Tamanho</th><th className="num hide-md">Adicionado</th><th className="act"><span className="sr-only">Ações</span></th></tr></thead>
                <tbody>
                  {list.map((a) => {
                    const u = usage(a);
                    const used = u.projects + u.music;
                    return (
                      <tr key={a.id}>
                        <td>
                          <div className="cell-main">
                            <PreviewButton id={a.id} name={a.name} />
                            <MiniWave peaks={a.peaks} width={72} height={30} />
                            <div style={{ display: 'grid', minWidth: 0 }}>
                              <span className="cell-title">{a.name}</span>
                              <span className="cell-sub">{used ? `Em ${usageText(u)}` : 'Sem projeto'} · <span className="mono">{(a.sampleRate / 1000).toFixed(1).replace('.', ',')} kHz</span></span>
                            </div>
                          </div>
                        </td>
                        <td className="hide-sm"><span className="tag">{KIND[a.kind]}</span></td>
                        <td className="num">{fmtClock(a.duration)}</td>
                        <td className="num hide-sm">{fmtBytes(a.size)}</td>
                        <td className="num hide-md">{fmtAgo(a.createdAt)}</td>
                        <td className="act">
                          <div style={{ display: 'flex', gap: 2, justifyContent: 'flex-end' }}>
                            {a.kind === 'music'
                              ? <button type="button" className="btn btn-sm hide-sm" onClick={() => startMusicFromAudio(a.id)}>Abrir na Música</button>
                              : <button type="button" className="btn btn-sm hide-sm" onClick={() => startFromAudio(a.id)}>Abrir no editor</button>}
                            <MenuButton className="icon-btn" label={`Ações de ${a.name}`} items={[
                              { label: 'Novo projeto com este áudio', icon: 'plus', onSelect: () => startFromAudio(a.id) },
                              { label: 'Modificar música', icon: 'music', onSelect: () => startMusicFromAudio(a.id) },
                              { label: 'Renomear', icon: 'edit', onSelect: async () => { const n = await promptDialog('Renomear áudio', 'Nome', a.name); if (n) actions.renameAudio(a.id, n); } },
                              { label: 'Baixar original', icon: 'download', onSelect: () => download(a) },
                              { sep: true },
                              { label: 'Excluir', icon: 'trash', danger: true, onSelect: () => remove(a) },
                            ]}><Icon name="more" size={18} /></MenuButton>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              <span className="empty-ico"><Icon name="library" size={18} /></span>
              <strong>{audio.length ? 'Nenhum áudio deste tipo' : 'Biblioteca vazia'}</strong>
              {audio.length ? 'Troque o filtro acima.' : 'Importe vocais aqui ou crie um projeto: o áudio dele aparece nesta lista. As músicas da seção Música também ficam aqui.'}
              {!audio.length && <button type="button" className="btn btn-sm" onClick={() => setUI({ newProject: true })}><Icon name="plus" size={14} /> Novo projeto</button>}
            </div>
          )}
        </section>
      ) : (
        <section className="section">
          {history.length ? <HistoryList items={history} /> : (
            <div className="empty"><span className="empty-ico"><Icon name="download" size={18} /></span><strong>Nenhuma exportação</strong>Exporte um vocal no editor (botão Exportar) e ele aparece aqui.</div>
          )}
        </section>
      )}
    </div>
  );
}
