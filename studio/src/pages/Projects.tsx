import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { setUI } from '../lib/ui';
import { isSaved, useStore } from '../store/store';
import { ProjectTable } from './shared';

type Sort = 'updated' | 'created' | 'name';

export function Projects() {
  const all = useStore((s) => s.data.projects);
  const projects = useMemo(() => all.filter(isSaved), [all]);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('updated');
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const f = t ? projects.filter((p) => p.name.toLowerCase().includes(t)) : projects;
    return [...f].sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name, 'pt-BR') : sort === 'created' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt);
  }, [projects, q, sort]);

  return (
    <div className="page">
      <header className="page-head">
        <div className="grow">
          <h1>Meus projetos</h1>
          <p>Cada projeto guarda um vocal e todos os ajustes de afinação e efeitos dele.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setUI({ newProject: true })}><Icon name="plus" size={16} stroke={2} /> Novo projeto</button>
      </header>

      <section className="section">
        <div className="toolbar">
          <div className="search-wrap">
            <Icon name="search" size={16} />
            <input className="input input-search" type="search" placeholder="Buscar projeto" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar projeto" />
          </div>
          <select className="select" style={{ width: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Ordenar">
            <option value="updated">Editados por último</option>
            <option value="created">Criados por último</option>
            <option value="name">Nome (A–Z)</option>
          </select>
          <span className="dim mono" style={{ marginLeft: 'auto', fontSize: 12 }}>{list.length} de {projects.length}</span>
        </div>
        {list.length ? <ProjectTable projects={list} /> : (
          <div className="empty">
            <span className="empty-ico"><Icon name="folder" size={18} /></span>
            {projects.length ? <><strong>Nada encontrado</strong>Nenhum projeto com "{q}".</> : <>
              <strong>Nenhum projeto ainda</strong>
              Crie o primeiro importando um vocal ou gravando pelo microfone.
              <button type="button" className="btn btn-sm" onClick={() => setUI({ newProject: true })}><Icon name="plus" size={14} /> Novo projeto</button>
            </>}
          </div>
        )}
      </section>
    </div>
  );
}
