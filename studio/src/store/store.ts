import { useSyncExternalStore } from 'react';
import type { AudioItem, HistoryItem, Prefs, Project, TuneSettings, UserPreset } from '../lib/types';
import { uid } from '../lib/util';
import { blobs } from './idb';

const KEY_DATA = 'voztune.v2.data';
const KEY_PREFS = 'voztune.v2.prefs';
const KEY_OLD_PRESETS = 'voztune.presets.v1';

export interface Data {
  projects: Project[];
  audio: AudioItem[];
  history: HistoryItem[];
  userPresets: UserPreset[];
}

export const DEFAULT_PREFS: Prefs = {
  userName: 'Convidado',
  deviceId: '',
  monitor: false,
  inputGain: 0,
  volume: 0,
  defaultPreset: 'natural',
  exportFormat: 'wav',
  reverbTail: true,
  showInfo: true,
  followPlayhead: true,
  theme: 'dark',
  callDeviceId: '',
};

export function defaultTune(): TuneSettings {
  return { ...DEFAULT_SETTINGS, flex: 0, key: 9, scale: 'minor', customNotes: null, bpm: 140, voiceRange: 'grave' };
}

/** Configuração inicial a partir de um preset (de fábrica ou do usuário). */
export function presetToSettings(presetId: string, base: TuneSettings): TuneSettings {
  const keep = { key: base.key, scale: base.scale, customNotes: base.customNotes, bpm: base.bpm, voiceRange: base.voiceRange };
  const f = FACTORY_PRESETS.find((p) => p.id === presetId);
  if (f) return { ...defaultTune(), ...presetSettings(f), flex: 0, ...keep };
  const u = state.data.userPresets.find((p) => p.id === presetId);
  if (u) return { ...defaultTune(), ...u.settings, ...keep };
  return { ...base };
}

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : fallback;
  } catch { return fallback; }
}

function initialData(): Data {
  const d = load<Partial<Data>>(KEY_DATA, {});
  const data: Data = {
    projects: Array.isArray(d.projects) ? d.projects : [],
    audio: Array.isArray(d.audio) ? d.audio : [],
    history: Array.isArray(d.history) ? d.history : [],
    userPresets: Array.isArray(d.userPresets) ? d.userPresets : [],
  };
  // Presets salvos na versão anterior do site
  if (!d.userPresets) {
    const old = load<Record<string, Partial<EngineSettings>>>(KEY_OLD_PRESETS, {});
    for (const [name, settings] of Object.entries(old)) {
      if (settings && typeof settings === 'object') data.userPresets.push({ id: 'u_' + uid(), name, settings, createdAt: Date.now() });
    }
  }
  // Projetos salvos antes de existir um controle novo recebem o valor padrão
  for (const p of data.projects) {
    p.settings = { ...defaultTune(), ...p.settings };
    // o talkbox saiu (virou o harmonizador): apaga os ajustes antigos dele
    delete (p.settings as unknown as Record<string, unknown>).talk;
    delete (p.settings as unknown as Record<string, unknown>).talkHarm;
  }
  return data;
}

/** Projeto salvo pelo usuário (rascunhos não aparecem nas listas). */
export const isSaved = (p: Project) => p.saved !== false;

interface State { data: Data; prefs: Prefs }
let state: State = { data: initialData(), prefs: { ...DEFAULT_PREFS, ...load<Partial<Prefs>>(KEY_PREFS, {}) } };
const listeners = new Set<() => void>();
let saveTimer = 0;

function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  try {
    localStorage.setItem(KEY_DATA, JSON.stringify(state.data));
    localStorage.setItem(KEY_PREFS, JSON.stringify(state.prefs));
  } catch { /* sem espaço: segue só em memória */ }
}
window.addEventListener('pagehide', () => { if (saveTimer) saveNow(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) saveNow(); });

function commit(next: Partial<State>) {
  state = { ...state, ...next };
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveNow, 250);
  listeners.forEach((l) => l());
}
const setData = (fn: (d: Data) => Partial<Data>) => commit({ data: { ...state.data, ...fn(state.data) } });

export const getState = () => state;
export function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => sel(state),
  );
}

// ------------------------------------------------------------------ ações
export const actions = {
  setPrefs(p: Partial<Prefs>) { commit({ prefs: { ...state.prefs, ...p } }); },

  async addAudio(blob: Blob, meta: Omit<AudioItem, 'id' | 'createdAt' | 'size' | 'mime'>): Promise<AudioItem> {
    const item: AudioItem = { ...meta, id: 'a_' + uid(), createdAt: Date.now(), size: blob.size, mime: blob.type || 'audio/*' };
    await blobs.put(item.id, blob);
    setData((d) => ({ audio: [item, ...d.audio] }));
    return item;
  },
  renameAudio(id: string, name: string) {
    setData((d) => ({ audio: d.audio.map((a) => (a.id === id ? { ...a, name } : a)) }));
  },
  async deleteAudio(id: string) {
    await blobs.del(id).catch(() => undefined);
    setData((d) => ({
      audio: d.audio.filter((a) => a.id !== id),
      projects: d.projects.map((p) => (p.audioId === id ? { ...p, audioId: null } : p.beatId === id ? { ...p, beatId: null } : p)),
    }));
  },

  createProject(name: string, audioId: string | null): Project {
    const presetId = state.prefs.defaultPreset;
    const now = Date.now();
    const p: Project = {
      id: 'p_' + uid(), name, createdAt: now, updatedAt: now, audioId,
      preset: presetId, settings: presetToSettings(presetId, defaultTune()), autotuneOn: true, fxOn: true,
      saved: false,
    };
    setData((d) => ({ projects: [p, ...d.projects] }));
    return p;
  },
  updateProject(id: string, patch: Partial<Project>) {
    setData((d) => ({ projects: d.projects.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p)) }));
  },
  touchProject(id: string) { actions.updateProject(id, {}); },
  duplicateProject(id: string): Project | null {
    const src = state.data.projects.find((p) => p.id === id);
    if (!src) return null;
    const now = Date.now();
    const p: Project = { ...src, id: 'p_' + uid(), name: src.name + ' (cópia)', createdAt: now, updatedAt: now, settings: { ...src.settings }, saved: true };
    setData((d) => ({ projects: [p, ...d.projects] }));
    return p;
  },
  deleteProject(id: string) {
    setData((d) => ({ projects: d.projects.filter((p) => p.id !== id) }));
  },
  saveProject(id: string, name?: string) {
    actions.updateProject(id, name ? { saved: true, name } : { saved: true });
  },
  /**
   * Apaga um rascunho e o áudio que só ele usava (gravação ou arquivo importado).
   * Beats e a voz de exemplo ficam na Biblioteca.
   */
  async discardDraft(id: string) {
    const p = state.data.projects.find((x) => x.id === id);
    if (!p || isSaved(p)) return;
    const rest = state.data.projects.filter((x) => x.id !== id);
    const orphan = (aid: string | null | undefined) => {
      if (!aid || rest.some((x) => x.audioId === aid || x.beatId === aid)) return null;
      const a = state.data.audio.find((x) => x.id === aid);
      return a && (a.kind === 'take' || a.kind === 'import') ? a.id : null;
    };
    const drop = orphan(p.audioId);
    setData((d) => ({ projects: d.projects.filter((x) => x.id !== id), audio: drop ? d.audio.filter((a) => a.id !== drop) : d.audio }));
    if (drop) await blobs.del(drop).catch(() => undefined);
  },

  async addHistory(blob: Blob, item: Omit<HistoryItem, 'id' | 'blobId' | 'size' | 'createdAt'>) {
    const id = 'h_' + uid();
    const blobId = 'x_' + uid();
    await blobs.put(blobId, blob);
    const h: HistoryItem = { ...item, id, blobId, size: blob.size, createdAt: Date.now() };
    setData((d) => ({ history: [h, ...d.history].slice(0, 200) }));
    return h;
  },
  async deleteHistory(id: string) {
    const h = state.data.history.find((x) => x.id === id);
    if (h) await blobs.del(h.blobId).catch(() => undefined);
    setData((d) => ({ history: d.history.filter((x) => x.id !== id) }));
  },

  saveUserPreset(name: string, s: TuneSettings): UserPreset {
    const { key: _k, scale: _s, customNotes: _c, bpm: _b, ...settings } = s;
    const existing = state.data.userPresets.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const preset: UserPreset = { id: existing ? existing.id : 'u_' + uid(), name, settings, createdAt: Date.now() };
    setData((d) => ({ userPresets: [preset, ...d.userPresets.filter((p) => p.id !== preset.id)] }));
    return preset;
  },
  deleteUserPreset(id: string) {
    setData((d) => ({ userPresets: d.userPresets.filter((p) => p.id !== id) }));
  },

  async clearAll() {
    await blobs.clear().catch(() => undefined);
    commit({ data: { projects: [], audio: [], history: [], userPresets: [] }, prefs: { ...DEFAULT_PREFS } });
    saveNow();
  },
};

export function presetName(id: string): string {
  if (!id) return 'Personalizado';
  const f = FACTORY_PRESETS.find((p) => p.id === id);
  if (f) return f.name;
  const u = state.data.userPresets.find((p) => p.id === id);
  return u ? u.name : 'Personalizado';
}

// Rascunhos de visitas anteriores (o site foi fechado sem salvar) são descartados.
// O que está aberto agora no editor fica (a página pode ter sido só recarregada).
{
  const m = location.hash.match(/^#\/editor\/([^/?]+)/);
  const open = m ? decodeURIComponent(m[1]) : '';
  for (const p of [...state.data.projects]) if (!isSaved(p) && p.id !== open) void actions.discardDraft(p.id);
}
