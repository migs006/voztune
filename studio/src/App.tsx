import { Dialogs } from './components/Dialogs';
import { NewProjectModal } from './components/NewProject';
import { SettingsModal } from './components/Settings';
import { Brand, Sidebar } from './components/Sidebar';
import { SaveNotice } from './components/SaveNotice';
import { Toasts } from './components/Toasts';
import { useRoute } from './lib/router';
import { useUI } from './lib/ui';
import { Editor } from './editor/Editor';
import { Home } from './pages/Home';
import { Library } from './pages/Library';
import { DjPage } from './dj/DjPage';
import { Music } from './pages/Music';
import { Synths } from './pages/Synths';
import { MusicEditor } from './music/MusicEditor';
import { Projects } from './pages/Projects';

export function App() {
  const route = useRoute();
  const ui = useUI();
  return (
    <div className={'app' + (route.page === 'editor' ? ' in-editor' : '')}>
      {/* a barra lateral fica montada e recolhe no editor (com animação) */}
      <div className="side-wrap"><Sidebar /></div>
      <main className="main" id="main">
        {route.page !== 'editor' && <Brand top />}
        {route.page === 'home' && <Home />}
        {route.page === 'projects' && <Projects />}
        {route.page === 'library' && <Library />}
        {route.page === 'synths' && <Synths />}
        {route.page === 'dj' && <DjPage />}
        {route.page === 'music' && <Music />}
        {route.page === 'musicEditor' && <MusicEditor key={route.id} id={route.id} />}
        {route.page === 'editor' && <Editor key={route.id} id={route.id} />}
      </main>
      {ui.settings && <SettingsModal />}
      {ui.newProject && <NewProjectModal />}
      <Dialogs />
      <SaveNotice />
      <Toasts />
    </div>
  );
}
