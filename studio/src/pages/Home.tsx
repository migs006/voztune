import { useMemo } from 'react';
import { Dropzone } from '../components/Dropzone';
import { Icon } from '../components/Icon';
import { href } from '../lib/router';
import { isSaved, useStore } from '../store/store';
import { HistoryList, ProjectTable } from './shared';

export function Home() {
  const all = useStore((s) => s.data.projects);
  const projects = useMemo(() => all.filter(isSaved), [all]);
  const history = useStore((s) => s.data.history);
  const recent = [...projects].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);

  return (
    <div className="page home">
      <Dropzone />

      <div className="home-cols">
        <section className="section" aria-labelledby="h-recent">
          <div className="section-head">
            <h2 id="h-recent">Projetos recentes</h2>
            {projects.length > 5 && <a className="btn btn-ghost btn-sm" href={href({ page: 'projects' })}>Ver todos <Icon name="chevronRight" size={14} /></a>}
          </div>
          {recent.length ? <ProjectTable projects={recent} compact /> : (
            <div className="empty">
              <strong>Nenhum projeto ainda</strong>
              Toque em "Testar com um exemplo" para ouvir como fica em poucos segundos.
            </div>
          )}
        </section>

        <section className="section" aria-labelledby="h-hist">
          <div className="section-head">
            <h2 id="h-hist">Exportações</h2>
            {history.length > 6 && <a className="btn btn-ghost btn-sm" href={href({ page: 'library' }) + '/exportacoes'}>Ver todos <Icon name="chevronRight" size={14} /></a>}
          </div>
          {history.length ? <HistoryList items={history} limit={6} /> : (
            <div className="empty">
              <strong>Nada exportado ainda</strong>
              Quando você exportar um vocal afinado em WAV ou MP3, ele aparece aqui para baixar de novo.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
