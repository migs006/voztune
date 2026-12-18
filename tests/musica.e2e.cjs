/*
 * Seção Música no Chromium (Playwright), usando o build da raiz: importar uma música,
 * presets, tocar, comparar com o original, controles, exportar WAV e MP3, cancelar,
 * guardar entre visitas e a Biblioteca.
 *   npm run build && node tests/musica.e2e.cjs
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serve, checker } = require('./web.cjs');
const { encodeWav } = require('../js/wav.js');

const C = checker();
const check = C.check;
const SR = 44100;

/** Música de teste (6 s, estéreo): bumbo grave a cada 0,5 s, um acorde no meio e chiado de chimbal. */
function testSong() {
  const n = 6 * SR;
  const L = new Float32Array(n), R = new Float32Array(n);
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
  for (let i = 0; i < n; i++) {
    const t = i / SR, tb = t % 0.5;
    const kick = 0.45 * Math.exp(-tb / 0.18) * Math.sin(2 * Math.PI * (50 * tb + 40 * 0.03 * (1 - Math.exp(-tb / 0.03))));
    const chord = 0.08 * (Math.sin(2 * Math.PI * 440 * t) + Math.sin(2 * Math.PI * 554.37 * t) + Math.sin(2 * Math.PI * 659.25 * t));
    const th = t % 0.25, hat = 0.05 * Math.exp(-th / 0.02) * rnd();
    L[i] = kick + chord + hat * 1.2;
    R[i] = kick + chord * 0.8 + hat * 0.6;
  }
  return { L, R };
}

/** Lê um WAV de 16 bits estéreo. */
function readWav(buf) {
  const ch = buf.readUInt16LE(22), sr = buf.readUInt32LE(24);
  let p = 12;
  while (buf.toString('ascii', p, p + 4) !== 'data') p += 8 + buf.readUInt32LE(p + 4);
  const len = buf.readUInt32LE(p + 4) / 2 / ch, o = p + 8;
  const L = new Float32Array(len), R = new Float32Array(len);
  for (let i = 0; i < len; i++) { L[i] = buf.readInt16LE(o + i * 2 * ch) / 32768; R[i] = buf.readInt16LE(o + i * 2 * ch + 2) / 32768; }
  return { sr, L, R };
}

/** Amplitude de uma frequência (1 s a 3 s do arquivo). */
const tone = (x, f) => { let re = 0, im = 0; for (let i = SR; i < 3 * SR; i++) { re += x[i] * Math.cos(2 * Math.PI * f * i / SR); im += x[i] * Math.sin(2 * Math.PI * f * i / SR); } return Math.hypot(re, im); };

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'voztune-musica-'));
  const song = testSong();
  const songFile = path.join(tmp, 'Música de teste.wav');
  fs.writeFileSync(songFile, Buffer.from(await encodeWav(song.L, song.R, SR).arrayBuffer()));

  const srv = await serve();
  const URL = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch({
    env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const state = () => page.evaluate(() => {
    const s = window.__voztune.getState().data;
    return { music: s.music, audio: s.audio.map((a) => ({ id: a.id, kind: a.kind, name: a.name })), history: s.history };
  });
  const player = (expr) => page.evaluate(`(() => { const p = window.__voztune.musicPlayer; return ${expr}; })()`);

  await page.goto(URL);
  await page.waitForSelector('.drop');
  await page.evaluate(() => window.__voztune.storageReady);

  console.log('\n== página Música');
  const nav = page.locator('.sidebar .nav-item', { hasText: 'Música' });
  check('item "Música" na barra lateral', await nav.count() === 1);
  await nav.click();
  await page.waitForSelector('h1:has-text("Música")');
  check('endereço #/musica', page.url().endsWith('#/musica'));
  check('lista vazia avisa para importar', await page.locator('.empty', { hasText: 'Nenhuma música ainda' }).isVisible());

  await page.setInputFiles('input[aria-label="Arquivo de música"]', songFile);
  await page.waitForURL(/#\/musica\/m_/);
  await page.waitForSelector('.mu-player .play-btn:not([disabled])', { timeout: 20000 });
  let st = await state();
  const m0 = st.music[0];
  check('importar cria a música e abre o editor dela', st.music.length === 1 && page.url().endsWith('#/musica/' + m0.id));
  check('nome da música vem do arquivo', m0.name === 'Música de teste');
  const au = st.audio.find((a) => a.id === m0.audioId);
  check('o áudio vai para a Biblioteca como "Música"', au && au.kind === 'music');
  check('começa no preset Original (sem efeitos)', m0.preset === 'original' && m0.settings.bass === 0 && m0.settings.speed === 1);
  check('contexto de áudio na taxa do arquivo', await player('p.ctx.sampleRate') === SR);

  console.log('\n== presets');
  await page.locator('.mu-preset', { hasText: 'Grave estourado' }).click();
  st = await state();
  let s = st.music[0].settings;
  check('"Grave estourado": grave +14 dB em 40 Hz, teto estourado', st.music[0].preset === 'estourado' && s.bass === 14 && s.bassFreq === 40 && s.loud === 'clip');
  check('o botão do preset fica marcado', await page.locator('.mu-preset.on').innerText().then((t) => t.includes('Grave estourado')));
  check('o seletor de teto mostra "Estourado"', await page.getByRole('button', { name: 'Estourado', exact: true }).getAttribute('aria-pressed') === 'true');

  console.log('\n== tocar e comparar');
  await page.getByRole('button', { name: 'Tocar' }).click();
  await page.waitForTimeout(1500);
  check('tocando', await player('p.playing') === true);
  const pos1 = await player('p.position()');
  check('a posição anda (descontando o atraso dos efeitos)', pos1 > 0.9 && pos1 < 1.6, pos1.toFixed(2) + ' s');
  const lvl = await player('p.outputLevel()');
  check('sai som', lvl > -20, lvl.toFixed(1) + ' dBFS');
  const lowBins = await page.evaluate(() => {
    const p = window.__voztune.musicPlayer, a = p.analyser, d = new Float32Array(a.frequencyBinCount);
    a.getFloatFrequencyData(d);
    const hz = p.ctx.sampleRate / a.fftSize;
    let lo = -200, mid = -200;
    for (let i = 0; i < d.length; i++) { const f = i * hz; if (f > 35 && f < 70) lo = Math.max(lo, d[i]); if (f > 400 && f < 700) mid = Math.max(mid, d[i]); }
    return { lo, mid };
  });
  check('no analisador o grave fica bem acima do acorde', lowBins.lo - lowBins.mid > 6, `${(lowBins.lo - lowBins.mid).toFixed(1)} dB`);
  await page.getByRole('button', { name: 'Original', exact: true }).click();
  check('"Original" liga a comparação', await player('p.comparing') === true);
  await page.keyboard.press('b');
  check('tecla B volta para "Com efeitos"', await player('p.comparing') === false);
  await page.keyboard.press('Space');
  check('Espaço pausa', await player('p.playing') === false);
  const posP = await player('p.position()');
  await page.waitForTimeout(300);
  check('pausado, a posição fica parada', Math.abs(await player('p.position()') - posP) < 1e-6);

  console.log('\n== controles');
  await page.locator('#mk-bass').focus();
  await page.keyboard.press('ArrowUp');
  st = await state();
  check('mexer num controle: grave +14,5 dB e o preset vira personalizado', st.music[0].settings.bass === 14.5 && st.music[0].preset === '');
  await page.locator('#mk-eq0').focus();
  await page.keyboard.press('ArrowDown');
  check('equalizador 60 Hz −0,5 dB', (await state()).music[0].settings.eq[0] === -0.5);
  await page.getByRole('switch', { name: /Manter o tom/ }).click();
  check('"Manter o tom" ligado', (await state()).music[0].settings.keepPitch === true);
  await page.getByRole('switch', { name: /Manter o tom/ }).click();
  await page.getByRole('button', { name: 'Limpo', exact: true }).click();
  check('teto "Limpo"', (await state()).music[0].settings.loud === 'limit');

  console.log('\n== exportar');
  await page.locator('.mu-preset', { hasText: 'Grave pesado limpo' }).click();
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  await page.waitForSelector('.modal');
  await page.getByRole('button', { name: 'WAV · 16 bits' }).click();
  let [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: 'Exportar WAV' }).click()]);
  const wavPath = path.join(tmp, 'out.wav');
  await dl.saveAs(wavPath);
  await page.waitForSelector('button:has-text("Concluir")');
  check('nome do arquivo com o preset', dl.suggestedFilename() === 'Música de teste (Grave pesado limpo).wav', dl.suggestedFilename());
  const w = readWav(fs.readFileSync(wavPath));
  check('WAV na taxa do arquivo, com o tamanho da música (+50 ms)', w.sr === SR && w.L.length === song.L.length + Math.round(0.05 * SR), `${w.L.length} quadros`);
  let pk = 0;
  for (let i = 0; i < w.L.length; i++) pk = Math.max(pk, Math.abs(w.L[i]), Math.abs(w.R[i]));
  check('grave pesado limpo: pico até −1 dBFS', 20 * Math.log10(pk) <= -0.9, (20 * Math.log10(pk)).toFixed(2) + ' dBFS');
  // energia em 40–60 Hz (bumbo) contra o acorde (440 Hz), antes e depois
  const lowVsChord = (x) => { let lo = 0; for (let f = 40; f <= 60; f += 2) lo += tone(x, f) ** 2; return 10 * Math.log10(lo / tone(x, 440) ** 2); };
  const gain = lowVsChord(w.L) - lowVsChord(song.L);
  // (o limitador abaixa os picos do bumbo, então no arquivo sobe menos que os +11 dB do filtro)
  check('o grave subiu em relação ao resto', gain > 5 && gain < 14, `+${gain.toFixed(1)} dB`);
  // sem atraso: o primeiro bumbo começa no começo do arquivo
  let first = -1;
  for (let i = 0; i < w.L.length; i++) if (Math.abs(w.L[i]) > 0.05) { first = i; break; }
  check('sem atraso no começo do arquivo', first >= 0 && first < 0.01 * SR, `primeiro som em ${(first / SR * 1000).toFixed(1)} ms`);
  await page.getByRole('button', { name: 'Concluir' }).click();
  st = await state();
  check('exportação no histórico, ligada à música', st.history.length === 1 && st.history[0].projectId === m0.id && st.history[0].preset === 'Grave pesado limpo');

  // acelerada em MP3: duração dividida pela velocidade
  await page.locator('.mu-preset', { hasText: 'Acelerada' }).click();
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  await page.getByRole('button', { name: 'MP3 · 320 kbps' }).click();
  [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: 'Exportar MP3' }).click()]);
  check('MP3 exportado', /\.mp3$/.test(dl.suggestedFilename()));
  await page.waitForSelector('button:has-text("Concluir")');
  st = await state();
  const h = st.history[0];
  check('acelerada (125%): a duração cai para 80%', Math.abs(h.duration - (6 / 1.25 + 0.05)) < 0.01, h.duration.toFixed(3) + ' s');
  await page.getByRole('button', { name: 'Concluir' }).click();

  // tom: exportar com o Signalsmith carregado
  await page.locator('.mu-preset', { hasText: 'Original' }).click();
  await page.locator('#mk-semis').focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowUp');
  check('tom +12', (await state()).music[0].settings.semis === 12);
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  await page.getByRole('button', { name: 'WAV · 16 bits' }).click();
  [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: 'Exportar WAV' }).click()]);
  await dl.saveAs(wavPath);
  const wp = readWav(fs.readFileSync(wavPath));
  // o acorde em Lá (440 Hz) vai para 880 Hz: compara a energia nas duas frequências
  check('tom +12 no arquivo: 440 Hz vira 880 Hz', tone(wp.L, 880) > 5 * tone(wp.L, 440), `${tone(wp.L, 880).toFixed(0)} x ${tone(wp.L, 440).toFixed(0)}`);
  await page.getByRole('button', { name: 'Concluir' }).click();

  // cancelar no meio
  let downloads = 0;
  page.on('download', () => { downloads++; });
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  await page.getByRole('button', { name: 'MP3 · 320 kbps' }).click();
  const before = (await state()).history.length;
  await page.getByRole('button', { name: 'Exportar MP3' }).click();
  await page.getByRole('button', { name: 'Cancelar exportação' }).click();
  await page.waitForTimeout(1500);
  check('cancelar: nada baixado nem guardado', downloads === 0 && (await state()).history.length === before);
  check('cancelar: a janela volta ao início', await page.getByRole('button', { name: 'Exportar MP3' }).isEnabled());
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal', { state: 'detached' });

  console.log('\n== sair, voltar e Biblioteca');
  await page.goto(URL + '#/');
  await page.waitForTimeout(300);
  check('sair da página para o som e suspende o contexto', await player('p.playing') === false && await player('p.ctx.state') === 'suspended');
  await page.reload();
  await page.waitForSelector('.sidebar');
  st = await state();
  check('a música e os ajustes ficam guardados', st.music.length === 1 && st.music[0].settings.semis === 12);
  await page.goto(URL + '#/musica');
  check('a lista mostra a música', await page.locator('.table .cell-title', { hasText: 'Música de teste' }).count() === 1);
  await page.goto(URL + '#/biblioteca');
  await page.getByRole('button', { name: 'Músicas' }).click();
  check('filtro "Músicas" na Biblioteca', await page.locator('.table tbody tr').count() === 1);
  check('a Biblioteca diz onde o áudio é usado', await page.locator('.cell-sub', { hasText: '1 música da seção Música' }).count() === 1);
  // apagar o áudio: a música fica sem áudio, sem quebrar
  await page.evaluate((id) => window.__voztune.actions.deleteAudio(id), m0.audioId);
  st = await state();
  check('apagar o áudio solta a música', st.music[0].audioId === null);
  await page.goto(URL + '#/musica/' + m0.id);
  check('editor avisa que o áudio sumiu', await page.locator('.empty', { hasText: 'Áudio não encontrado' }).isVisible());

  check('nenhum erro na página', errors.length === 0, errors.join(' | '));
  await browser.close();
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${C.oks} ok, ${C.fails} falhas`);
  process.exit(C.fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
