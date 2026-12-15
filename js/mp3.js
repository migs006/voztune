/*
 * Exportação MP3 usando o lamejs (js/vendor/lame.min.js, LGPL-3.0).
 * A conversão é feita em pedaços, cedendo a vez para a interface entre eles,
 * para a tela não travar em gravações longas.
 */
'use strict';

const MP3_BITRATE = 320; // kbps (qualidade máxima do formato)
const MP3_RATES = [32000, 44100, 48000]; // taxas que o MPEG-1 Layer III aceita

/** Reamostra para 48 kHz se a placa de som usa uma taxa que o MP3 não suporta (ex.: 96 kHz). */
async function resampleForMp3(L, R, sampleRate) {
  if (MP3_RATES.includes(sampleRate)) return { L, R, sampleRate };
  const target = 48000;
  const frames = Math.ceil(L.length * target / sampleRate);
  const off = new OfflineAudioContext(2, frames, target);
  const buf = off.createBuffer(2, L.length, sampleRate);
  buf.copyToChannel(L, 0);
  buf.copyToChannel(R, 1);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  const out = await off.startRendering();
  return { L: out.getChannelData(0), R: out.getChannelData(1), sampleRate: target };
}

function floatToInt16(x) {
  const y = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const s = Math.max(-1, Math.min(1, x[i]));
    y[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  return y;
}

/**
 * @param {Float32Array} L  canal esquerdo
 * @param {Float32Array} R  canal direito
 * @param {number} sampleRate
 * @param {(fraction:number)=>void} [onProgress]
 * @returns {Promise<Blob>} audio/mpeg
 */
async function encodeMp3(L, R, sampleRate, onProgress) {
  if (typeof lamejs === 'undefined' || !lamejs.Mp3Encoder) {
    throw new Error('codificador MP3 não carregou (js/vendor/lame.min.js)');
  }
  const src = await resampleForMp3(L, R, sampleRate);
  const l16 = floatToInt16(src.L), r16 = floatToInt16(src.R);
  const encoder = new lamejs.Mp3Encoder(2, src.sampleRate, MP3_BITRATE);
  const parts = [];
  const FRAME = 1152;              // amostras por quadro MP3
  const SLICE = FRAME * 40;        // ~1 s de áudio por pedaço antes de ceder a vez
  for (let start = 0; start < l16.length; start += SLICE) {
    const end = Math.min(l16.length, start + SLICE);
    for (let i = start; i < end; i += FRAME) {
      const j = Math.min(end, i + FRAME);
      const chunk = encoder.encodeBuffer(l16.subarray(i, j), r16.subarray(i, j));
      if (chunk.length > 0) parts.push(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.length).slice());
    }
    if (onProgress) onProgress(end / l16.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  const tail = encoder.flush();
  if (tail.length > 0) parts.push(new Uint8Array(tail.buffer, tail.byteOffset, tail.length).slice());
  return new Blob(parts, { type: 'audio/mpeg' });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { encodeMp3, floatToInt16, MP3_BITRATE };
