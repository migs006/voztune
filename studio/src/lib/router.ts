import { useSyncExternalStore } from 'react';

export type Route =
  | { page: 'home' }
  | { page: 'projects' }
  | { page: 'library' }
  | { page: 'music' }
  | { page: 'musicEditor'; id: string }
  | { page: 'editor'; id: string };

function parse(): Route {
  const h = location.hash.replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  if (a === 'projetos') return { page: 'projects' };
  if (a === 'biblioteca') return { page: 'library' };
  if (a === 'musica') return b ? { page: 'musicEditor', id: decodeURIComponent(b) } : { page: 'music' };
  if (a === 'editor' && b) return { page: 'editor', id: decodeURIComponent(b) };
  return { page: 'home' };
}

let route = parse();
const subs = new Set<() => void>();
window.addEventListener('hashchange', () => { route = parse(); subs.forEach((s) => s()); });

export function useRoute(): Route {
  return useSyncExternalStore((l) => { subs.add(l); return () => subs.delete(l); }, () => route);
}

export function href(r: Route): string {
  switch (r.page) {
    case 'projects': return '#/projetos';
    case 'library': return '#/biblioteca';
    case 'music': return '#/musica';
    case 'musicEditor': return '#/musica/' + encodeURIComponent(r.id);
    case 'editor': return '#/editor/' + encodeURIComponent(r.id);
    default: return '#/';
  }
}

export function go(r: Route) { location.hash = href(r); }
