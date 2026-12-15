import { useState, useSyncExternalStore } from 'react';
import { Modal } from './Controls';

/* Confirmação e entrada de texto como diálogos da própria interface. */
type Req =
  | { kind: 'confirm'; title: string; body: string; ok: string; danger?: boolean; resolve: (v: boolean) => void }
  | { kind: 'prompt'; title: string; label: string; value: string; ok: string; resolve: (v: string | null) => void };

let current: Req | null = null;
const subs = new Set<() => void>();
const set = (r: Req | null) => { current = r; subs.forEach((s) => s()); };

export function confirmDialog(title: string, body: string, ok = 'Confirmar', danger = false): Promise<boolean> {
  return new Promise((resolve) => set({ kind: 'confirm', title, body, ok, danger, resolve }));
}
export function promptDialog(title: string, label: string, value = '', ok = 'Salvar'): Promise<string | null> {
  return new Promise((resolve) => set({ kind: 'prompt', title, label, value, ok, resolve }));
}

function PromptBody({ req }: { req: Extract<Req, { kind: 'prompt' }> }) {
  const [v, setV] = useState(req.value);
  const done = (val: string | null) => { set(null); req.resolve(val); };
  return (
    <Modal title={req.title} onClose={() => done(null)}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={() => done(null)}>Cancelar</button>
        <button type="button" className="btn btn-primary" disabled={!v.trim()} onClick={() => done(v.trim())}>{req.ok}</button>
      </>}>
      <form className="field" onSubmit={(e) => { e.preventDefault(); if (v.trim()) done(v.trim()); }}>
        <label htmlFor="prompt-input">{req.label}</label>
        <input id="prompt-input" className="input" value={v} maxLength={80} onChange={(e) => setV(e.target.value)}
          onFocus={(e) => e.target.select()} data-autofocus />
      </form>
    </Modal>
  );
}

export function Dialogs() {
  const req = useSyncExternalStore((l) => { subs.add(l); return () => subs.delete(l); }, () => current);
  if (!req) return null;
  if (req.kind === 'prompt') return <PromptBody key={req.title + req.value} req={req} />;
  const done = (v: boolean) => { set(null); req.resolve(v); };
  return (
    <Modal title={req.title} onClose={() => done(false)}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={() => done(false)}>Cancelar</button>
        <button type="button" className={req.danger ? 'btn btn-danger' : 'btn btn-primary'} onClick={() => done(true)} data-autofocus>{req.ok}</button>
      </>}>
      <p className="muted" style={{ lineHeight: 1.6 }}>{req.body}</p>
    </Modal>
  );
}
