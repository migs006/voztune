import { useSyncExternalStore } from 'react';
import { Icon } from './Icon';

type Kind = 'ok' | 'error' | 'info';
interface T { id: number; msg: string; kind: Kind; leaving?: boolean }
let list: T[] = [];
let seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

export function toast(msg: string, kind: Kind = 'ok', ms = 4200) {
  const id = ++seq;
  list = [...list.slice(-3), { id, msg, kind }];
  emit();
  setTimeout(() => dismiss(id), ms);
}
/** Sai com animação e só depois some da lista. */
function dismiss(id: number) {
  if (!list.some((t) => t.id === id && !t.leaving)) return;
  list = list.map((t) => (t.id === id ? { ...t, leaving: true } : t));
  emit();
  setTimeout(() => { list = list.filter((t) => t.id !== id); emit(); }, 200);
}

export function Toasts() {
  const items = useSyncExternalStore((l) => { subs.add(l); return () => subs.delete(l); }, () => list);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={'toast ' + t.kind + (t.leaving ? ' leaving' : '')}>
          <span className="toast-ico"><Icon name={t.kind === 'ok' ? 'check' : t.kind === 'error' ? 'close' : 'info'} size={13} stroke={2} /></span>
          <p>{t.msg}</p>
          <button type="button" className="icon-btn sm" aria-label="Fechar aviso" onClick={() => dismiss(t.id)}><Icon name="close" size={14} /></button>
        </div>
      ))}
    </div>
  );
}
