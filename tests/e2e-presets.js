// Grava 2 s com cada preset e confere nível/silêncio; testa presets do usuário e notas personalizadas.
'use strict';
const path = require('path');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    '--use-file-for-fake-audio-capture=' + process.argv[2]] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Meu Travis' : undefined));
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.click('#btnPower');
  await page.waitForFunction(() => window.__voztune.audio.running);
  const ids = await page.$$eval('.preset-card', (els) => els.map((e) => e.dataset.id));
  const out = {};
  for (const id of ids) {
    await page.click(`.preset-card[data-id="${id}"]`);
    await page.waitForTimeout(300);
    const before = await page.$$eval('#recList li', (l) => l.length);
    await page.click('#btnRecord');
    await page.waitForTimeout(2000);
    await page.click('#btnRecord');
    await page.waitForFunction((k) => document.querySelectorAll('#recList li').length === k + 1, before);
    out[id] = await page.evaluate(async () => {
      const a = document.querySelector('#recList li a');
      const ab = await (await fetch(a.href)).arrayBuffer();
      const v = new DataView(ab); let pk = 0, ss = 0, cnt = 0;
      for (let i = 44; i < ab.byteLength; i += 2) { const s = v.getInt16(i, true) / 32768; pk = Math.max(pk, Math.abs(s)); ss += s * s; cnt++; }
      return { peak: +pk.toFixed(3), rmsDb: +(10 * Math.log10(ss / cnt)).toFixed(1) };
    });
  }
  // preset do usuário
  await page.click('.preset-card[data-id="travis"]');
  await page.fill('#sl_retune', '120'); await page.dispatchEvent('#sl_retune', 'input');
  const modified = await page.$eval('.preset-card[data-id="travis"]', (e) => e.classList.contains('modified'));
  await page.click('#btnSaveUser');
  await page.click('.preset-card[data-id="tpain"]');
  await page.click('#btnLoadUser');
  const loaded = await page.evaluate(() => ({ retune: window.__voztune.state.retune, preset: window.__voztune.state.preset, revMix: window.__voztune.state.revMix }));
  // notas personalizadas
  await page.click('.note-key[data-pc="1"]');
  const custom = await page.evaluate(() => ({ scale: window.__voztune.state.scale, sel: document.getElementById('selScale').value }));
  // persistência após recarregar
  await page.reload();
  const persisted = await page.evaluate(() => ({ preset: window.__voztune.state.preset, retune: window.__voztune.state.retune, scale: window.__voztune.state.scale }));
  console.log(JSON.stringify({ presets: out, modified, loaded, custom, persisted, errors }, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
