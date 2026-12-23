import { href, useRoute } from '../lib/router';
import { setUI } from '../lib/ui';
import { cx, initials } from '../lib/util';
import { Pill } from '../lib/motion';
import { revealTheme, useTheme } from '../lib/theme';
import { actions, isSaved, useStore } from '../store/store';
import { Icon, Logo, SwapIcon, type IconName } from './Icon';

type NavPage = 'home' | 'synths' | 'music' | 'dj' | 'projects' | 'library';
interface NavItem { page: NavPage; label: string; icon: IconName }
/** O que o app faz: uma entrada por função. */
const TOOLS: NavItem[] = [
  { page: 'home', label: 'Auto-Tune', icon: 'mic' },
  { page: 'synths', label: 'Synths', icon: 'keys' },
  { page: 'music', label: 'Modificar música', icon: 'music' },
  { page: 'dj', label: 'Mesa de DJ', icon: 'disc' },
];
/** Onde ficam guardadas as coisas do usuário. */
const FILES: NavItem[] = [
  { page: 'projects', label: 'Meus projetos', icon: 'folder' },
  { page: 'library', label: 'Biblioteca', icon: 'library' },
];

/** Logo com o nome. Na barra lateral e, no celular (onde a barra vira o menu de baixo), no topo das páginas. */
export function Brand({ top }: { top?: boolean }) {
  return (
    <a className={cx('brand', top && 'brand-top')} href="#/" aria-label="YouTune, início">
      <Logo />
      <span className="brand-name">YouTune<span className="brand-sub">Studio</span></span>
    </a>
  );
}

export function Sidebar() {
  const route = useRoute();
  const name = useStore((s) => s.prefs.userName);
  const theme = useTheme();
  const count = useStore((s) => s.data.projects.filter(isSaved).length);
  const musicCount = useStore((s) => s.data.music.length);
  const active = route.page === 'editor' ? 'projects' : route.page === 'musicEditor' ? 'music' : route.page;
  const link = (n: NavItem, tool: boolean) => (
    <a key={n.page} href={href({ page: n.page })} className={cx('nav-item', tool && 'nav-tool', active === n.page && 'active')}
      aria-current={active === n.page ? 'page' : undefined} title={n.label}>
      <Icon name={n.icon} size={18} />
      <span className="nav-text">{n.label}</span>
      {n.page === 'projects' && count > 0 && <span className="nav-count mono">{count}</span>}
      {n.page === 'music' && musicCount > 0 && <span className="nav-count mono">{musicCount}</span>}
    </a>
  );
  return (
    <aside className="sidebar">
      <Brand />

      <button type="button" className="btn btn-primary new-btn" onClick={() => setUI({ newProject: true })} title="Novo projeto">
        <Icon name="plus" size={16} stroke={2} />
        <span className="nav-text">Novo projeto</span>
      </button>

      <nav className="nav" aria-label="Principal">
        {TOOLS.map((n) => link(n, true))}
        <hr className="nav-sep" />
        {FILES.map((n) => link(n, false))}
        <button type="button" className="nav-item" onClick={() => setUI({ settings: true })} title="Configurações">
          <Icon name="settings" size={18} />
          <span className="nav-text">Configurações</span>
        </button>
        <Pill active=".active" value={active} />
      </nav>

      <div className="side-foot">
        <button type="button" className="user" onClick={() => setUI({ settings: true })} title="Perfil e configurações">
          <span className="avatar">{initials(name)}</span>
          <span className="user-text">
            <span className="user-name">{name}</span>
            <span className="user-plan">Neste navegador</span>
          </span>
        </button>
        <button type="button" className="icon-btn theme-btn" onClick={(e) => revealTheme(e.currentTarget, () => actions.setPrefs({ theme: theme === 'light' ? 'dark' : 'light' }))}
          title={theme === 'light' ? 'Mudar para o modo escuro' : 'Mudar para o modo claro'}
          aria-label={theme === 'light' ? 'Mudar para o modo escuro' : 'Mudar para o modo claro'}>
          <SwapIcon on={theme === 'light'} a="sun" b="moon" size={17} />
        </button>
      </div>
    </aside>
  );
}
