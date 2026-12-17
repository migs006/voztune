/*
 * Tema claro/escuro. As cores ficam em variáveis CSS (styles/base.css); o que é
 * desenhado em canvas lê essas variáveis com cssVar() e redesenha quando o tema muda.
 */
import { useSyncExternalStore } from 'react';

export type ThemePref = 'dark' | 'light' | 'system';
export type Theme = 'dark' | 'light';

const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
let pref: ThemePref = 'dark';
let current: Theme = 'dark';
let applied = false;
let fadeTimer = 0;
const listeners = new Set<() => void>();

function resolve(p: ThemePref): Theme {
  if (p === 'system') return media?.matches ? 'light' : 'dark';
  return p;
}

function apply() {
  const t = resolve(pref);
  const root = document.documentElement;
  // na primeira aplicação (abrir o site) não anima; nas trocas, as cores mudam suavemente
  if (applied && root.dataset.theme !== t) {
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

media?.addEventListener?.('change', () => { if (pref === 'system') apply(); });

export function useTheme(): Theme {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => current);
}

/** Valor atual de uma variável CSS do tema (ex.: cssVar('--accent')). */
export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
