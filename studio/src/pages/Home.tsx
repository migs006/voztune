import { useMemo } from 'react';
import { Dropzone } from '../components/Dropzone';
import { Icon } from '../components/Icon';
import { href } from '../lib/router';
import { greeting } from '../lib/util';
import { isSaved, useStore } from '../store/store';
import { HistoryList, ProjectTable } from './shared';

export function Home() {
  const name = useStore((s) => s.prefs.userName);
  const all = useStore((s) => s.data.projects);
  const projects = useMemo(() => all.filter(isSaved), [all]);
  const history = useStore((s) => s.data.history);
  const recent = [...projects].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);
  const week = history.filter((h) => Date.now() - h.createdAt < 7 * 864e5).length;
  const first = name.split(' ')[0];

  return (
    <div className="page home">
      <header className="home-head">
        <div>
          <p className="hello">{greeting()}, {first}</p>
          <h1>Afine um vocal novo</h1>
        </div>
        <p className="home-stats">
          <span><b className="mono">{projects.length}</b> {projects.length === 1 ? 'projeto' : 'projetos'}</span>
          <span><b className="mono">{week}</b> {week === 1 ? 'exportação' : 'exportações'} nos últimos 7 dias</span>
        </p>
      </header>

      <Dropzone />

      <div className="home-cols">
        <section className="section" aria-labelledby="h-recent">
          <div className="section-head">
            <h2 id="h-recent">Projetos recentes</h2>
            {projects.length > 5 && <a className="btn btn-ghost btn-sm" href={href({ page: 'projects' })}>Ver todos <Icon name="chevronRight" size={14} /></a>}
          </div>
          {recent.length ? <ProjectTable projects={recent} compact /> : (
            <div className="empty">
              <span className="empty-ico"><Icon name="wave" size={18} /></span>
              <strong>Nenhum projeto ainda</strong>
              Importe um áudio acima ou use a voz de exemplo para ver o Auto-Tune funcionando em poucos segundos.
            </div>
          )}
        </section>

        <section className="section" aria-labelledby="h-hist">
          <div className="section-head">
            <h2 id="h-hist">Arquivos processados</h2>
            {history.length > 6 && <a className="btn btn-ghost btn-sm" href={href({ page: 'library' }) + '/exportacoes'}>Ver todos <Icon name="chevronRight" size={14} /></a>}
          </div>
          {history.length ? <HistoryList items={history} limit={6} /> : (
            <div className="empty">
              <span className="empty-ico"><Icon name="download" size={18} /></span>
              <strong>Nada exportado ainda</strong>
              Quando você exportar um vocal afinado em WAV ou MP3, ele aparece aqui para baixar de novo.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
