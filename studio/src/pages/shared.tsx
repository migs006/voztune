import { useEffect, useRef, useState } from 'react';
import { MenuButton, MiniWave } from '../components/Controls';
import { confirmDialog, promptDialog } from '../components/Dialogs';
import { Icon, SwapIcon } from '../components/Icon';
import { toast } from '../components/Toasts';
import { audioBlob } from '../lib/media';
import { go } from '../lib/router';
import type { HistoryItem, Project } from '../lib/types';
import { downloadBlob, fmtAgo, fmtBytes, fmtClock } from '../lib/util';
import { blobs } from '../store/idb';
import { actions, presetName, useStore } from '../store/store';

export function keyLabel(p: Project): string {
  const s = p.settings;
  if (s.scale === 'chromatic') return 'Cromática';
  if (s.scale === 'custom') return 'Personalizada';
  const sc = s.scale === 'major' ? 'maior' : s.scale === 'minor' ? 'menor' : (SCALES[s.scale]?.label || '').toLowerCase();
  return `${NOTE_NAMES[s.key]} ${sc}`;
}

export async function renameProject(p: Project) {
  const name = await promptDialog('Renomear projeto', 'Nome do projeto', p.name);
  if (name && name !== p.name) actions.updateProject(p.id, { name });
}

export async function deleteProject(p: Project) {
  if (await confirmDialog('Excluir projeto?', `"${p.name}" será excluído. O áudio continua na Biblioteca.`, 'Excluir', true)) {
    actions.deleteProject(p.id);
    toast('Projeto excluído.');
  }
}

export function ProjectTable({ projects, compact }: { projects: Project[]; compact?: boolean }) {
  const audio = useStore((s) => s.data.audio);
  const byId = new Map(audio.map((a) => [a.id, a]));
  return (
    <div className="table-wrap">
      <table className="table projects-table">
        <thead>
          <tr>
            <th>Projeto</th>
            <th className="hide-sm">Tom</th>
            {!compact && <th className="hide-md">Preset</th>}
            <th className="num">Duração</th>
            <th className="num hide-sm">Editado</th>
            <th className="act"><span className="sr-only">Ações</span></th>
          </tr>
        </thead>
        <tbody>
          {projects.map((p) => {
            const a = p.audioId ? byId.get(p.audioId) : undefined;
            return (
              <tr key={p.id} className="clickable" onClick={() => go({ page: 'editor', id: p.id })}>
                <td>
                  <div className="cell-main">
                    {a ? <MiniWave peaks={a.peaks} width={64} height={30} /> : <span className="wave-empty"><Icon name="mic" size={14} /></span>}
                    <div style={{ display: 'grid', minWidth: 0 }}>
                      <a className="cell-title row-link" href={'#/editor/' + encodeURIComponent(p.id)} onClick={(e) => e.stopPropagation()}>{p.name}</a>
                      <span className="cell-sub">{a ? a.name : 'Sem áudio: grave pelo microfone'}</span>
                    </div>
                  </div>
                </td>
                <td className="hide-sm"><span className="muted">{keyLabel(p)}</span></td>
                {!compact && <td className="hide-md"><span className="tag">{presetName(p.preset)}</span></td>}
                <td className="num">{a ? fmtClock(a.duration) : '–'}</td>
                <td className="num hide-sm">{fmtAgo(p.updatedAt)}</td>
                <td className="act" onClick={(e) => e.stopPropagation()}>
                  <MenuButton className="icon-btn" label={`Ações de ${p.name}`} items={[
                    { label: 'Abrir no editor', icon: 'sliders', onSelect: () => go({ page: 'editor', id: p.id }) },
                    { label: 'Renomear', icon: 'edit', onSelect: () => renameProject(p) },
                    { label: 'Duplicar', icon: 'copy', onSelect: () => { const d = actions.duplicateProject(p.id); if (d) toast(`"${d.name}" criado.`); } },
                    { sep: true },
                    { label: 'Excluir', icon: 'trash', danger: true, onSelect: () => deleteProject(p) },
                  ]}>
                    <Icon name="more" size={18} />
                  </MenuButton>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export async function downloadHistory(h: HistoryItem) {
  const b = await blobs.get(h.blobId);
  if (!b) { toast('Este arquivo não está mais salvo no navegador.', 'error'); return; }
  downloadBlob(b, h.fileName);
}

export function HistoryList({ items, limit }: { items: HistoryItem[]; limit?: number }) {
  const list = limit ? items.slice(0, limit) : items;
  return (
    <ul className="history">
      {list.map((h) => (
        <li key={h.id} className="history-item">
          <span className={'fmt fmt-' + h.format}>{h.format.toUpperCase()}</span>
          <div className="history-text">
            <span className="cell-title">{h.fileName}</span>
            <span className="cell-sub">
              {h.preset} · <span className="mono">{fmtClock(h.duration)}</span> · <span className="mono">{fmtBytes(h.size)}</span> · {fmtAgo(h.createdAt)}
            </span>
          </div>
          <button type="button" className="icon-btn" title="Baixar de novo" aria-label={`Baixar ${h.fileName}`} onClick={() => downloadHistory(h)}>
            <Icon name="download" size={17} />
          </button>
          <MenuButton className="icon-btn" label={`Mais ações para ${h.fileName}`} items={[
            { label: 'Abrir projeto', icon: 'sliders', onSelect: () => go(h.projectId.startsWith('m_') ? { page: 'musicEditor', id: h.projectId } : { page: 'editor', id: h.projectId }) },
            { label: 'Remover do histórico', icon: 'trash', danger: true, onSelect: () => actions.deleteHistory(h.id) },
          ]}>
            <Icon name="more" size={18} />
          </MenuButton>
        </li>
      ))}
    </ul>
  );
}

/** Pré-escuta de um áudio da biblioteca (um de cada vez). */
let currentAudio: HTMLAudioElement | null = null;
let currentStop: (() => void) | null = null;
export function PreviewButton({ id, name }: { id: string; name: string }) {
  const [state, setState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const urlRef = useRef<string | null>(null);
  useEffect(() => () => { if (urlRef.current) { currentAudio?.pause(); URL.revokeObjectURL(urlRef.current); } }, []);
  const stop = () => { currentAudio?.pause(); currentAudio = null; currentStop = null; setState('idle'); };
  const play = async () => {
    if (state === 'playing') { stop(); return; }
    currentStop?.();
    setState('loading');
    const b = await audioBlob(id);
    if (!b) { setState('idle'); toast('Áudio não encontrado no navegador.', 'error'); return; }
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = URL.createObjectURL(b);
    const el = new Audio(urlRef.current);
    el.onended = stop;
    currentAudio = el;
    currentStop = stop;
    try { await el.play(); setState('playing'); } catch { setState('idle'); }
  };
  return (
    <button type="button" className={'play-chip' + (state === 'playing' ? ' on' : '')} onClick={(e) => { e.stopPropagation(); play(); }}
      aria-label={(state === 'playing' ? 'Parar ' : 'Ouvir ') + name}>
      {state === 'loading' ? <span className="spinner" /> : <SwapIcon on={state === 'playing'} a="play" b="stop" size={13} />}
    </button>
  );
}
