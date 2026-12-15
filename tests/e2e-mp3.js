// Testa a exportação MP3 no Chromium: node tests/e2e-mp3.js <melody.wav> <pasta-saida>
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
(async () => {
  const [wavIn, outDir] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    '--use-file-for-fake-audio-capture=' + wavIn] });
  const page = await browser.newPage({ acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  const res = { lamejsLoaded: await page.evaluate(() => typeof lamejs !== 'undefined' && typeof lamejs.Mp3Encoder === 'function') };

  await page.click('#btnPower');
  await page.waitForFunction(() => window.__voztune.audio.running);
  await page.selectOption('#selScale', 'chromatic');
  await page.evaluate(() => window.__voztune.applyPreset('teste', Object.assign({}, DEFAULT_SETTINGS,
    { retune: 0, humanize: 0, revMix: 0, delayMix: 0, dblAmount: 0, drive: 0 })));
  await page.waitForTimeout(400);
  await page.click('#btnRecord');
  await page.waitForTimeout(6500);
  await page.click('#btnRecord');
  await page.waitForSelector('#recList li');

  // WAV de referência
  const [dlWav] = await Promise.all([page.waitForEvent('download'), page.click('#recList li a')]);
  res.wavName = dlWav.suggestedFilename();
  await dlWav.saveAs(path.join(outDir, 'rec.wav'));

  // MP3: primeiro clique converte e baixa
  const mp3Btn = page.locator('#recList li button', { hasText: 'MP3' });
  const t0 = Date.now();
  const [dlMp3] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), mp3Btn.click()]);
  res.mp3Seconds = (Date.now() - t0) / 1000;
  res.mp3Name = dlMp3.suggestedFilename();
  await dlMp3.saveAs(path.join(outDir, 'rec.mp3'));
  res.buttonAfter = await mp3Btn.textContent();
  // segundo clique: já pronto, baixa direto
  const t1 = Date.now();
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), mp3Btn.click()]);
  res.secondClickSeconds = (Date.now() - t1) / 1000;
  res.secondName = dl2.suggestedFilename();

  // Reamostragem (96 kHz -> 48 kHz) e canais: L = 440 Hz, R = 660 Hz
  const b96 = await page.evaluate(async () => {
    const sr = 96000, n = sr * 2, L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) { L[i] = 0.3 * Math.sin(2 * Math.PI * 440 * i / sr); R[i] = 0.3 * Math.sin(2 * Math.PI * 660 * i / sr); }
    const blob = await encodeMp3(L, R, sr);
    const u = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  });
  fs.writeFileSync(path.join(outDir, 'tone96k.mp3'), Buffer.from(b96, 'base64'));

  // Desempenho: 3 minutos estéreo a 48 kHz, e a interface continua respondendo
  res.long = await page.evaluate(async () => {
    const sr = 48000, n = sr * 180, L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) { L[i] = 0.2 * Math.sin(i * 0.05); R[i] = L[i]; }
    let ticks = 0; const iv = setInterval(() => ticks++, 50);
    const t = performance.now();
    const blob = await encodeMp3(L, R, sr);
    clearInterval(iv);
    return { seconds: +((performance.now() - t) / 1000).toFixed(1), mb: +(blob.size / 1e6).toFixed(1), uiTicks: ticks };
  });
  res.errors = errors;
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
