import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/base.css';
import './styles/controls.css';
import './styles/layout.css';
import './styles/pages.css';
import './styles/editor.css';

import { engine } from './engine/engine';
import { getState, subscribe } from './store/store';
import { setThemePref } from './lib/theme';

// tema: aplica já (index.html também aplica antes do primeiro desenho) e acompanha as preferências
setThemePref(getState().prefs.theme);
subscribe(() => setThemePref(getState().prefs.theme));

// usado pelos testes automáticos (tests/e2e.cjs)
(window as unknown as { __voztune: unknown }).__voztune = { engine, getState };

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
