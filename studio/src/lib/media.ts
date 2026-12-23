import { engine } from '../engine/engine';
import { demoVoice } from '../engine/demo';
import { actions, getState } from '../store/store';
import { blobs } from '../store/idb';
import type { AudioItem } from './types';
import { computePeaks, downloadBlob, safeFileName } from './util';

export const ACCEPT = 'audio/*,.wav,.mp3,.m4a,.aac,.ogg,.oga,.flac,.webm,.opus';
/** s: limite de um som da mesa de DJ (pads). */
export const MAX_SOUND = 60;
export const MAX_BYTES = 200 * 1024 * 1024;

/*
 * Áudios já decodificados, do usado há mais tempo para o mais recente. Decodificado, um áudio
 * ocupa bem mais que o arquivo (3 min estéreo = ~69 MB): acima do limite, os mais antigos saem
 * e são lidos de novo do navegador se forem abertos outra vez.
 */
const cache = new Map<string, AudioBuffer>();
const CACHE_MAX = 160 * 1024 * 1024;
const bufBytes = (b: AudioBuffer) => b.length * b.numberOfChannels * 4;

function remember(id: string, buf: AudioBuffer) {
  cache.delete(id);
  cache.set(id, buf);
  const listed = new Set(getState().data.audio.map((a) => a.id));
  let total = 0;
  for (const [k, b] of [...cache]) { if (listed.has(k)) total += bufBytes(b); else cache.delete(k); }
  for (const [k, b] of [...cache]) {
    if (total <= CACHE_MAX || k === id) break;
    cache.delete(k);
    total -= bufBytes(b);
  }
}
/** Para os testes: ids na memória e bytes ocupados. */
export const cacheInfo = () => ({ ids: [...cache.keys()], bytes: [...cache.values()].reduce((n, b) => n + bufBytes(b), 0), max: CACHE_MAX });

export function mixdown(buf: AudioBuffer): Float32Array {
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}

export function isAudioFile(f: File): boolean {
  return f.type.startsWith('audio/') || f.type === 'video/webm' || /\.(wav|mp3|m4a|aac|ogg|oga|flac|webm|opus)$/i.test(f.name);
}

export async function importFile(file: File, kind: 'import' | 'beat' | 'music' | 'sound' = 'import'): Promise<AudioItem> {
  if (!isAudioFile(file)) throw new Error(`"${file.name}" não é um arquivo de áudio.`);
  if (file.size > MAX_BYTES) throw new Error(`"${file.name}" passa de 200 MB.`);
  let buf: AudioBuffer;
  try {
    buf = await engine.decode(await file.arrayBuffer());
  } catch (e) {
    console.warn('YouTune: falha ao decodificar', file.name, e);
    throw new Error(`Não consegui ler "${file.name}". Tente WAV ou MP3.`);
  }
  if (kind === 'sound' && buf.duration > MAX_SOUND) throw new Error(`"${file.name}" tem mais de ${MAX_SOUND} segundos. Os pads são para sons curtos: para uma música inteira, use um dos decks.`);
  if (buf.duration < (kind === 'sound' ? 0.02 : 0.3)) throw new Error(`"${file.name}" é curto demais.`);
  const item = await actions.addAudio(file, {
    name: file.name.replace(/\.[a-z0-9]+$/i, ''),
    kind,
    duration: buf.duration,
    sampleRate: buf.sampleRate,
    channels: buf.numberOfChannels,
    peaks: computePeaks(mixdown(buf), 120),
    ...(kind === 'beat' ? { bpm: detectTempo(mixdown(buf), buf.sampleRate)?.bpm } : {}),
  });
  remember(item.id, buf);
  return item;
}

export async function saveTake(buf: AudioBuffer, name: string): Promise<AudioItem> {
  const data = buf.getChannelData(0);
  const blob = encodeWav(data, null, buf.sampleRate);
  let item: AudioItem;
  try {
    item = await actions.addAudio(blob, {
      name, kind: 'take', duration: buf.duration, sampleRate: buf.sampleRate, channels: 1,
      peaks: computePeaks(data, 120),
    });
  } catch (e) {
    // sem espaço no navegador: a gravação não pode se perder, vai para a pasta de downloads
    console.error('YouTune: a gravação não coube no navegador', e);
    downloadBlob(blob, safeFileName(name) + '.wav');
    throw new Error('A gravação não coube no navegador (sem espaço) e foi baixada como WAV. Libere espaço na Biblioteca e importe o arquivo baixado.');
  }
  remember(item.id, buf);
  return item;
}

export async function createDemo(): Promise<AudioItem> {
  const existing = getState().data.audio.find((a) => a.kind === 'demo');
  if (existing && await blobs.get(existing.id)) return existing;
  const { data, sampleRate } = demoVoice();
  const blob = encodeWav(data, null, sampleRate);
  if (existing) {
    // o arquivo sumiu do navegador: grava de novo no mesmo lugar (projetos que usam o exemplo voltam também)
    await blobs.put(existing.id, blob);
    return existing;
  }
  return actions.addAudio(blob, {
    name: 'Voz de exemplo (Lá menor, desafinada)', kind: 'demo',
    duration: data.length / sampleRate, sampleRate, channels: 1, peaks: computePeaks(data, 120),
  });
}

export async function loadBuffer(audioId: string): Promise<AudioBuffer> {
  const hit = cache.get(audioId);
  if (hit) { remember(audioId, hit); return hit; }
  const blob = await blobs.get(audioId);
  if (!blob) throw new Error('O arquivo de áudio deste projeto não está mais no navegador.');
  const buf = await engine.decode(await blob.arrayBuffer());
  remember(audioId, buf);
  return buf;
}

export function forget(audioId: string) { cache.delete(audioId); }

export async function audioBlob(id: string): Promise<Blob | undefined> {
  return blobs.get(id);
}
