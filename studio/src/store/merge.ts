/*
 * Junção dos dados de duas abas do YouTune abertas ao mesmo tempo. Não depende de qual aba
 * salvou primeiro: cada projeto, áudio, exportação e preset fica com a versão editada por
 * último (updatedAt, ou createdAt para o que não se edita), e cada exclusão deixa uma marca
 * com a hora (`deleted`), para o item apagado numa aba não voltar pela outra. As duas abas
 * chegam sempre ao mesmo resultado, então param de salvar assim que concordam.
 */

export interface Stamped { id: string; createdAt: number; updatedAt?: number }
export type Tombstones = Record<string, number>;

/** Marcas de exclusão mais velhas que isso são esquecidas (nenhuma aba fica tanto tempo sem salvar). */
export const TOMBSTONE_DAYS = 30;

const stamp = (x: Stamped) => Math.max(x.updatedAt || 0, x.createdAt || 0);

/** A versão mais nova de um item; empate com conteúdo diferente decide pelo texto (as duas abas escolhem igual). */
function newer<T extends Stamped>(a: T, b: T): T {
  const sa = stamp(a), sb = stamp(b);
  if (sa !== sb) return sa > sb ? a : b;
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  return ja >= jb ? a : b;
}

/** Ordem padrão das listas: mais novo primeiro (é a ordem em que o app já guarda tudo). */
export function byNewest<T extends Stamped>(a: T, b: T) {
  return b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function mergeList<T extends Stamped>(ours: T[], theirs: T[], deleted: Tombstones): T[] {
  const all = new Map<string, T>();
  for (const x of [...theirs, ...ours]) {
    const y = all.get(x.id);
    all.set(x.id, y ? newer(y, x) : x);
  }
  // apagado depois da última edição: fica apagado
  return [...all.values()].filter((x) => !(deleted[x.id] >= stamp(x))).sort(byNewest);
}

/** Junta as marcas de exclusão (a mais recente de cada id), em ordem fixa de chaves. */
export function mergeTombstones(a: Tombstones, b: Tombstones): Tombstones {
  const out: Tombstones = {};
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) out[k] = Math.max(a[k] || 0, b[k] || 0);
  return out;
}

/** Ids que sumiram de `prev` para `next` ganham marca de exclusão com a hora `now`. */
export function addTombstones<T extends { id: string }>(prev: T[], next: T[], into: Tombstones, now: number): boolean {
  if (prev === next) return false;
  const keep = new Set(next.map((x) => x.id));
  let any = false;
  for (const x of prev) if (!keep.has(x.id)) { into[x.id] = now; any = true; }
  return any;
}

/** Tira as marcas velhas demais. */
export function pruneTombstones(t: Tombstones, now: number): Tombstones {
  const out: Tombstones = {};
  const min = now - TOMBSTONE_DAYS * 864e5;
  for (const k of Object.keys(t).sort()) if (typeof t[k] === 'number' && t[k] >= min) out[k] = t[k];
  return out;
}

/** Preferências (sem hora por chave): o que esta aba mudou desde a base ganha, o resto vem da outra aba. */
export function mergePrefs<P extends object>(base: P, ours: P, theirs: P): P {
  const out = { ...theirs } as Record<string, unknown>;
  const b = base as Record<string, unknown>, o = ours as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!same(o[k], b[k])) out[k] = o[k];
  return out as P;
}

export const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
