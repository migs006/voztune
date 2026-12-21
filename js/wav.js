/* Codificador WAV PCM 16 bits, estéreo ou mono. */
'use strict';

/** Maior bloco de áudio que o cabeçalho RIFF comum consegue descrever (campos de 32 bits). */
const WAV_MAX_DATA = 0xFFFFFFFF - 36;

/** `right` null = arquivo mono (metade do tamanho). */
function encodeWav(left, right, sampleRate) {
  const frames = left.length;
  const bytesPerSample = 2;
  const channels = right === null ? 1 : 2;
  if (right !== null && (!right || right.length !== frames)) throw new Error('WAV: os dois canais precisam ter o mesmo tamanho.');
  if (!(sampleRate > 0)) throw new Error('WAV: taxa de amostragem inválida (' + sampleRate + ').');
  const dataSize = frames * channels * bytesPerSample;
  if (dataSize > WAV_MAX_DATA) {
    // o formato WAV comum guarda o tamanho em 32 bits: acima de ~4 GB o arquivo sairia corrompido
    const max = Math.floor(WAV_MAX_DATA / (channels * bytesPerSample) / sampleRate / 60);
    throw new Error('O áudio é longo demais para WAV (o limite do formato é 4 GB, cerca de ' + max +
      ' minutos nesta qualidade). Exporte em MP3 ou corte o áudio.');
  }
  const head = new ArrayBuffer(44);
  const v = new DataView(head);
  const str = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };

  str(0, 'RIFF');
  v.setUint32(4, 36 + dataSize, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);              // tamanho do bloco fmt
  v.setUint16(20, 1, true);               // PCM
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * channels * bytesPerSample, true);
  v.setUint16(32, channels * bytesPerSample, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, dataSize, true);

  // o áudio vai em pedaços de ~1 MB: não precisa de um único bloco contíguo do tamanho do arquivo
  const parts = [head];
  const CHUNK = 1 << 18;                  // quadros por pedaço
  for (let start = 0; start < frames; start += CHUNK) {
    const n = Math.min(CHUNK, frames - start);
    const buf = new ArrayBuffer(n * channels * bytesPerSample);
    const d = new DataView(buf);
    let off = 0;
    for (let i = start; i < start + n; i++) {
      let s = Math.max(-1, Math.min(1, left[i]));
      d.setInt16(off, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
      off += 2;
      if (right === null) continue;
      s = Math.max(-1, Math.min(1, right[i]));
      d.setInt16(off, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
      off += 2;
    }
    parts.push(buf);
  }
  return new Blob(parts, { type: 'audio/wav' });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { encodeWav, WAV_MAX_DATA };
