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
  await page.evaluate(() => window.__youtune.actions.setPrefs({ stems: 'no' }));   // a pergunta da separação tem os seus testes no fim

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
  const lead = 'dj.pos(0) - dj.ctx.currentTime * (1 + k[0].tempo / 100)', before = await dj(lead);   // desconta o tempo que correu
  await deck(1).getByRole('button', { name: 'Pular 16 batidas' }).click(); await wait(100);
  check('pular 16 batidas anda 8 s', Math.abs(await dj(lead) - before - 8) < 0.1, String(await dj(lead) - before));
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

  console.log('\n== os dois vídeos, passo a passo');
  const set = (code) => page.evaluate(`(async () => { const dj = window.__youtune.dj, k = dj.decks; ${code} })()`);
  const level = (d, ms = 700) => page.evaluate(async ([d, ms]) => { let m = 0; for (const e = performance.now() + ms; performance.now() < e;) { m = Math.max(m, d < 0 ? window.__youtune.dj.masterLevel() : window.__youtune.dj.deckLevel(d)); await new Promise((r) => setTimeout(r, 15)); } return m; }, [d, ms]);
  const beatAt = (d) => dj(`(dj.pos(${d}) - k[${d}].track.off) * k[${d}].track.bpm / 60`);
  // espera o deck chegar a uma fração da batida, para apertar adiantado ou atrasado de propósito
  const untilFrac = (d, lo, hi) => page.waitForFunction(([d, lo, hi]) => { const dj = window.__youtune.dj, k = dj.decks[d], b = (dj.pos(d) - k.track.off) * k.track.bpm / 60, f = b - Math.floor(b); return f >= lo && f <= hi; }, [d, lo, hi], { polling: 5 });
  await set('for (const d of [0, 1]) { if (k[d].playing) await dj.play(d); dj.exitLoop(d); for (let i = 0; i < 8; i++) dj.clearHot(d, i); } dj.setTempo(0, 0); dj.setPads(0, "hot"); dj.setPads(1, "hot"); if (!k[1].sync) dj.toggleSync(1); dj.setX(0); const b = 60 / k[1].track.bpm; dj.seek(0, k[0].track.off + 8); dj.seek(1, k[1].track.off + 80 * b); k[1].track.cue = k[1].track.off + 80 * b;');
  await wait(150);
  await page.evaluate(() => document.activeElement.blur());
  // vídeo 1: hot cue batido 3 vezes no ritmo, depois Tocar no 2 e volume do 1 no chão
  await page.keyboard.press('1');
  const mark = await dj('k[0].track.hot[0]');
  await page.keyboard.press('1'); await wait(300);
  check('hot cue com a música parada já sai tocando', await dj('k[0].playing') && await page.locator('.dj-wave[data-deck="1"] .dj-status').textContent() === 'Hot cue A');
  let held = true;
  for (let n = 0; n < 3; n++) {
    await wait(700); const a = await beatAt(0); await page.keyboard.press('1'); await wait(120);
    const p = await dj('dj.pos(0)'), b = await beatAt(0);
    held = held && Math.abs(p - mark) < 0.75 && b < a;
  }
  check('vídeo 1: bater o hot cue várias vezes volta sempre ao ponto', held);
  await page.keyboard.press('p'); await page.keyboard.press('s'); await wait(400);
  check('vídeo 1: deck 2 entra na batida do 1', await dj('k[1].playing') && await phase() < 0.03, String(await phase()));
  check('vídeo 1: volume do 1 cortado, música correndo por baixo', await dj('k[0].cut && k[0].playing && !dj.audible(0)') && await page.getByRole('slider', { name: 'Volume do deck 1' }).getAttribute('aria-valuenow') === '0');
  await set('dj.toggleCut(1)'); await wait(600);
  check('cortar cala o som de verdade', await level(-1) < 0.002 && await level(0) > 0.05);
  await set('dj.toggleCut(1)');
  // vídeo 2: loop de 4 no deck 2, metade, depois hot cue A no 1 e corte do 2
  await set('await dj.play(0); dj.seek(0, k[0].track.hot[0]); if (k[0].cut) dj.toggleCut(0);');
  for (const [lo, hi, name] of [[0.62, 0.85, 'adiantado'], [0.1, 0.35, 'atrasado']]) {
    await untilFrac(1, lo, hi);
    const [b, a] = await dj('(() => { const b = (dj.pos(1) - k[1].track.off) * k[1].track.bpm / 60; dj.autoLoop(1, 4); return [b, (k[1].loop.a - k[1].track.off) * k[1].track.bpm / 60]; })()');
    check(`vídeo 2: "4 batidas" apertado ${name} pega a batida mais próxima`, Math.abs(a - Math.round(b)) < 1e-6, `${b.toFixed(2)} -> ${a}`);
    if (name === 'adiantado') await set('dj.exitLoop(1)');
  }
  await wait(2300);
  check('vídeo 2: a onda diz o tamanho do loop', await page.locator('.dj-wave[data-deck="2"] .dj-status').textContent() === 'Loop: 4 batidas');
  await page.keyboard.press('u'); await wait(1300);
  check('vídeo 2: ½ deixa o loop com 2 batidas', await page.locator('.dj-wave[data-deck="2"] .dj-status').textContent() === 'Loop: 2 batidas' && await dj('dj.pos(1) >= k[1].loop.a - 0.02 && dj.pos(1) <= k[1].loop.b + 0.02'));
  await page.keyboard.press('1'); await page.keyboard.press('l'); await wait(400);
  check('vídeo 2: hot cue A do 1 toca e o 2 fica sem volume, ainda em loop', await dj('k[0].playing && dj.audible(0) && k[1].cut && k[1].playing && !!k[1].loop') && await level(-1) > 0.05);
  await shot('dj-video2');
  await btn('Voltar o volume do deck 2').click();
  check('Voltar devolve o volume onde estava', await dj('!k[1].cut && k[1].fader === 100'));
  await page.keyboard.press('i'); check('I sai do loop', await dj('k[1].loop === null'));
  await set('for (const d of [0, 1]) if (k[d].playing) await dj.play(d);');

  console.log('\n== sons da pessoa nos pads');
  const f2 = path.join(dir, 'Meu grito.wav'), f3 = path.join(dir, 'Longo.wav');
  fs.writeFileSync(f2, beatWav(120, 3, 0)); fs.writeFileSync(f3, beatWav(120, 61, 0));
  await deck(1).getByRole('button', { name: 'Sons', exact: true }).click();
  const pads = await deck(1).locator('.pad').evaluateAll((l) => l.map((x) => x.getAttribute('aria-label')));
  check('8 sons prontos e 4 lugares vazios', pads.join('|') === 'Tocar Corneta|Tocar Sirene|Tocar Subida|Tocar Impacto|Tocar Trovão|Tocar Águia|Tocar Espada|Tocar Risada|Colocar um som no pad 9|Colocar um som no pad 10|Colocar um som no pad 11|Colocar um som no pad 12', pads.join('|'));
  await page.evaluate(() => document.activeElement.blur());
  for (const [i, key] of [[4, 'z'], [5, 'x'], [6, 'c'], [7, 'v']]) {
    const name = await dj(`dj.getSound(${i}).then(({ buf }) => { const x = buf.getChannelData(0); let pk = 0, on = 0; for (const v of x) pk = Math.max(pk, Math.abs(v)); while (Math.abs(x[on]) < pk * 0.25) on++; return [buf.duration, pk, on / buf.sampleRate]; })`);
    await page.keyboard.down(key); const v = await level(-1, 500); await page.keyboard.up(key);
    check(`tecla ${key.toUpperCase()} toca ${['Trovão', 'Águia', 'Espada', 'Risada'][i - 4]}, forte e sem demora`, v > 0.1 && name[1] > 0.7 && name[1] < 1.05 && name[2] < 0.2, `${v.toFixed(2)} ${name.map((q) => q.toFixed(2))}`);
    await set(`dj.stopSound(${i})`); await wait(120);
  }
  // trocar um som que já vem na mesa
  await deck(1).getByRole('button', { name: 'Tocar Risada' }).hover();
  await deck(1).getByRole('button', { name: 'Trocar o som do pad 8' }).click();
  const f4 = path.join(dir, 'Minha risada.wav'); fs.copyFileSync(f2, f4);
  await page.setInputFiles('input[aria-label="Arquivo do pad 8"]', f4);
  await deck(1).getByRole('button', { name: 'Tocar Minha risada' }).waitFor();
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('v'); await wait(150);
  check('som da mesa trocado pelo da pessoa, com os 4 lugares ainda livres', await dj('dj.soundOn(7) && dj.voices.get(7).src.buffer.duration > 2.9') && await deck(1).locator('.pad.empty').count() === 4 && await deck(1).locator('.pad').count() === 12);
  await shot('dj-troca');
  await deck(1).getByRole('button', { name: 'Trocar o som do pad 8' }).click(); await btn('Voltar para "Risada"').click();
  await page.keyboard.press('v'); await wait(150);
  check('volta ao som original', await deck(1).getByRole('button', { name: 'Tocar Risada' }).count() === 1 && await dj('dj.voices.get(7).src.buffer.duration < 2.9'));
  await set('dj.stopSound(7); dj.setSlot(6, window.__youtune.getState().data.audio.find((a) => a.name === "Minha risada").id)'); await wait(150);
  await btn('Colocar um som no pad 9').first().click();
  await page.setInputFiles('input[aria-label="Arquivo do pad 9"]', f2);
  await deck(1).getByRole('button', { name: 'Tocar Meu grito' }).waitFor();
  await deck(1).getByRole('button', { name: 'Tocar Meu grito' }).click();
  check('o som escolhido toca', await level(-1) > 0.1 && await dj('dj.soundOn(8)'));
  await deck(1).getByRole('button', { name: 'Tocar Meu grito' }).click(); await wait(250);
  check('apertar de novo para o som comprido', !(await dj('dj.soundOn(8)')) && await level(-1, 400) < 0.002);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Shift+1'); await wait(200);
  check('Shift+1 toca o pad 9', await dj('dj.soundOn(8)'));
  await btn('Colocar um som no pad 10').first().click();
  await page.setInputFiles('input[aria-label="Arquivo do pad 10"]', f3);
  await page.locator('.toast', { hasText: 'mais de 60 segundos' }).waitFor();
  check('som longo demais é recusado com aviso', await dj('dj.slot(9)') === null && !(await page.evaluate(() => window.__youtune.getState().data.audio.some((a) => a.name === 'Longo'))));
  await shot('dj-sons');
  await deck(2).getByRole('button', { name: 'Sons', exact: true }).click();
  await deck(2).getByRole('button', { name: 'Trocar o som do pad 9' }).click();
  await btn('Tirar deste pad').click();
  check('tirar do pad não apaga da Biblioteca', await dj('dj.slot(8)') === null && await page.evaluate(() => window.__youtune.getState().data.audio.some((a) => a.name === 'Meu grito' && a.kind === 'sound')));
  await deck(2).getByRole('button', { name: 'Colocar um som no pad 9' }).click();
  await page.locator('.beat-pick', { hasText: 'Meu grito' }).click();
  await set('dj.setPads(0, "hot"); dj.setPads(1, "hot"); dj.clearHot(0, 0); k[0].track.hot[0] = ' + hot + '; dj.setGrid(0, {}); await dj.play(1);');
  await wait(300);

  console.log('\n== atalhos à vista');
  await page.evaluate(() => document.activeElement.blur());
  await set('for (const d of [0, 1]) dj.exitLoop(d); if (k[0].sync) dj.toggleSync(0); if (!k[0].playing) await dj.play(0); if (!k[1].playing) await dj.play(1);'); await wait(200);
  const s0 = await dj('k[1].sync'); await page.keyboard.press('h'); const s1 = await dj('k[1].sync'); await page.keyboard.press('h');
  check('H liga e desliga o Sync do deck 2', s1 === !s0 && await dj('k[1].sync') === s0);
  await page.keyboard.press('a'); await wait(1200); await page.keyboard.press('d'); await wait(100);
  check('A e D marcam o loop à mão', await dj('!!k[0].loop && k[0].loop.b > k[0].loop.a')); await page.keyboard.press('e');
  await page.keyboard.press('b'); const fxOn = await dj('dj.fx.on'); await page.keyboard.press('b'); check('B liga e desliga o efeito', fxOn && !(await dj('dj.fx.on')));
  await set('for (const d of [0, 1]) if (k[d].sync) dj.toggleSync(d); dj.setTempo(0, 0); dj.setTempo(1, 7); dj.setX(-60);'); await wait(150);
  await page.getByRole('button', { name: 'BeatSync' }).click(); await wait(500);
  check('BeatSync: as duas no mesmo BPM e com as batidas juntas', Math.abs(await dj('dj.bpm(0) - dj.bpm(1)')) < 0.01 && await phase() < 0.03, String(await phase()));
  check('BeatSync muda a música mais baixa', await dj('k[1].sync && !k[0].sync && k[0].tempo === 0'));
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('5'); check('5 desliga, sem mudar a velocidade', await dj('!k[0].sync && !k[1].sync && Math.abs(dj.bpm(0) - dj.bpm(1)) < 0.01'));
  await set('dj.setTempo(0, 4); dj.setX(60);'); await page.keyboard.press('5'); await wait(100); check('com o deck 1 mais baixo, é ele que muda', await dj('k[0].sync && !k[1].sync && Math.abs(dj.bpm(0) - dj.bpm(1)) < 0.01'));
  await page.keyboard.press('5'); await set('dj.setTempo(0, 0); dj.setTempo(1, 0); dj.setX(0);');
  {
    const j = await deck(1).locator('.jog').boundingBox(), X = j.x + j.width / 2, Y = j.y + j.height / 2, R = j.width * 0.4;
    const spin = async (deg) => { const n = Math.abs(deg) / 10, at = (i) => ((-90 + (deg / n) * i) * Math.PI) / 180; await page.mouse.move(X, Y - R); await page.mouse.down(); for (let i = 1; i <= n; i++) await page.mouse.move(X + R * Math.cos(at(i)), Y + R * Math.sin(at(i))); await page.mouse.up(); await wait(80); };
    await deck(1).getByRole('button', { name: 'Disco BPM' }).click();
    const b0 = await dj('dj.bpm(0)'), on = await dj('k[0].playing');
    await spin(180); const up = await dj('dj.bpm(0)');
    check('disco BPM: meia volta para a direita soma 5 BPM', Math.abs(up - b0 - 5) < 0.3, `${b0} -> ${up.toFixed(1)}`);
    check('disco BPM: a música não para nem é arrastada', await dj('k[0].playing') === on && !(await dj('k[0].hand')));
    await spin(-360); const low = await dj('dj.bpm(0)');
    check('disco BPM: uma volta para a esquerda tira 10', Math.abs(low - up + 10) < 0.3, low.toFixed(1));
    await spin(-720); check('passa do alcance: ele abre sozinho', await dj('k[0].range > 10 && Math.abs(k[0].tempo) <= k[0].range'), String(await dj('k[0].range + " " + k[0].tempo')));
    await shot('dj-disco-bpm');
    await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('Shift+D'); check('Shift+D volta o disco ao normal', await dj('!k[0].jogBpm'));
    await set('dj.setRange(0, 10); dj.setTempo(0, 0);');
  }
  const caps = await page.evaluate(() => { const l = [...document.querySelectorAll('.dj-kbd')]; return { n: l.length, bad: l.filter((k) => { const r = k.getBoundingClientRect(); const b = k.parentElement.getBoundingClientRect(); return !r.width || parseFloat(getComputedStyle(k).fontSize) < 10 || r.right > b.right + 8 || r.bottom > b.bottom + 10 || r.left < b.left || r.top < b.top; }).length, txt: [...document.querySelectorAll('.dj-deck[data-deck="1"] .dj-kbd')].map((k) => k.textContent).join(' ') }; });
  check('cada função com atalho mostra a tecla', caps.bad === 0 && caps.txt === 'A D E R T F ⇧R ⇧T ⇧D Q W 1 2 3 4 ⇧1 ⇧2 ⇧3 ⇧4', JSON.stringify(caps));
  const fxBar = await page.evaluate(() => { const y = [...document.querySelectorAll('.dj-fx > *')].map((e) => { const r = e.getBoundingClientRect(); return r.y + r.height / 2; }); return Math.max(...y) - Math.min(...y); });
  check('as teclas não quebram a barra de efeitos em duas linhas', fxBar < 12, fxBar.toFixed(0) + ' px');
  await set('for (const d of [0, 1]) if (k[d].sync) dj.toggleSync(d); dj.setPads(0, "fx"); dj.exitLoop(0);'); await wait(150);
  const fr = await deck(1).getByRole('button', { name: /Freio/ }).boundingBox();
  await page.mouse.move(fr.x + 20, fr.y + 10); await page.mouse.down(); await wait(2500);
  const b1 = await dj('k[0].p'); await wait(900); const b2 = await dj('k[0].p'); await page.mouse.up(); await wait(400); const b3 = await dj('k[0].p');
  check('segurar o Freio deixa a música parada; soltar continua dali', b1 === b2 && b3 > b2 + 0.15 && b3 < b2 + 0.9, [b1, b2, b3].map((x) => x.toFixed(2)).join(' '));
  await set('dj.setPads(0, "hot"); if (k[0].playing) await dj.play(0);'); await wait(150);

  console.log('\n== mesa de DJ: disco, mixer e efeitos');
  const jog = await deck(1).locator('.jog').boundingBox(), cx = jog.x + jog.width / 2, cy = jog.y + jog.height / 2, r = jog.width * 0.4;
  await page.evaluate(() => window.__youtune.dj.seek(0, 10)); await wait(100);
  await page.mouse.move(cx, cy - r); await page.mouse.down(); await wait(80);
  for (let a = 0; a <= 90; a += 5) await page.mouse.move(cx + r * Math.sin(a * Math.PI / 180), cy - r * Math.cos(a * Math.PI / 180));
  await wait(200); await page.mouse.up(); await wait(100);
  check('girar o disco 1/4 de volta anda 0,45 s', Math.abs(await dj('dj.pos(0)') - 10.45) < 0.05, String(await dj('dj.pos(0)')));
  const flick = async () => { await page.mouse.move(cx, cy - r); await page.mouse.down(); for (let a = 0; a <= 240; a += 30) await page.mouse.move(cx + r * Math.sin(a * Math.PI / 180), cy - r * Math.cos(a * Math.PI / 180)); await page.mouse.up(); };
  // a posição na tela chega um pouco depois do gesto
  await flick(); await wait(150); const run = []; for (let i = 0; i < 5; i++) { const a = await dj('[dj.pos(0), dj.ctx.currentTime]'); await wait(300); const b = await dj('[dj.pos(0), dj.ctx.currentTime]'); run.push((b[0] - a[0]) / (b[1] - a[1])); }
  check('solto no meio do giro, o disco segue e vai perdendo força', run[0] > 0.3 && run.every((v, i) => !i || v < run[i - 1]), run.map((v) => v.toFixed(2)).join(' '));
  await wait(5000); const p9 = await dj('dj.pos(0)'); await wait(300); check('e para sozinho', await dj('dj.pos(0)') === p9);
  await set('dj.seek(0, 30); await dj.play(0);'); await wait(300);
  await page.mouse.move(cx, cy - r); await page.mouse.down(); for (let a = 0; a <= 240; a += 30) await page.mouse.move(cx - r * Math.sin(a * Math.PI / 180), cy - r * Math.cos(a * Math.PI / 180)); await page.mouse.up();
  const vs = await page.evaluate(async () => { const v = []; for (const e = performance.now() + 2500; performance.now() < e;) { v.push(window.__youtune.dj.decks[0].v); await new Promise((r) => setTimeout(r, 10)); } return v; });
  check('disco jogado para trás com a música tocando: ao contrário, e volta direto no normal', Math.min(...vs) < -0.6 && vs[vs.length - 1] === 1 && !vs.some((v) => v > 0.02 && v < 0.98), Math.min(...vs).toFixed(2));
  await set('await dj.play(0);'); await wait(150);
  await page.evaluate(() => window.__youtune.dj.setX(-100)); await wait(400);
  check('crossfader no deck 1 (parado): silêncio, com o 2 tocando', await dj('k[1].playing') && await page.evaluate(async () => { let m = 0; for (let i = 0; i < 30; i++) { m = Math.max(m, window.__youtune.dj.masterLevel()); await new Promise((r) => setTimeout(r, 25)); } return m < 0.002; }));
  await page.locator('.dj-x .fader').dblclick(); check('duplo clique centraliza', await dj('dj.x') === 0);
  for (const fx of ['Delay', 'Reverb', 'Flanger', 'Eco']) await page.locator('.dj-fx .seg').first().getByRole('button', { name: fx, exact: true }).click();
  await page.locator('.dj-fx-on').click();
  check('efeito no ritmo liga', await dj('dj.fx.on && dj.fx.type === "echo"'));
  await set('dj.seek(1, 20)');   // um trecho cheio: depois de 1:02 a música de exemplo fica quase muda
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
  await page.locator('.dj-wave[data-deck="1"]').getByRole('button', { name: 'Ajustar batida' }).click();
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
  check('a música continua no deck', await page.locator('.dj-wave[data-deck="1"] .dj-name').textContent() === 'Batida de cento e vinte');
  await btn('Tocar deck 1').click(); await wait(400);
  check('e volta a tocar', await dj('k[0].playing && dj.ctx.state === "running"'));
  await page.evaluate(() => window.__youtune.flushSave());
  await page.reload(); await page.waitForSelector('.dj-console');
  await deck(1).getByRole('button', { name: 'Escolher música' }).click();
  await page.locator('.beat-pick', { hasText: 'Batida de cento' }).click();
  await page.waitForFunction(() => window.__youtune.dj.decks[0].duration > 0);
  check('som trocado continua trocado depois de recarregar', await dj('dj.slot(6) && dj.slot(6).name') === 'Minha risada');
  check('som do pad continua depois de recarregar', await dj('dj.slot(8) && dj.slot(8).name') === 'Meu grito');
  check('hot cue e batida guardados com a música', Math.abs(await dj('k[0].track.hot[0]') - hot) < 1e-9 && await dj('k[0].track.bpm') === 120);

  console.log('\n== a mesa inteira na tela, sem rolar');
  for (const [w, h] of [[1366, 768], [1366, 650], [1920, 950], [1440, 800], [1100, 700]]) {
    await page.setViewportSize({ width: w, height: h }); await wait(300);
    const low = await page.evaluate(() => { const top = document.querySelector('.dj-info').getBoundingClientRect().top; return [...document.querySelectorAll('.dj-deck button, .dj-mixer button, .dj-mixer [role=slider], .dj-fx button')].filter((b) => b.getBoundingClientRect().bottom > top + 1).map((b) => b.getAttribute('aria-label') || b.textContent); });
    check(`${w}x${h}: todos os botões aparecem`, low.length === 0, low.slice(0, 4).join(', '));
  }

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

  console.log('\n== acapella e instrumental');
  {
    const p2 = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage(), out = [];
    p2.on('pageerror', (e) => errors.push(e.message)); p2.on('request', (r) => { if (!r.url().startsWith(URL) && /^http/.test(r.url())) out.push(r.url()); });
    const open = async (n) => { await p2.locator(`.dj-deck[data-deck="${n}"]`).getByRole('button', { name: /Escolher música|Trocar/ }).click(); };
    const two = (part) => p2.locator('.dj-deck[data-deck="1"]').getByRole('button', { name: part });
    await p2.goto(URL + '#/dj'); await p2.waitForSelector('.dj-deck');
    await open(1); await p2.locator('.modal .beat-pick').first().click(); await p2.waitForFunction(() => window.__youtune.dj.decks[0].id);
    await two('Acapella').click();
    check('exemplo: explica que não tem voz', await p2.getByText('Os exemplos não têm voz').first().isVisible());
    await open(1); await p2.locator('.modal input[type=file]').setInputFiles(f1);
    await p2.getByRole('button', { name: 'Baixar a IA e ligar' }).waitFor({ timeout: 15000 });
    check('a primeira música pergunta antes de baixar', out.length === 0);
    await p2.getByRole('button', { name: 'Agora não' }).click();
    // finge que a separação já foi feita: a "voz" é a própria música pela metade
    const id = await p2.evaluate(async () => {
      const { dj, blobs } = window.__youtune, id = dj.decks[0].id, sr = dj.frames[0].sr, n = dj.frames[0].len, b = new ArrayBuffer(16 + n * 4), h = new DataView(b);
      h.setUint32(0, 0x31535459, true); h.setUint32(4, sr, true); h.setUint32(8, n, true); h.setFloat32(12, 1, true);
      new Int16Array(b, 16).fill(3000); await blobs.put('s_' + id, new Blob([b])); return id;
    });
    await open(1); await p2.locator('.modal .beat-pick', { hasText: 'Batida de cento' }).click();
    await p2.waitForFunction(() => window.__youtune.dj.decks[0].stem, null, { timeout: 15000 });
    check('"Agora não" vale: não pergunta de novo nem baixa nada', await p2.locator('.modal').count() === 0 && out.length === 0);
    const part = () => p2.evaluate(() => window.__youtune.dj.decks[0].part);
    await two('Acapella').click(); const a = await part(); await two('Instrumental').click(); const b = await part(); await two('Instrumental').click();
    check('botões: acapella, instrumental e de volta', [a, b, await part()].join() === 'voice,inst,full');
    await p2.keyboard.press('Shift+R'); const c1 = await part(); await p2.keyboard.press('Shift+T');
    check('teclas Shift+R e Shift+T', c1 === 'voice' && await part() === 'inst');
    await p2.evaluate(async () => { await navigator.serviceWorker.register('./sw.js'); await navigator.serviceWorker.ready; });
    await p2.reload(); await p2.waitForSelector('.dj-deck');
    check('com o sw.js a página pode usar vários núcleos', await p2.evaluate(() => window.crossOriginIsolated));
    await p2.evaluate((x) => window.__youtune.actions.deleteAudio(x), id);
    check('apagar a música apaga a voz separada', await p2.evaluate(async (x) => !(await window.__youtune.blobs.keys()).includes('s_' + x), id));
  }

  check('nenhum erro no console', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close(); srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${C.oks} ok, ${C.fails} falhas`);
  process.exit(C.fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
