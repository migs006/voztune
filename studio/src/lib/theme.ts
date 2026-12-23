/*
 * Tema claro/escuro. As cores ficam em variáveis CSS (styles/base.css); o que é
 * desenhado em canvas lê essas variáveis com cssVar() e redesenha quando o tema muda.
 */
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

export type ThemePref = 'dark' | 'light' | 'system';
export type Theme = 'dark' | 'light';

const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
let pref: ThemePref = 'dark';
let current: Theme = 'dark';
let applied = false;
let fadeTimer = 0;
let revealing = false;
let reveals = 0;
const listeners = new Set<() => void>();

function resolve(p: ThemePref): Theme {
  if (p === 'system') return media?.matches ? 'light' : 'dark';
  return p;
}

function apply() {
  const t = resolve(pref);
  const root = document.documentElement;
  // na primeira aplicação (abrir o site) não anima; nas trocas, as cores mudam suavemente
  if (applied && !revealing && root.dataset.theme !== t) {
    root.classList.add('theme-fade');
    clearTimeout(fadeTimer);
    fadeTimer = window.setTimeout(() => root.classList.remove('theme-fade'), 350);
  }
  applied = true;
  root.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'light' ? '#f3f3f1' : '#0c0c0c');
  if (t !== current) { current = t; listeners.forEach((l) => l()); }
}

export function setThemePref(p: ThemePref) { pref = p; apply(); }

/** Troca o tema abrindo um círculo a partir do botão. Sem suporte (ou com menos movimento), as cores só se misturam. */
export function revealTheme(from: HTMLElement, change: () => void) {
  if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { change(); return; }
  const r = from.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = document.documentElement;
  const n = ++reveals; // clicando rápido, só a última animação limpa a classe
  root.classList.add('theme-reveal');
  const vt = document.startViewTransition(() => { revealing = true; try { flushSync(change); } finally { revealing = false; } });
  vt.ready.then(() => root.animate(
    { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
    { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
  )).catch(() => undefined);
  vt.finished.catch(() => undefined).then(() => { if (n === reveals) root.classList.remove('theme-reveal'); });
}

media?.addEventListener?.('change', () => { if (pref === 'system') apply(); });

export function useTheme(): Theme {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => current);
}

/** Valor atual de uma variável CSS do tema (ex.: cssVar('--accent')). */
export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
