// Teste ponta a ponta no Chromium com microfone falso: node tests/e2e.js <melody.wav> <pasta-saida>
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { measurePitch } = require('./harness');

function parseWav(buf) {
  const sr = buf.readUInt32LE(24), ch = buf.readUInt16LE(22);
  const n = (buf.length - 44) / 2 / ch;
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = buf.readInt16LE(44 + i * 2 * ch) / 32768;
  return { sr, L };
}

(async () => {
  const [wavIn, outDir] = process.argv.slice(2);
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      '--use-file-for-fake-audio-capture=' + wavIn, '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(process.env.APP_URL || ('file://' + path.resolve(__dirname, '../index.html')));
  const results = {};

  await page.click('#btnPower');
  await page.waitForFunction(() => window.__voztune.audio.running, null, { timeout: 10000 });
  results.secure = await page.evaluate(() => window.isSecureContext);
  results.sampleRate = await page.evaluate(() => window.__voztune.audio.ctx.sampleRate);
  await page.waitForTimeout(2500);
  results.latency = await page.textContent('#latencyText');
  results.noteSeen = await page.textContent('#noteOut');

  // preset de teste sem efeitos, retune 0, escala cromática
  await page.selectOption('#selScale', 'chromatic');
  await page.evaluate(() => {
    const d = Object.assign({}, DEFAULT_SETTINGS, { retune: 0, humanize: 0, revMix: 0, delayMix: 0, dblAmount: 0, drive: 0 });
    window.__voztune.applyPreset('teste', d);
  });
  await page.waitForTimeout(500);
  await page.click('#btnRecord');
  await page.waitForTimeout(6500);
  await page.click('#btnRecord');
  await page.waitForSelector('#recList li a', { timeout: 5000 });
  const b64 = await page.evaluate(async () => {
    const a = document.querySelector('#recList li a');
    const ab = await (await fetch(a.href)).arrayBuffer();
    let s = ''; const u = new Uint8Array(ab);
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const wav = Buffer.from(b64, 'base64');
  fs.writeFileSync(path.join(outDir, 'rec-clean.wav'), wav);
  const { sr, L } = parseWav(wav);
  // mede o pitch em janelas de 30 ms e verifica distância ao semitono mais próximo
  const len = Math.round(sr * 0.03);
  let voicedWin = 0, onGrid = 0; const notes = new Set();
  for (let s = 0; s + len * 3 < L.length; s += Math.round(sr * 0.02)) {
    let e = 0; for (let i = s; i < s + len; i++) e += L[i] * L[i];
    if (Math.sqrt(e / len) < 0.02) continue;
    // fica com a frequência mais alta que tenha periodicidade clara (evita sub-harmônicos)
    let best = null;
    for (const fExp of [110, 160, 230, 330]) {
      const r = measurePitch(L, sr, s, len, fExp);
      if (r.clarity >= 0.95 && (!best || r.f > best.f * 1.2)) best = r;
    }
    if (!best) continue;
    voicedWin++;
    const m = 69 + 12 * Math.log2(best.f / 440);
    if (Math.abs(m - Math.round(m)) < 0.05) { onGrid++; notes.add(Math.round(m)); }
  }
  results.recording = { seconds: (L.length / sr).toFixed(2), voicedWin, onGridPct: (100 * onGrid / voicedWin).toFixed(1), notes: [...notes].sort() };

  // detecção de tom (melodia em Lá menor / Dó maior relativo)
  await page.click('#btnDetectKey');
  await page.waitForTimeout(11000);
  results.key = await page.evaluate(() => ({ key: window.__voztune.state.key, scale: window.__voztune.state.scale }));

  // preset Travis + gravação curta (todos os efeitos ligados)
  await page.click('.preset-card[data-id="travis"]');
  await page.click('#chkMonitor', { force: true });
  await page.click('#btnRecord');
  await page.waitForTimeout(3000);
  await page.click('#btnRecord');
  await page.waitForFunction(() => document.querySelectorAll('#recList li').length === 2);
  const wav2 = await page.evaluate(async () => {
    const a = document.querySelector('#recList li a');
    const ab = await (await fetch(a.href)).arrayBuffer();
    const v = new DataView(ab); let pk = 0, nan = 0;
    for (let i = 44; i < ab.byteLength; i += 2) { const s = v.getInt16(i, true); pk = Math.max(pk, Math.abs(s)); }
    return { bytes: ab.byteLength, peak: pk / 32768 };
  });
  results.travisRec = wav2;
  await page.screenshot({ path: path.join(outDir, 'screenshot.png'), fullPage: true });

  // desligar no meio de uma gravação não pode perder o áudio
  await page.click('#btnRecord');
  await page.waitForTimeout(1500);
  await page.click('#btnPower');
  await page.waitForFunction(() => !window.__voztune.audio.running && document.querySelectorAll('#recList li').length === 3, null, { timeout: 5000 });
  results.stopWhileRecording = await page.textContent('#recList li .rec-info span');
  results.detectStatusHidden = await page.evaluate(() => getComputedStyle(document.getElementById('detectStatus')).display === 'none');

  results.errors = errors;
  console.log(JSON.stringify(results, null, 2));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
