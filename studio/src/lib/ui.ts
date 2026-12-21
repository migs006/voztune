import { useSyncExternalStore } from 'react';
import { toast } from '../components/Toasts';
import { actions, getState, presetToSettings } from '../store/store';
import { createDemo, importFile, isAudioFile } from './media';
import { go } from './router';

interface UI {
  settings: boolean;
  newProject: boolean;
  importing: string | null;   // nome do arquivo sendo lido
}
let ui: UI = { settings: false, newProject: false, importing: null };
const subs = new Set<() => void>();
export function setUI(p: Partial<UI>) { ui = { ...ui, ...p }; subs.forEach((s) => s()); }
export function useUI(): UI { return useSyncExternalStore((l) => { subs.add(l); return () => subs.delete(l); }, () => ui); }

function nextName(base: string): string {
  const names = new Set(getState().data.projects.map((p) => p.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Importa um ou mais arquivos; abre o editor com o primeiro. */
export async function startFromFiles(files: FileList | File[]) {
  const list = Array.from(files);
  const audio = list.filter(isAudioFile);
  if (!audio.length) { toast('Nenhum arquivo de áudio encontrado. Use WAV, MP3, M4A, OGG ou FLAC.', 'error'); return; }
  if (ui.importing) return;
  let first: string | null = null;
  for (const f of audio) {
    setUI({ importing: f.name });
    try {
      const item = await importFile(f);
      if (!first) {
        const p = actions.createProject(nextName(item.name), item.id, true);
        first = p.id;
      }
    } catch (e) {
      toast((e as Error).message, 'error', 6000);
    }
  }
  setUI({ importing: null, newProject: false });
  if (audio.length > 1 && first) toast(`${audio.length} arquivos foram para a Biblioteca. Abrindo o primeiro.`, 'info');
  if (first) go({ page: 'editor', id: first });
}

export async function startFromDemo() {
  setUI({ importing: 'voz de exemplo' });
  try {
    const item = await createDemo();
    // o exemplo abre com correção instantânea (T-Pain) para o efeito ficar evidente
    const p = actions.createProject(nextName('Exemplo: melodia em Lá menor'), item.id);
    const base = { ...p.settings, key: 9, scale: 'minor' };
    actions.updateProject(p.id, { preset: 'tpain', settings: presetToSettings('tpain', base) });
    setUI({ newProject: false });
    go({ page: 'editor', id: p.id });
  } catch (e) {
    toast('Não consegui gerar o exemplo: ' + (e as Error).message, 'error');
  } finally {
    setUI({ importing: null });
  }
}

export function startFromAudio(audioId: string) {
  const a = getState().data.audio.find((x) => x.id === audioId);
  if (!a) return;
  const p = actions.createProject(nextName(a.name), a.id);
  setUI({ newProject: false });
  go({ page: 'editor', id: p.id });
}

export function startFromMic() {
  const d = new Date();
  const p = actions.createProject(nextName('Gravação ' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })), null);
  setUI({ newProject: false });
  go({ page: 'editor', id: p.id });
}

// ------------------------------------------------------------------ seção Música
function nextMusicName(base: string): string {
  const names = new Set(getState().data.music.map((m) => m.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Importa músicas para a seção Música; abre a primeira. */
export async function startMusicFromFiles(files: FileList | File[]) {
  const audio = Array.from(files).filter(isAudioFile);
  if (!audio.length) { toast('Nenhum arquivo de áudio encontrado. Use WAV, MP3, M4A, OGG ou FLAC.', 'error'); return; }
  if (ui.importing) return;
  let first: string | null = null;
  for (const f of audio) {
    setUI({ importing: f.name });
    try {
      const item = await importFile(f, 'music');
      const m = actions.createMusic(nextMusicName(item.name), item.id);
      if (!first) first = m.id;
    } catch (e) {
      toast((e as Error).message, 'error', 6000);
    }
  }
  setUI({ importing: null });
  if (audio.length > 1 && first) toast(`${audio.length} músicas adicionadas. Abrindo a primeira.`, 'info');
  if (first) go({ page: 'musicEditor', id: first });
}

/** Abre um áudio da Biblioteca na seção Música. */
export function startMusicFromAudio(audioId: string) {
  const a = getState().data.audio.find((x) => x.id === audioId);
  if (!a) return;
  const m = actions.createMusic(nextMusicName(a.name), a.id);
  go({ page: 'musicEditor', id: m.id });
}
