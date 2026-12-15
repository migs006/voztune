import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/base.css';
import './styles/controls.css';
import './styles/layout.css';
import './styles/pages.css';
import './styles/editor.css';

import { engine } from './engine/engine';
import { getState } from './store/store';

// usado pelos testes automáticos (tests/e2e.cjs)
(window as unknown as { __voztune: unknown }).__voztune = { engine, getState };

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
