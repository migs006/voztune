/*
 * Testes no navegador do menu por função, da página Synths e da mesa de DJ.
 *   node tests/dj.e2e.cjs
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serve, checker } = require('./web.cjs');

const C = checker(), check = C.check;
const SHOTS = process.env.SHOTS;

/** WAV mono de 16 bits com um tique grave por batida. */
function beatWav(bpm, sec, off) {
  const sr = 44100, n = sec * sr, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  let k = 0;
  for (let t = off; t < sec; t += 60 / bpm, k++) {
    const s = Math.round(t * sr), g = k % 4 ? 0.45 : 0.8;
    for (let i = 0; i < 0.2 * sr && s + i < n; i++) b.writeInt16LE(Math.round(32000 * g * Math.exp(-i / (0.05 * sr)) * Math.sin(2 * Math.PI * 60 * i / sr)), 44 + 2 * (s + i));
  }
  return b;
}

(async () => {
  const srv = await serve();
  const URL = `http://127.0.0.1:${srv.address().port}/`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dj-'));
  const f1 = path.join(dir, 'Batida de cento e vinte.wav');
  fs.writeFileSync(f1, beatWav(120, 40, 0.3));
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const wait = (ms) => page.waitForTimeout(ms);
  const dj = (expr) => page.evaluate(`(() => { const dj = window.__youtune.dj, k = dj.decks; return ${expr}; })()`);
  const shot = async (n) => { if (SHOTS) { await page.screenshot({ path: path.join(SHOTS, n + '.png') }); } };
  const btn = (name, exact = true) => page.getByRole('button', { name, exact });
  const deck = (n) => page.locator(`.dj-deck[data-deck="${n}"]`);

  await page.goto(URL);
  await page.waitForSelector('.drop');
  await page.evaluate(() => window.__youtune.storageReady);

  console.log('\n== menu por função');
  const items = await page.locator('.nav-item .nav-text').allTextContents();
  check('funções primeiro, depois o resto', items.join('|') === 'Auto-Tune|Synths|Modificar música|Mesa de DJ|Meus projetos|Biblioteca|Configurações', items.join(', '));
  check('Auto-Tune é a página que abre', await page.locator('.nav-item.active').textContent() === 'Auto-Tune');

  console.log('\n== página Synths');
  await page.locator('.nav-item', { hasText: 'Synths' }).click();
  await page.waitForSelector('.synths .sk-piano');
  check('endereço #/synths', page.url().endsWith('#/synths'));
  check('sem o knob "Na voz" (não há voz aqui)', await page.locator('.synths #sy-voice').count() === 0 && await page.locator('.synths #sy-keys').count() === 1);
  await page.locator('.synths .preset-btn').click();
  await page.locator('.menu .preset-opt').nth(3).click();
  const sound = await page.locator('.synths .preset-btn-name').textContent();
  await page.getByLabel('BPM', { exact: true }).fill('100'); await page.keyboard.press('Enter');
  await btn('Gravar').click();
  await page.waitForSelector('.sk-rec.on');
  await page.keyboard.down('a'); await wait(300); await page.keyboard.up('a');
  await page.keyboard.down('d'); await wait(300); await page.keyboard.up('d');
  await btn('Parar').click();
  await page.waitForSelector('.synths-take audio', { timeout: 20000 });
  await btn('Salvar na Biblioteca').click();
  await page.waitForSelector('.synths-take button:has-text("Salvo")');
  const syn = await page.evaluate(async () => {
    const a = window.__youtune.getState().data.audio[0], b = await window.__youtune.blobs.get(a.id);
    const c = new OfflineAudioContext(2, 1, 44100), buf = await c.decodeAudioData(await b.arrayBuffer()), x = buf.getChannelData(0);
    let p = 0, first = -1; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > p) p = v; if (first < 0 && v > 0.01) first = i / 44100; }
    return { p, first, dur: a.duration, name: a.name };
  });
  check('gravação do teclado vira áudio na Biblioteca', syn.p > 0.05 && syn.first < 0.3 && syn.dur > 0.6, JSON.stringify(syn));
  await shot('synths');
  await page.reload(); await page.waitForSelector('.synths .preset-btn-name');
  check('som e BPM lembrados', await page.locator('.synths .preset-btn-name').textContent() === sound && await page.getByLabel('BPM', { exact: true }).inputValue() === '100', sound);

  console.log('\n== mesa de DJ: carregar');
  await page.locator('.nav-item', { hasText: 'Mesa de DJ' }).click();
  await page.waitForSelector('.dj-console');
  check('decks vazios com os botões desligados', await deck(1).getByRole('button', { name: 'Tocar deck 1' }).isDisabled() && await deck(2).getByRole('button', { name: 'Sync' }).isDisabled());
  await shot('dj-vazia');
  await deck(1).getByRole('button', { name: 'Escolher música' }).click();
  await page.setInputFiles('input[aria-label="Arquivo do deck 1"]', f1);
  await page.waitForFunction(() => window.__youtune.dj.decks[0].duration > 0, null, { timeout: 30000 });
  let t = await dj('k[0].track');
  check('batida achada sozinha', Math.abs(t.bpm - 120) < 0.01 && Math.abs((t.off - 0.3 + 1) % 2 - 1) < 0.012, JSON.stringify(t));
  await deck(2).getByRole('button', { name: 'Escolher música' }).click();
  const t0 = Date.now();
  await page.locator('.beat-pick', { hasText: 'Exemplo 1' }).click();
  await page.waitForFunction(() => window.__youtune.dj.decks[1].duration > 0, null, { timeout: 30000 });
  check('música de exemplo carrega', await dj('k[1].track.bpm') === 124, Date.now() - t0 + ' ms');

  console.log('\n== mesa de DJ: tocar e sincronizar');
  await btn('Tocar deck 1').click();
  await wait(700);
  check('deck 1 toca e a posição anda', await dj('k[0].playing && dj.pos(0) > 0.3'));
  check('o medidor mostra som', await page.evaluate(async () => { let m = 0; for (let i = 0; i < 40; i++) { m = Math.max(m, window.__youtune.dj.masterLevel()); await new Promise((r) => setTimeout(r, 25)); } return m > 0.1; }));
  await deck(2).getByRole('button', { name: 'Sync' }).click();
  check('Sync iguala o BPM', Math.abs(await dj('dj.bpm(1)') - 120) < 1e-6);
  await btn('Tocar deck 2').click();
  await wait(1200);
  const phase = () => dj('(() => { const f = (d) => (dj.pos(d) - k[d].track.off) * k[d].track.bpm / 60; const x = f(0) - f(1); return Math.abs(x - Math.round(x)); })()');
  check('batidas das duas juntas', await phase() < 0.02, String(await phase()));
  await shot('dj-tocando');
  await deck(1).getByRole('slider', { name: 'Velocidade do deck 1' }).focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
  await wait(300);
  check('mudar a velocidade do 1 leva o 2 junto', Math.abs(await dj('dj.bpm(1) - dj.bpm(0)')) < 1e-6 && await dj('dj.bpm(0) > 120.5') && await phase() < 0.03, String(await phase()));

  console.log('\n== mesa de DJ: cue, loop e pads');
  await deck(1).getByRole('button', { name: '4 batidas' }).click();
  await wait(2600);
  check('loop de 4 batidas segura a música', await dj('k[0].loop && dj.pos(0) >= k[0].loop.a - 0.02 && dj.pos(0) <= k[0].loop.b + 0.02 && Math.abs(k[0].loop.b - k[0].loop.a - 2) < 1e-9'));
  await deck(1).getByRole('button', { name: 'Loop pela metade' }).click();
  check('½ corta o loop pela metade', await dj('Math.abs(k[0].loop.b - k[0].loop.a - 1) < 1e-9'));
  await deck(1).getByRole('button', { name: 'Sair' }).click();
  await deck(1).getByRole('button', { name: 'Marcar hot cue A' }).click();
  const hot = await dj('k[0].track.hot[0]');
  check('hot cue marcado em cima da batida', hot !== null && Math.abs(((hot - t.off) * 2) - Math.round((hot - t.off) * 2)) < 1e-6, String(hot));
  await wait(2500);
  await deck(1).getByRole('button', { name: 'Ir para o hot cue A' }).click();
  await wait(100);
  check('hot cue volta ao ponto', Math.abs(await dj('dj.pos(0)') - hot) < 0.6);
  await deck(1).getByRole('button', { name: 'Pular', exact: true }).click();
  const before = await dj('dj.pos(0)');
  await deck(1).getByRole('button', { name: 'Pular 16 batidas' }).click(); await wait(100);
  check('pular 16 batidas anda 8 s', Math.abs(await dj('dj.pos(0)') - before - 8) < 0.5);
  await deck(1).getByRole('button', { name: 'Efeitos', exact: true }).click();
  const roll = deck(1).getByRole('button', { name: 'Repetir ¼' }), box = await roll.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down(); await wait(400);
  check('efeito vale enquanto segura', await dj('dj.held[0].size') === 1);
  await page.mouse.up(); await wait(100);
  check('e sai ao soltar', await dj('dj.held[0].size') === 0);
  await deck(2).getByRole('button', { name: 'Sons', exact: true }).click();
  await deck(2).getByRole('button', { name: 'Tocar Corneta' }).click();
  await btn('Cue do deck 1').click(); await wait(150);
  check('CUE tocando: volta ao ponto e para', await dj('!k[0].playing && Math.abs(dj.pos(0) - k[0].track.cue) < 0.01'), String(await dj('dj.pos(0)')));
  await page.keyboard.down('q'); await wait(300);
  check('CUE segurado (tecla Q) toca', await dj('k[0].playing && k[0].preview && dj.pos(0) > k[0].track.cue + 0.1'));
  await page.keyboard.up('q'); await wait(100);
  check('soltou, volta e para', await dj('!k[0].playing && Math.abs(dj.pos(0) - k[0].track.cue) < 0.01'));

  console.log('\n== mesa de DJ: disco, mixer e efeitos');
  const jog = await deck(1).locator('.jog').boundingBox(), cx = jog.x + jog.width / 2, cy = jog.y + jog.height / 2, r = jog.width * 0.4;
  await page.evaluate(() => window.__youtune.dj.seek(0, 10)); await wait(100);
  await page.mouse.move(cx, cy - r); await page.mouse.down(); await wait(80);
  for (let a = 0; a <= 90; a += 5) await page.mouse.move(cx + r * Math.sin(a * Math.PI / 180), cy - r * Math.cos(a * Math.PI / 180));
  await wait(200); await page.mouse.up(); await wait(100);
  check('girar o disco 1/4 de volta anda 0,45 s', Math.abs(await dj('dj.pos(0)') - 10.45) < 0.05, String(await dj('dj.pos(0)')));
  await page.evaluate(() => window.__youtune.dj.setX(-100)); await wait(400);
  check('crossfader no deck 1 (parado): silêncio, com o 2 tocando', await dj('k[1].playing') && await page.evaluate(async () => { let m = 0; for (let i = 0; i < 30; i++) { m = Math.max(m, window.__youtune.dj.masterLevel()); await new Promise((r) => setTimeout(r, 25)); } return m < 0.002; }));
  await page.locator('.dj-x .fader').dblclick(); check('duplo clique centraliza', await dj('dj.x') === 0);
  for (const fx of ['Delay', 'Reverb', 'Flanger', 'Eco']) await page.locator('.dj-fx .seg').first().getByRole('button', { name: fx, exact: true }).click();
  await page.locator('.dj-fx-on').click();
  check('efeito no ritmo liga', await dj('dj.fx.on && dj.fx.type === "echo"'));
  await btn('Gravar mixagem').click(); await wait(1800);
  await btn('Sair com eco').click(); await wait(900);
  check('Sair com eco para a música', await dj('!k[1].playing && !dj.fx.on'));
  await page.locator('.dj-rec').click();
  await page.waitForFunction(() => window.__youtune.getState().data.audio[0].name.startsWith('Mixagem'), null, { timeout: 10000 });
  const mix = await page.evaluate(async () => {
    const a = window.__youtune.getState().data.audio[0], b = await window.__youtune.blobs.get(a.id);
    const buf = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await b.arrayBuffer()), x = buf.getChannelData(0);
    let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); return { p, dur: buf.duration, ch: buf.numberOfChannels };
  });
  check('mixagem gravada em estéreo na Biblioteca', mix.p > 0.1 && mix.p <= 1 && mix.ch === 2 && mix.dur > 2, JSON.stringify(mix));
  await btn('Mic').click(); await page.waitForFunction(() => window.__youtune.dj.mic.on); await shot('dj-mic');

  console.log('\n== ajustar batida');
  await deck(1).getByRole('button', { name: 'Ajustar batida' }).click();
  await btn('½').last().click(); check('metade do BPM', await dj('k[0].track.bpm') === 60);
  await page.getByLabel('BPM (batidas por minuto)').fill('120'); await page.keyboard.press('Enter');
  check('BPM digitado', await dj('k[0].track.bpm') === 120);
  await shot('dj-batida');
  await page.keyboard.press('Escape');

  console.log('\n== sair, voltar e recarregar');
  await btn('Tocar deck 1').click(); await wait(200);
  await page.locator('.nav-item', { hasText: 'Biblioteca' }).click(); await wait(700);
  check('sair da mesa pausa e desliga o motor e o microfone', await dj('!k[0].playing && !dj.mic.on && dj.ctx.state === "suspended"'));
  await page.locator('.nav-item', { hasText: 'Mesa de DJ' }).click();
  check('a música continua no deck', await deck(1).locator('.dj-name').textContent() === 'Batida de cento e vinte');
  await btn('Tocar deck 1').click(); await wait(400);
  check('e volta a tocar', await dj('k[0].playing && dj.ctx.state === "running"'));
  await page.evaluate(() => window.__youtune.flushSave());
  await page.reload(); await page.waitForSelector('.dj-console');
  await deck(1).getByRole('button', { name: 'Escolher música' }).click();
  await page.locator('.beat-pick', { hasText: 'Batida de cento' }).click();
  await page.waitForFunction(() => window.__youtune.dj.decks[0].duration > 0);
  check('hot cue e batida guardados com a música', Math.abs(await dj('k[0].track.hot[0]') - hot) < 1e-9 && await dj('k[0].track.bpm') === 120);

  console.log('\n== telas menores');
  for (const [w, h] of [[1100, 800], [800, 1100], [360, 740]]) {
    await page.setViewportSize({ width: w, height: h }); await wait(300);
    const over = await page.evaluate(() => { const m = document.querySelector('.main'); return m.scrollWidth - m.clientWidth; });
    check(`${w}px: nada passa da largura da tela`, over <= 0, String(over));
    await shot('dj-' + w);
  }
  await page.locator('.dj-tabs').getByRole('button', { name: 'Mixer' }).click(); await wait(400);
  check('celular: aba Mixer', await page.locator('.dj-mixer').isVisible() && !(await deck(1).isVisible()));
  await shot('dj-360-mixer');
  const nav = await page.locator('.sidebar').evaluate((el) => Array.from(el.querySelectorAll('.nav-item, .new-btn')).map((x) => x.getBoundingClientRect()).every((b) => b.left >= 0 && b.right <= innerWidth && b.width >= 32));
  check('celular: menu de baixo cabe inteiro', nav);
  await page.goto(URL + '#/synths'); await page.waitForSelector('.synths'); await wait(400); await shot('synths-360');

  check('nenhum erro no console', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close(); srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${C.oks} ok, ${C.fails} falhas`);
  process.exit(C.fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
