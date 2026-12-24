import { useSyncExternalStore } from 'react';
import { MUSIC_DEFAULTS, normalizeMusic } from '../lib/music';
import type { AudioItem, DjTrack, HistoryItem, MusicProject, MusicSettings, Prefs, Project, TuneSettings, UserPreset } from '../lib/types';
import { decodeId, uid } from '../lib/util';
import { blobs } from './idb';
import { addTombstones, mergeList, mergePrefs, mergeTombstones, pruneTombstones, same, type Tombstones } from './merge';

// Os nomes com "voztune" (aqui, em idb.ts e em studio/index.html) são de antes de o app virar YouTune.
// Eles marcam onde estão os projetos de quem já usa: se mudarem, os projetos somem da tela.
const KEY_DATA = 'voztune.v2.data';
const KEY_PREFS = 'voztune.v2.prefs';
const KEY_OLD_PRESETS = 'voztune.presets.v1';
/** Lista de projetos que não deu para ler: passa por aqui a caminho do IndexedDB (setAsideBroken). */
const KEY_BROKEN = 'voztune.v2.quebrado';
const KEY_BROKEN_SEEN = 'voztune.v2.quebrado.visto';

export interface Data {
  projects: Project[];
  audio: AudioItem[];
  history: HistoryItem[];
  userPresets: UserPreset[];
  /** Músicas da seção Música (efeitos na música inteira). */
  music: MusicProject[];
  /** Itens apagados (id → hora), para outra aba aberta não trazê-los de volta (merge.ts). */
  deleted: Tombstones;
}

export const DEFAULT_PREFS: Prefs = {
  userName: 'Convidado',
  deviceId: '',
  monitor: false,
  monitorVol: 0,
  inputGain: 0,
  volume: 0,
  defaultPreset: 'natural',
  exportFormat: 'wav',
  reverbTail: true,
  showInfo: true,
  followPlayhead: true,
  theme: 'dark',
  synthPage: null,
  djSounds: [null, null, null, null],
  djStock: [],
  stems: '',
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
  } catch (e) {
    console.error(`YouTune: dados ilegíveis em ${key}`, e);
    return fallback;
  }
}

/**
 * Lista de projetos ilegível: tira do lugar antes que o próximo salvamento grave por cima.
 * Mover (e não copiar) não gasta espaço a mais, então funciona com o localStorage cheio.
 */
function setAsideBroken() {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY_DATA);
    if (!raw) return;
    try {
      const v = JSON.parse(raw);
      if (v && typeof v === 'object' && !Array.isArray(v)) return;
    } catch { /* ilegível: segue */ }
    localStorage.removeItem(KEY_DATA);
    localStorage.setItem(KEY_BROKEN, raw);
    localStorage.removeItem(KEY_BROKEN_SEEN);
    console.error('YouTune: a lista de projetos estava ilegível e foi guardada à parte');
  } catch (e) {
    console.error('YouTune: não foi possível guardar à parte a lista ilegível', e);
    try { if (raw) localStorage.setItem(KEY_DATA, raw); } catch { /* armazenamento bloqueado */ }
  }
}
setAsideBroken();

/** Dados lidos (do localStorage ou da cópia de segurança) no formato atual. */
function normalizeData(d: Partial<Data>): Data {
  const data: Data = {
    projects: Array.isArray(d.projects) ? d.projects : [],
    audio: Array.isArray(d.audio) ? d.audio : [],
    history: Array.isArray(d.history) ? d.history : [],
    userPresets: Array.isArray(d.userPresets) ? d.userPresets : [],
    music: Array.isArray(d.music) ? d.music.map((m) => ({ ...m, settings: normalizeMusic(m.settings) })) : [],
    deleted: pruneTombstones(d.deleted && typeof d.deleted === 'object' ? d.deleted : {}, Date.now()),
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

const loaded = load<Partial<Data> & { savedAt?: number }>(KEY_DATA, {});
/** Quando os dados do localStorage foram gravados (0 = antes de existir essa marca). */
const loadedAt = typeof loaded.savedAt === 'number' ? loaded.savedAt : 0;

/** Projeto salvo pelo usuário (rascunhos não aparecem nas listas). */
export const isSaved = (p: Project) => p.saved !== false;

interface State { data: Data; prefs: Prefs }
let state: State = { data: normalizeData(loaded), prefs: { ...DEFAULT_PREFS, ...load<Partial<Prefs>>(KEY_PREFS, {}) } };
const listeners = new Set<() => void>();
let saveTimer = 0;
let changedSinceLoad = false;
/** Preferências que esta aba sabe que estão no localStorage (base da junção das preferências). */
let basePrefs: Prefs = state.prefs;

// ------------------------------------------------------------------ salvamento
/*
 * Os dados (projetos, lista de áudios, histórico, presets) ficam no localStorage, que tem
 * pouco espaço (~5 MB). Se gravar falhar (espaço cheio, armazenamento bloqueado), os dados
 * vão para uma cópia de segurança no IndexedDB, que tem muito mais espaço; ao abrir o site,
 * a cópia mais nova que o localStorage é recuperada. O estado em memória nunca muda por
 * causa de uma falha: só o aviso (useSaveStatus) diz se o que está na tela foi guardado.
 */
export type SaveProblem = 'quota' | 'blocked' | 'other';
export type SaveStatus =
  | { state: 'ok'; recovered?: boolean }
  | { state: 'backup'; problem: SaveProblem }          // localStorage falhou, cópia no IndexedDB está em dia
  | { state: 'pending'; problem: SaveProblem }         // localStorage falhou, cópia sendo gravada
  | { state: 'failed'; problem: SaveProblem; message: string }; // nada foi guardado
const BACKUP_KEY = '__voztune_backup__';
let saveStatus: SaveStatus = { state: 'ok' };
const statusListeners = new Set<() => void>();
function setSaveStatus(s: SaveStatus) { saveStatus = s; statusListeners.forEach((l) => l()); }
export const getSaveStatus = () => saveStatus;
export function useSaveStatus(): SaveStatus {
  return useSyncExternalStore((l) => { statusListeners.add(l); return () => statusListeners.delete(l); }, () => saveStatus);
}

/** Classifica o erro do localStorage: espaço cheio (cada navegador usa um nome/código), bloqueado ou outro. */
export function storageProblem(e: unknown): SaveProblem {
  const err = e as { name?: string; code?: number } | null;
  const name = err && err.name;
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || (err && (err.code === 22 || err.code === 1014))) return 'quota';
  if (name === 'SecurityError') return 'blocked';
  return 'other';
}

// ------------------------------------------------------------------ lista ilegível guardada à parte
const BROKEN_PREFIX = '__voztune_quebrado__';
/** Cópia da lista ilegível que a pessoa ainda não viu (null = nenhuma). */
let brokenCopy: Blob | null = null;
export function useBrokenCopy(): Blob | null {
  return useSyncExternalStore((l) => { statusListeners.add(l); return () => statusListeners.delete(l); }, () => brokenCopy);
}
/** Fecha o aviso. A cópia fica guardada. */
export function dismissBroken() {
  brokenCopy = null;
  try { localStorage.setItem(KEY_BROKEN_SEEN, '1'); } catch { /* o aviso volta na próxima visita */ }
  statusListeners.forEach((l) => l());
}

/** Passa a lista ilegível do localStorage para o IndexedDB (mais espaço) e prepara o aviso. */
async function keepBroken() {
  const raw = localStorage.getItem(KEY_BROKEN);
  if (raw) {
    brokenCopy = new Blob([raw], { type: 'application/json' });
    statusListeners.forEach((l) => l());
    await blobs.put(BROKEN_PREFIX + Date.now(), brokenCopy);
    localStorage.removeItem(KEY_BROKEN);
  } else if (!localStorage.getItem(KEY_BROKEN_SEEN)) {
    const last = (await blobs.keys()).filter((k) => k.startsWith(BROKEN_PREFIX)).sort().pop();
    if (last) { brokenCopy = (await blobs.get(last)) || null; statusListeners.forEach((l) => l()); }
  }
}

let backupSeq = 0;
let hasBackup = false;

/** Grava agora. Devolve o resultado do localStorage (a cópia de segurança, se precisar, segue em segundo plano). */
function saveNow(): boolean {
  clearTimeout(saveTimer);
  saveTimer = 0;
  const savedAt = Date.now();
  try {
    localStorage.setItem(KEY_DATA, JSON.stringify({ ...state.data, savedAt }));
    localStorage.setItem(KEY_PREFS, JSON.stringify(state.prefs));
    basePrefs = state.prefs;
  } catch (e) {
    const problem = storageProblem(e);
    console.error('YouTune: não foi possível salvar no localStorage', e);
    void writeBackup(problem, savedAt);
    return false;
  }
  if (hasBackup) {
    // o localStorage voltou a funcionar: a cópia ficou velha
    hasBackup = false;
    backupSeq++;
    blobs.del(BACKUP_KEY).catch((e) => console.warn('YouTune: cópia de segurança antiga não foi apagada', e));
  }
  if (saveStatus.state !== 'ok' || saveStatus.recovered) setSaveStatus({ state: 'ok' });
  return true;
}

async function writeBackup(problem: SaveProblem, savedAt: number) {
  const seq = ++backupSeq;
  setSaveStatus({ state: 'pending', problem });
  try {
    const json = JSON.stringify({ data: state.data, prefs: state.prefs, savedAt });
    await blobs.put(BACKUP_KEY, new Blob([json], { type: 'application/json' }));
    hasBackup = true;
    if (seq === backupSeq) setSaveStatus({ state: 'backup', problem });
  } catch (e) {
    console.error('YouTune: a cópia de segurança também falhou', e);
    if (seq === backupSeq) setSaveStatus({ state: 'failed', problem, message: (e as Error)?.message || String(e) });
  }
}

/**
 * Salva agora e espera a cópia de segurança, se ela for necessária.
 * 'saved' = no localStorage; 'backup' = só na cópia do IndexedDB; 'failed' = em lugar nenhum.
 */
export async function flushSave(): Promise<'saved' | 'backup' | 'failed'> {
  if (saveNow()) return 'saved';
  await new Promise<void>((resolve) => {
    const check = () => { if (saveStatus.state !== 'pending') { statusListeners.delete(check); resolve(); } };
    statusListeners.add(check);
    check();
  });
  return saveStatus.state === 'backup' ? 'backup' : 'failed';
}

window.addEventListener('pagehide', () => { if (saveTimer) saveNow(); });

/*
 * Outra aba salvou: junta os dados dela com os desta aba (merge.ts), em vez de uma sobrescrever
 * a outra no próximo salvamento. Só salva de novo se esta aba tinha algo que a outra ainda não
 * tem (a junção dá o mesmo resultado nas duas, então elas param de salvar quando concordam).
 */
function syncFromOtherTab() {
  const raw = load<Partial<Data> & { savedAt?: number }>(KEY_DATA, {});
  const theirs: State = { data: normalizeData(raw), prefs: { ...DEFAULT_PREFS, ...load<Partial<Prefs>>(KEY_PREFS, {}) } };
  const deleted = mergeTombstones(state.data.deleted, theirs.data.deleted);
  const data: Data = {
    projects: mergeList(state.data.projects, theirs.data.projects, deleted),
    audio: mergeList(state.data.audio, theirs.data.audio, deleted),
    history: mergeList(state.data.history, theirs.data.history, deleted).slice(0, HISTORY_MAX),
    userPresets: mergeList(state.data.userPresets, theirs.data.userPresets, deleted),
    music: mergeList(state.data.music, theirs.data.music, deleted),
    deleted,
  };
  const merged: State = { data, prefs: mergePrefs(basePrefs, state.prefs, theirs.prefs) };
  basePrefs = theirs.prefs;
  state = merged;
  if (!same(merged.data, theirs.data) || !same(merged.prefs, theirs.prefs)) {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveNow, 250);
  }
  listeners.forEach((l) => l());
}
window.addEventListener('storage', (e) => {
  if (e.storageArea === localStorage && (e.key === KEY_DATA || e.key === KEY_PREFS)) syncFromOtherTab();
});
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) saveNow(); });

function commit(next: Partial<State>) {
  changedSinceLoad = true;
  if (next.data && next.data !== state.data) {
    // o que saiu de uma lista ganha marca de exclusão (para outra aba aberta não trazer de volta)
    const prev = state.data, nd = next.data, del = { ...nd.deleted }, now = Date.now();
    const a = addTombstones(prev.projects, nd.projects, del, now);
    const b = addTombstones(prev.audio, nd.audio, del, now);
    const c = addTombstones(prev.history, nd.history, del, now);
    const d = addTombstones(prev.userPresets, nd.userPresets, del, now);
    const m = addTombstones(prev.music, nd.music, del, now);
    if (a || b || c || d || m) next = { ...next, data: { ...nd, deleted: del } };
  }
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

/**
 * Pede ao navegador para não apagar os arquivos do site quando faltar espaço no computador.
 * Só depois de a pessoa guardar algo dela, porque o Firefox mostra uma pergunta; o Chrome decide sozinho.
 */
let persistAsked = false;
function askPersist() {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  void (async () => {
    if (await navigator.storage.persisted()) return;
    if (!(await navigator.storage.persist())) console.info('YouTune: o navegador não garantiu os arquivos (pode apagá-los se faltar espaço)');
  })().catch((e) => console.warn('YouTune: não deu para pedir a proteção dos arquivos', e));
}

// ------------------------------------------------------------------ ações
export const actions = {
  setPrefs(p: Partial<Prefs>) { commit({ prefs: { ...state.prefs, ...p } }); },

  async addAudio(blob: Blob, meta: Omit<AudioItem, 'id' | 'createdAt' | 'size' | 'mime'>): Promise<AudioItem> {
    const item: AudioItem = { ...meta, id: 'a_' + uid(), createdAt: Date.now(), size: blob.size, mime: blob.type || 'audio/*' };
    writing.add(item.id);
    try {
      await blobs.put(item.id, blob);
      setData((d) => ({ audio: [item, ...d.audio] }));
    } finally { writing.delete(item.id); }
    if (item.kind !== 'demo') askPersist();
    return item;
  },
  renameAudio(id: string, name: string) {
    setData((d) => ({ audio: d.audio.map((a) => (a.id === id ? { ...a, name, updatedAt: Date.now() } : a)) }));
  },
  /** Batidas e cues da mesa de DJ. */
  setAudioDj(id: string, dj: DjTrack) {
    setData((d) => ({ audio: d.audio.map((a) => (a.id === id ? { ...a, dj, updatedAt: Date.now() } : a)) }));
  },
  async deleteAudio(id: string) {
    // primeiro some da lista; se o arquivo não for apagado agora, a limpeza da próxima visita apaga
    setData((d) => ({
      audio: d.audio.filter((a) => a.id !== id),
      projects: d.projects.map((p) => (p.audioId === id ? { ...p, audioId: null, updatedAt: Date.now() }
        : p.beatId === id ? { ...p, beatId: null, updatedAt: Date.now() } : p)),
      music: d.music.map((m) => (m.audioId === id ? { ...m, audioId: null, updatedAt: Date.now() } : m)),
    }));
    await deleteBlob(id);
    await deleteBlob('s_' + id);            // a voz separada na mesa de DJ
  },

  /** `ownsAudio`: o áudio acabou de ser importado para este projeto (não veio da Biblioteca). */
  createProject(name: string, audioId: string | null, ownsAudio = false): Project {
    const presetId = state.prefs.defaultPreset;
    const now = Date.now();
    const p: Project = {
      id: 'p_' + uid(), name, createdAt: now, updatedAt: now, audioId,
      preset: presetId, settings: presetToSettings(presetId, defaultTune()), autoKey: true, autotuneOn: true, fxOn: true,
      saved: false,
      ...(ownsAudio && audioId ? { draftAudio: audioId } : {}),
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
   * Apaga um rascunho e o áudio que nasceu nele (gravação ou arquivo importado), se nada mais
   * usar. O que já estava na Biblioteca antes do rascunho, os beats e a voz de exemplo ficam.
   */
  async discardDraft(id: string) {
    const p = state.data.projects.find((x) => x.id === id);
    if (!p || isSaved(p)) return;
    const rest = state.data.projects.filter((x) => x.id !== id);
    const orphan = (aid: string | null | undefined) => {
      if (!aid || aid !== p.draftAudio || rest.some((x) => x.audioId === aid || x.beatId === aid) || state.data.music.some((m) => m.audioId === aid)) return null;
      const a = state.data.audio.find((x) => x.id === aid);
      return a && (a.kind === 'take' || a.kind === 'import') ? a.id : null;
    };
    const drop = orphan(p.audioId);
    setData((d) => ({ projects: d.projects.filter((x) => x.id !== id), audio: drop ? d.audio.filter((a) => a.id !== drop) : d.audio }));
    if (drop) await deleteBlob(drop);
  },

  async addHistory(blob: Blob, item: Omit<HistoryItem, 'id' | 'blobId' | 'size' | 'createdAt'>) {
    const id = 'h_' + uid();
    const blobId = 'x_' + uid();
    const h: HistoryItem = { ...item, id, blobId, size: blob.size, createdAt: Date.now() };
    writing.add(blobId);
    let dropped: HistoryItem[] = [];
    try {
      await blobs.put(blobId, blob);
      // o histórico guarda as HISTORY_MAX exportações mais novas; as que saem levam o arquivo junto
      const next = [h, ...state.data.history];
      const keep = next.slice(0, HISTORY_MAX);
      const kept = new Set(keep.map((x) => x.blobId));
      dropped = next.slice(HISTORY_MAX).filter((x) => !kept.has(x.blobId));
      setData(() => ({ history: keep }));
    } finally { writing.delete(blobId); }
    for (const x of dropped) await deleteBlob(x.blobId);
    return h;
  },
  async deleteHistory(id: string) {
    const h = state.data.history.find((x) => x.id === id);
    setData((d) => ({ history: d.history.filter((x) => x.id !== id) }));
    if (h && !state.data.history.some((x) => x.blobId === h.blobId)) await deleteBlob(h.blobId);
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

  createMusic(name: string, audioId: string | null, preset = 'original', settings: MusicSettings = { ...MUSIC_DEFAULTS }): MusicProject {
    const now = Date.now();
    const m: MusicProject = { id: 'm_' + uid(), name, audioId, preset, settings: normalizeMusic(settings), createdAt: now, updatedAt: now };
    setData((d) => ({ music: [m, ...d.music] }));
    return m;
  },
  updateMusic(id: string, patch: Partial<MusicProject>) {
    setData((d) => ({ music: d.music.map((m) => (m.id === id ? { ...m, ...patch, updatedAt: Date.now() } : m)) }));
  },
  duplicateMusic(id: string): MusicProject | null {
    const src = state.data.music.find((m) => m.id === id);
    if (!src) return null;
    const now = Date.now();
    const m: MusicProject = { ...src, id: 'm_' + uid(), name: src.name + ' (cópia)', createdAt: now, updatedAt: now, settings: normalizeMusic(src.settings) };
    setData((d) => ({ music: [m, ...d.music] }));
    return m;
  },
  deleteMusic(id: string) {
    setData((d) => ({ music: d.music.filter((m) => m.id !== id) }));
  },

  /** Apaga tudo. Devolve false se os arquivos de áudio não puderam ser apagados agora. */
  async clearAll(): Promise<boolean> {
    let ok = true;
    try { await blobs.clear(); } catch (e) {
      ok = false;
      console.error('YouTune: não foi possível apagar os arquivos de áudio agora (a limpeza da próxima visita apaga)', e);
    }
    hasBackup = false;
    brokenCopy = null;
    try { localStorage.removeItem(KEY_BROKEN); localStorage.removeItem(KEY_BROKEN_SEEN); } catch { /* bloqueado: nada a apagar */ }
    commit({ data: { projects: [], audio: [], history: [], userPresets: [], music: [], deleted: state.data.deleted }, prefs: { ...DEFAULT_PREFS } });
    saveNow();
    return ok;
  },
};

export function presetName(id: string): string {
  if (!id) return 'Personalizado';
  const f = FACTORY_PRESETS.find((p) => p.id === id);
  if (f) return f.name;
  const u = state.data.userPresets.find((p) => p.id === id);
  return u ? u.name : 'Personalizado';
}

// ------------------------------------------------------------------ arquivos no IndexedDB
const HISTORY_MAX = 200;
/** Arquivos sendo gravados agora (ainda sem entrada na lista): a limpeza não pode apagá-los. */
const writing = new Set<string>();

const ORPHAN_AGE = 10 * 60 * 1000;
/** Quando o arquivo foi criado: os ids começam com Date.now() em base 36 (lib/util uid). */
function keyTime(id: string): number {
  const t = parseInt(id.slice(2, 10), 36);
  return isFinite(t) && t > 1.5e12 && t < Date.now() + 864e5 ? t : Date.now();
}

/** Apaga um arquivo; se falhar, ele vira órfão e a limpeza da próxima visita tenta de novo. */
async function deleteBlob(id: string) {
  try { await blobs.del(id); } catch (e) { console.warn(`YouTune: o arquivo ${id} não foi apagado agora`, e); }
}

/**
 * Confere o IndexedDB com a lista salva: apaga arquivos que nenhum áudio ou exportação usa
 * (sobras de exclusões que falharam ou de versões antigas) e tira do histórico as
 * exportações cujo arquivo sumiu (não dá mais para baixá-las). Os áudios sem arquivo ficam
 * na lista: os projetos que os usam mostram o aviso de áudio não encontrado.
 * Se a lista já se perdeu alguma vez (setAsideBroken), nenhum arquivo é apagado: os áudios
 * dela não aparecem em lugar nenhum, mas ainda podem ser recuperados.
 */
export async function checkStorage(): Promise<{ removedFiles: number; removedHistory: number; missingAudio: number }> {
  const keys = await blobs.keys();
  const have = new Set(keys);
  const used = new Set<string>([BACKUP_KEY, ...state.data.audio.map((a) => a.id), ...state.data.history.map((h) => h.blobId)]);
  // só arquivos do próprio YouTune (a_ áudio, x_ exportação) e com mais de 10 minutos: outra aba
  // aberta pode ter acabado de gravar um arquivo que esta aba ainda não conhece
  const now = Date.now();
  const lostList = keys.some((k) => k.startsWith(BROKEN_PREFIX)) || !!localStorage.getItem(KEY_BROKEN);
  const orphans = lostList ? [] : keys.filter((k) => /^[ax]_/.test(k) && !used.has(k) && !writing.has(k) && now - keyTime(k) > ORPHAN_AGE);
  // vozes separadas (s_ + id do áudio) de músicas que não existem mais
  if (!lostList) orphans.push(...keys.filter((k) => k.startsWith('s_') && !used.has(k.slice(2)) && now - keyTime(k.slice(2)) > ORPHAN_AGE));
  for (const k of orphans) await deleteBlob(k);
  const lost = state.data.history.filter((h) => !have.has(h.blobId) && !writing.has(h.blobId));
  if (lost.length) {
    const ids = new Set(lost.map((h) => h.id));
    setData((d) => ({ history: d.history.filter((h) => !ids.has(h.id)) }));
  }
  const missingAudio = state.data.audio.filter((a) => !have.has(a.id) && !writing.has(a.id)).length;
  return { removedFiles: orphans.length, removedHistory: lost.length, missingAudio };
}

/** Recupera a cópia de segurança do IndexedDB se ela for mais nova que o localStorage. */
async function recoverBackup(): Promise<'none' | 'recovered' | 'skipped'> {
  const b = await blobs.get(BACKUP_KEY);
  if (!b) return 'none';
  hasBackup = true;
  const saved = JSON.parse(await b.text()) as { data?: Partial<Data>; prefs?: Partial<Prefs>; savedAt?: number };
  if (!saved || !saved.data || typeof saved.savedAt !== 'number' || saved.savedAt <= loadedAt) {
    // o localStorage já tem o que está na cópia (ou mais novo)
    hasBackup = false;
    await blobs.del(BACKUP_KEY);
    return 'none';
  }
  if (changedSinceLoad) return 'skipped'; // já mexeram nos dados nesta visita: não troca nada por baixo
  state = { data: normalizeData(saved.data), prefs: { ...DEFAULT_PREFS, ...(saved.prefs || {}) } };
  listeners.forEach((l) => l());
  saveNow();
  if (saveStatus.state === 'ok') setSaveStatus({ state: 'ok', recovered: true });
  return 'recovered';
}

const OPEN_LOCK = 'voztune-open:';
/**
 * Marca o projeto como aberto nesta aba enquanto o editor estiver na tela, para outra aba
 * que abrir o site não descartar o rascunho. Devolve a função que solta a marca.
 */
export function holdOpen(id: string): () => void {
  const locks = navigator.locks;
  if (!locks) return () => undefined;
  let release: () => void = () => undefined;
  const held = new Promise<void>((r) => { release = r; });
  locks.request(OPEN_LOCK + id, () => held).catch((e) => console.warn('YouTune: não deu para marcar o projeto como aberto', e));
  return () => release();
}

/** Projetos abertos em outras abas agora (null = o navegador não tem a API de travas). */
async function openInTabs(): Promise<Set<string> | null> {
  if (!navigator.locks?.query) return null;
  const q = await navigator.locks.query();
  return new Set([...(q.held || []), ...(q.pending || [])]
    .map((l) => l.name || '').filter((n) => n.startsWith(OPEN_LOCK)).map((n) => n.slice(OPEN_LOCK.length)));
}

/**
 * Ao abrir o site: recupera a cópia de segurança, descarta rascunhos de visitas anteriores
 * (o que está aberto agora no editor fica: a página pode ter sido só recarregada) e confere
 * os arquivos. A conferência só roda se a lista carregada for a mais nova.
 */
export const storageReady: Promise<void> = (async () => {
  try { await keepBroken(); } catch (e) { console.error('YouTune: a lista ilegível não foi para o IndexedDB', e); }
  let rec: 'none' | 'recovered' | 'skipped' | 'error' = 'none';
  try { rec = await recoverBackup(); } catch (e) {
    rec = 'error';
    console.error('YouTune: não foi possível ler a cópia de segurança', e);
  }
  const m = location.hash.match(/^#\/editor\/([^/?]+)/);
  const open = m ? decodeId(m[1]) : '';
  let elsewhere: Set<string> | null = null;
  try { elsewhere = await openInTabs(); } catch (e) { console.warn('YouTune: não deu para ver os projetos abertos em outras abas', e); }
  // sem saber o que está aberto em outras abas, só descarta rascunhos parados há mais de 12 horas
  const stale = (p: Project) => (elsewhere ? !elsewhere.has(p.id) : Date.now() - (p.updatedAt || 0) > 12 * 3600e3);
  for (const p of [...state.data.projects]) if (!isSaved(p) && p.id !== open && stale(p)) await actions.discardDraft(p.id);
  if (rec === 'skipped' || rec === 'error') return;
  try {
    const r = await checkStorage();
    if (r.removedFiles || r.removedHistory || r.missingAudio) console.info('YouTune: conferência do armazenamento', r);
  } catch (e) {
    console.warn('YouTune: não foi possível conferir os arquivos do IndexedDB', e);
  }
})();
