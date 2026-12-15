/* Codificador WAV PCM 16 bits estéreo. */
'use strict';

function encodeWav(left, right, sampleRate) {
  const frames = left.length;
  const bytesPerSample = 2;
  const channels = 2;
  const dataSize = frames * channels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const v = new DataView(buffer);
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

  let off = 44;
  for (let i = 0; i < frames; i++) {
    for (const ch of [left, right]) {
      let s = Math.max(-1, Math.min(1, ch[i]));
      v.setInt16(off, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
      off += 2;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { encodeWav };
