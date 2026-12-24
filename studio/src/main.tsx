import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/base.css';
import './styles/controls.css';
import './styles/layout.css';
import './styles/pages.css';
import './styles/editor.css';
import './styles/music.css';
import './styles/dj.css';

import { stems } from './dj/stems';
import { dj } from './dj/dj';
import { engine } from './engine/engine';
import { musicPlayer } from './engine/music';
import { actions, checkStorage, flushSave, getSaveStatus, getState, storageReady, subscribe } from './store/store';
import { blobs } from './store/idb';
import { cacheInfo } from './lib/media';
import { setThemePref } from './lib/theme';

// tema: aplica já (index.html também aplica antes do primeiro desenho) e acompanha as preferências
setThemePref(getState().prefs.theme);
subscribe(() => setThemePref(getState().prefs.theme));

// usado pelos testes automáticos (tests/e2e.cjs)
(window as unknown as { __youtune: unknown }).__youtune = { engine, musicPlayer, dj, stems, getState, actions, checkStorage, flushSave, getSaveStatus, storageReady, blobs, cacheInfo };

// cópia antiga do motor em cache (o navegador não pegou os js/*.js novos): pede para recarregar
if (typeof (DEFAULT_SETTINGS as unknown as Record<string, unknown>).vibDepth !== 'number') {
  const r = sessionStorage.getItem('youtune.reloaded');
  if (!r) { sessionStorage.setItem('youtune.reloaded', '1'); location.reload(); }
} else sessionStorage.removeItem('youtune.reloaded');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
