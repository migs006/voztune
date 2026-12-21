/* Parte comum das exportações (voz e música): gera o WAV ou MP3, baixa e guarda no histórico. */
import { actions } from '../store/store';
import { downloadBlob, safeFileName } from './util';

export interface Mix { L: Float32Array; R: Float32Array; sampleRate: number }

export async function saveExport(mix: Mix, o: {
  format: 'wav' | 'mp3'; name: string; projectId: string; projectName: string; preset: string;
  signal?: AbortSignal; onEncode?: (f: number) => void;
}): Promise<{ blob: Blob; file: string; kept: boolean }> {
  let blob: Blob;
  if (o.format === 'mp3') {
    blob = await encodeMp3(mix.L, mix.R, mix.sampleRate, (f) => o.onEncode?.(f), o.signal);
  } else {
    blob = encodeWav(mix.L, mix.R, mix.sampleRate);
  }
  if (o.signal?.aborted) throw Object.assign(new Error('Exportação cancelada.'), { name: 'AbortError' });
  const file = safeFileName(o.name) + '.' + o.format;
  // o arquivo baixa primeiro: se não couber no histórico (navegador sem espaço), a exportação não se perde
  downloadBlob(blob, file);
  let kept = true;
  try {
    await actions.addHistory(blob, {
      projectId: o.projectId, projectName: o.projectName, fileName: file, format: o.format,
      duration: mix.L.length / mix.sampleRate, preset: o.preset,
    });
  } catch (e) {
    kept = false;
    console.error('VozTune: a exportação não foi guardada em Arquivos processados', e);
  }
  return { blob, file, kept };
}
