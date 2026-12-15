// Gera uma melodia desafinada (Lá menor) para servir de microfone falso.
'use strict';
const fs = require('fs');
const { synthVoice, midiToHz } = require('./harness.cjs');
const { encodeWav } = require('../js/wav.js');
const sr = 48000;
// [nota MIDI, desafinação em cents]
const melody = [[57, 30], [60, -35], [64, 25], [62, -20], [60, 40], [57, -30]];
const seg = 1.0;
const parts = [];
for (const [m, c] of melody) {
  const f = midiToHz(m) * Math.pow(2, c / 1200);
  const v = synthVoice(sr, seg, (t) => f * Math.pow(2, (8 / 1200) * Math.sin(2 * Math.PI * 5 * t)), { noise: 0.004 });
  // pequenas entradas/saídas para soar como sílabas
  for (let i = 0; i < v.length; i++) {
    const t = i / sr;
    v[i] *= Math.min(1, t / 0.02, (seg - t) / 0.05);
  }
  parts.push(v);
}
const total = parts.reduce((a, p) => a + p.length, 0);
const x = new Float32Array(total);
let o = 0;
for (const p of parts) { x.set(p, o); o += p.length; }
const blob = encodeWav(x, x, sr);
blob.arrayBuffer().then((ab) => {
  fs.writeFileSync(process.argv[2], Buffer.from(ab));
  console.log('ok', process.argv[2], (total / sr).toFixed(1) + ' s');
});
