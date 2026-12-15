import { useSyncExternalStore } from 'react';

export type Route =
  | { page: 'home' }
  | { page: 'projects' }
  | { page: 'library' }
  | { page: 'editor'; id: string };

function parse(): Route {
  const h = location.hash.replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  if (a === 'projetos') return { page: 'projects' };
  if (a === 'biblioteca') return { page: 'library' };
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
    case 'editor': return '#/editor/' + encodeURIComponent(r.id);
    default: return '#/';
  }
}

export function go(r: Route) { location.hash = href(r); }
