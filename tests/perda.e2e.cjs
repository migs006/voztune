/*
 * Testes no Chromium (Playwright) contra perda de áudio e telas em branco, usando o build da raiz:
 *   áudio da Biblioteca aberto e não salvo, gravação interrompida, lista de projetos ilegível,
 *   excluir o projeto aberto, desfazer depois de trocar o áudio, exemplo sem arquivo, endereço quebrado,
 *   microfone desconectado, análise da voz com erro; e peso: MP3 sob demanda, gravação em mono, memória.
 *   npm run build && node tests/perda.e2e.cjs
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { serve, checker } = require('./web.cjs');

const C = checker();
const check = C.check;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'youtune-perda-'));
  const wav = path.join(dir, 'voz.wav');
  execFileSync('node', [path.join(__dirname, 'make-test-wav.cjs'), wav]);
  const srv = await serve();
  const URL = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [];

  /** Cada cenário começa com o navegador vazio. */
  const scene = async (name, fn) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.grantPermissions(['microphone']);
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    console.log('\n== ' + name);
    try { await fn(page, ctx); } catch (e) { check(name + ': o cenário terminou', false, e.message.split('\n')[0]); }
    await ctx.close();
  };
  const data = (p) => p.evaluate(() => window.__youtune.getState().data);
  const hasFile = (p, id) => p.evaluate(async (i) => !!(await window.__youtune.blobs.get(i)), id);
  const ready = (p) => p.evaluate(() => window.__youtune.storageReady);
  const analysed = (p) => p.waitForSelector('.arrange-badge', { state: 'detached' });
  const text = (p) => p.evaluate(() => document.getElementById('root').innerText.trim().length);
  const toast = (p, re) => p.locator('.toast').filter({ hasText: re }).first().waitFor({ timeout: 6000 }).then(() => true, () => false);
  const demo = async (p) => {
    await p.goto(URL);
    await p.getByRole('button', { name: 'Usar voz de exemplo' }).click();
    await p.waitForURL(/#\/editor\//);
    await analysed(p);
  };
  const save = async (p) => {
    await p.keyboard.press('Control+s');
    await p.locator('#prompt-input').fill('Meu projeto');
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => window.__youtune.getState().data.projects.some((x) => x.saved));
    await p.waitForTimeout(400);
  };
  const micOn = async (p) => {
    await p.getByRole('button', { name: 'Ligar microfone' }).click();
    await p.waitForFunction(() => window.__youtune.engine.micOn);
  };
  const record = async (p, ms = 1500) => {
    await p.getByRole('button', { name: 'Gravar', exact: true }).click();
    await p.waitForFunction(() => window.__youtune.engine.recording);
    await p.waitForTimeout(ms);
  };
  const recordFromMic = async (p) => {
    await p.goto(URL);
    await p.getByRole('button', { name: 'Gravar com microfone' }).click();
    await p.waitForSelector('.mic-bar');
    await micOn(p);
    await record(p);
  };
  const takes = async (p) => (await data(p)).audio.filter((a) => a.kind === 'take');
  const leave = async (p) => { await p.locator('.ed-logo').click(); await p.waitForSelector('.drop'); await p.waitForTimeout(700); };

  await scene('áudio da Biblioteca aberto e não salvo', async (p) => {
    await p.goto(URL + '#/biblioteca');
    await ready(p);
    await p.locator('header input[type=file]').setInputFiles(wav);
    await p.waitForFunction(() => window.__youtune.getState().data.audio.length === 1);
    const id = (await data(p)).audio[0].id;
    await p.getByRole('button', { name: 'Abrir no editor' }).first().click();
    await p.waitForURL(/#\/editor\//);
    await analysed(p);
    await leave(p);
    const d = await data(p);
    check('o rascunho some e o áudio continua na Biblioteca', d.projects.length === 0 && d.audio.some((a) => a.id === id));
    check('e o arquivo também', await hasFile(p, id));
  });

  await scene('áudio importado direto no rascunho', async (p) => {
    await p.goto(URL);
    await p.locator('.drop input[type=file]').setInputFiles(wav);
    await p.waitForURL(/#\/editor\//);
    await analysed(p);
    const id = (await data(p)).audio[0].id;
    await leave(p);
    check('sair sem salvar ainda descarta o áudio que nasceu no rascunho', (await data(p)).audio.length === 0 && !(await hasFile(p, id)));
  });

  await scene('gravando e clicar em Desligar microfone', async (p) => {
    await recordFromMic(p);
    await p.getByRole('button', { name: 'Desligar microfone' }).click();
    check('a gravação vira o áudio do projeto', await toast(p, 'Gravação salva'));
    const d = await data(p), t = await takes(p);
    check('uma gravação só, com o tempo gravado', t.length === 1 && t[0].duration > 1 && d.projects[0].audioId === t[0].id, t.map((x) => x.duration.toFixed(2)).join(', '));
    check('o microfone desligou', !(await p.evaluate(() => window.__youtune.engine.micOn)));
  });

  await scene('gravando e trocar para Arquivo (projeto sem áudio)', async (p) => {
    await recordFromMic(p);
    await p.locator('.seg').getByText('Arquivo', { exact: true }).click();
    check('a gravação vira o áudio do projeto', await toast(p, 'Gravação salva') && (await takes(p)).length === 1);
  });

  await scene('gravando e trocar para Arquivo (projeto com áudio)', async (p) => {
    await demo(p);
    await save(p);
    const old = (await data(p)).projects[0].audioId;
    await p.locator('.seg').getByText('Microfone', { exact: true }).click();
    await micOn(p);
    await record(p);
    await p.locator('.seg').getByText('Arquivo', { exact: true }).click();
    await p.locator('.modal').getByText('Usar a gravação nova?').waitFor();
    check('pergunta antes de trocar, com a gravação já guardada', (await takes(p)).length === 1 && (await data(p)).projects[0].audioId === old);
    await p.locator('.modal').getByRole('button', { name: 'Usar gravação nova' }).click();
    await toast(p, 'Gravação nova carregada');
    check('aceitar usa a gravação nova', (await data(p)).projects[0].audioId === (await takes(p))[0].id);
  });

  await scene('gravando e sair do editor', async (p) => {
    await recordFromMic(p);
    await leave(p);
    check('avisa que a gravação foi para a Biblioteca', await toast(p, 'em andamento foi salva na Biblioteca'));
    const d = await data(p), t = await takes(p);
    check('ela está lá, com o arquivo, e o rascunho foi descartado', t.length === 1 && t[0].duration > 1 && await hasFile(p, t[0].id) && d.projects.length === 0);
    check('o microfone desligou', !(await p.evaluate(() => window.__youtune.engine.micOn)));
  });

  await scene('gravando e fechar a página', async (p) => {
    await recordFromMic(p);
    const seen = [];
    p.on('dialog', (d) => { seen.push(d.type()); void d.dismiss(); });
    await p.evaluate(() => { setTimeout(() => location.reload(), 0); });
    await p.waitForTimeout(800);
    check('o navegador pergunta antes, e ficar mantém a gravação', seen.includes('beforeunload') && await p.evaluate(() => window.__youtune.engine.recording));
    await p.getByRole('button', { name: 'Parar gravação' }).click();
    await toast(p, 'Gravação salva');
    seen.length = 0;
    await p.reload();
    await p.waitForSelector('.editor');
    check('sem gravar, recarrega sem perguntar', seen.length === 0);
  });

  await scene('parar e desligar ao mesmo tempo', async (p) => {
    await recordFromMic(p);
    await p.evaluate(() => {
      document.querySelector('[aria-label="Parar gravação"]').click();
      void window.__youtune.engine.stopMic();
    });
    await toast(p, 'Gravação salva');
    await p.waitForTimeout(1800);
    check('guarda uma gravação só', (await takes(p)).length === 1 && await p.locator('.toast').filter({ hasText: 'curta demais' }).count() === 0);
  });

  await scene('lista de projetos ilegível', async (p, ctx) => {
    await demo(p);
    await save(p);
    const id = (await data(p)).audio[0].id;
    const breakList = async () => {
      await p.goto(URL + 'js/wav.js');   // mesma origem, sem o site aberto para salvar por cima
      return p.evaluate(() => { const k = 'voztune.v2.data'; localStorage[k] = localStorage[k].slice(0, -20); return localStorage[k]; });
    };
    const broken = await breakList();
    // uma hora depois: a limpeza de arquivos sem dono já apagaria o áudio
    await ctx.addInitScript(() => { const now = Date.now; Date.now = () => now.call(Date) + 3600e3; });
    await p.goto(URL);
    await p.waitForSelector('.drop');
    await ready(p);
    check('o site abre e avisa', await p.locator('.save-notice.broken').isVisible());
    const copies = () => p.evaluate(async () => {
      const v = window.__youtune.blobs;
      return Promise.all((await v.keys()).filter((k) => k.startsWith('__voztune_quebrado__')).map(async (k) => (await v.get(k)).text()));
    });
    await p.evaluate(() => window.__youtune.actions.setPrefs({ volume: -1 }));
    await p.waitForTimeout(600);
    check('a lista antiga está guardada inteira depois de salvar por cima', JSON.stringify(await copies()) === JSON.stringify([broken]));
    check('nenhum áudio foi apagado', await hasFile(p, id));
    await p.reload();
    await p.waitForSelector('.drop');
    await ready(p);
    check('na visita seguinte também não, e o aviso continua até a pessoa fechar', await hasFile(p, id) && await p.locator('.save-notice.broken').isVisible());
    const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('.save-notice').getByRole('button', { name: 'Baixar cópia' }).click()]);
    check('dá para baixar a cópia', fs.readFileSync(await dl.path(), 'utf8') === broken);
    await p.locator('.save-notice').getByRole('button', { name: 'Entendi' }).click();
    await p.reload();
    await p.waitForSelector('.drop');
    await ready(p);
    check('"Entendi" fecha de vez e a cópia fica', await p.locator('.save-notice').count() === 0 && (await copies()).length === 1);
  });

  await scene('excluir o projeto aberto no editor', async (p) => {
    await demo(p);
    await save(p);
    await p.getByRole('button', { name: 'Mais opções do projeto' }).click();
    await p.getByRole('menuitem', { name: 'Excluir projeto' }).click();
    await p.locator('.modal').getByRole('button', { name: 'Excluir', exact: true }).click();
    await p.waitForURL(/#\/projetos/);
    await p.waitForTimeout(400);
    check('vai para Meus projetos, sem tela em branco', await text(p) > 20 && (await data(p)).projects.length === 0);
  });

  await scene('projeto apagado por outra aba', async (p) => {
    await demo(p);
    await save(p);
    await p.evaluate(() => { const v = window.__youtune; v.actions.deleteProject(v.getState().data.projects[0].id); });
    check('o editor aberto mostra "Projeto não encontrado"', await p.getByText('Projeto não encontrado').isVisible().catch(() => false)
      || await p.getByText('Projeto não encontrado').waitFor({ timeout: 3000 }).then(() => true, () => false));
  });

  await scene('desfazer depois de trocar o áudio', async (p) => {
    await demo(p);
    await save(p);
    await p.evaluate(() => { const v = window.__youtune; v.actions.updateProject(v.getState().data.projects[0].id, { noteEdits: [{ t0: 0.2, t1: 0.6, to: 60 }] }); });
    await p.locator('.preset-btn').click();
    await p.locator('.preset-opt').nth(4).click();
    await p.waitForTimeout(200);
    check('antes da troca há o que desfazer', await p.getByRole('button', { name: 'Desfazer', exact: true }).isEnabled());
    await p.locator('header input[type=file]').setInputFiles(wav);
    await toast(p, 'Áudio trocado');
    const aid = (await data(p)).projects[0].audioId;
    await p.keyboard.press('Control+z');
    await p.waitForTimeout(300);
    const pr = (await data(p)).projects[0];
    check('Ctrl+Z não traz as notas editadas do áudio antigo', (pr.noteEdits || []).length === 0 && pr.audioId === aid);
    await p.locator('.preset-btn').click();
    await p.locator('.preset-opt').nth(2).click();
    await p.waitForTimeout(200);
    check('e o desfazer volta a valer para mudanças novas', await p.getByRole('button', { name: 'Desfazer', exact: true }).isEnabled());
  });

  await scene('exemplo sem o arquivo', async (p) => {
    await demo(p);
    const id = (await data(p)).audio[0].id;
    await leave(p);
    await p.evaluate((i) => window.__youtune.blobs.del(i), id);
    await p.reload();
    await p.waitForSelector('.drop');
    await ready(p);
    await p.getByRole('button', { name: 'Usar voz de exemplo' }).click();
    await p.waitForURL(/#\/editor\//);
    await p.waitForFunction(() => !!window.__youtune.engine.buffer, null, { timeout: 8000 }).catch(() => undefined);
    check('o exemplo é criado de novo, sem duplicar', await hasFile(p, id) && (await data(p)).audio.length === 1
      && await p.evaluate(() => !!window.__youtune.engine.buffer));
  });

  await scene('endereço quebrado', async (p) => {
    for (const h of ['#/editor/%E0%A4%A', '#/musica/%']) {
      await p.goto('about:blank');
      await p.goto(URL + h);
      await p.waitForTimeout(700);
      check(`${h} abre uma tela normal`, await text(p) > 20);
    }
  });

  await scene('microfone desconectado no meio da gravação', async (p, ctx) => {
    await ctx.addInitScript(() => {
      const gum = MediaDevices.prototype.getUserMedia;
      MediaDevices.prototype.getUserMedia = async function (c) { const s = await gum.call(this, c); window.__mic = s; return s; };
      window.__persist = 0;
      const ps = StorageManager.prototype.persist;
      StorageManager.prototype.persist = function () { window.__persist++; return ps.call(this); };
    });
    const unplug = () => p.evaluate(() => { window.__mic.getAudioTracks()[0].dispatchEvent(new Event('ended')); });
    await recordFromMic(p);
    check('antes de guardar algo, não pede nada ao navegador', await p.evaluate(() => window.__persist) === 0);
    await unplug();
    check('avisa que o microfone caiu e a gravação parou', await toast(p, 'desconectado e a gravação parou'));
    check('e guarda o que já foi gravado', await toast(p, 'Gravação salva'));
    const t = await takes(p);
    check('a gravação está no projeto', t.length === 1 && t[0].duration > 1 && (await data(p)).projects[0].audioId === t[0].id);
    check('pede ao navegador para proteger os arquivos, uma vez', await p.evaluate(() => window.__persist) === 1);
    const file = await p.evaluate(async (id) => {
      const v = window.__youtune, b = await v.blobs.get(id), ab = await b.arrayBuffer(), h = new DataView(ab);
      const dec = await v.engine.decode(ab.slice(0)), now = v.engine.buffer;
      const a = dec.getChannelData(0), c = now.getChannelData(0);
      let diff = 0, peak = 0;
      for (let i = 0; i < Math.min(a.length, c.length); i++) { diff = Math.max(diff, Math.abs(a[i] - c[i])); peak = Math.max(peak, Math.abs(c[i])); }
      return { ch: h.getUint16(22, true), size: b.size, frames: now.length, len: dec.length, diff, peak };
    }, t[0].id);
    check('guardada em um canal (metade do espaço) com o mesmo som', file.ch === 1 && file.size === 44 + file.frames * 2 && file.len === file.frames && file.peak > 0.01 && file.diff < 1e-4, JSON.stringify(file));
    await p.locator('.seg').getByText('Microfone', { exact: true }).click();
    await micOn(p);
    await unplug();
    check('sem gravar, também avisa', await toast(p, 'Ligue-o de novo') && !(await p.evaluate(() => window.__youtune.engine.micOn)));
  });

  await scene('a análise da voz dá erro', async (p, ctx) => {
    await ctx.addInitScript(() => {
      window.__failOff = true;
      const sr = OfflineAudioContext.prototype.startRendering;
      OfflineAudioContext.prototype.startRendering = function () { return window.__failOff ? Promise.reject(new Error('teste: sem memória')) : sr.call(this); };
    });
    await p.goto(URL);
    await p.locator('.drop input[type=file]').setInputFiles(wav);
    await p.waitForURL(/#\/editor\//);
    const box = p.locator('.arrange-failed');
    check('mostra o aviso no gráfico', await box.waitFor({ timeout: 6000 }).then(() => true, () => false));
    await p.evaluate(() => { window.__failOff = false; });
    await box.getByRole('button', { name: 'Tentar de novo' }).click();
    await p.locator('.key-from').getByText('Achado pela sua voz').waitFor({ timeout: 10000 }).catch(() => undefined);
    check('"Tentar de novo" analisa e o aviso some', await box.count() === 0 && /Achado pela sua voz/.test(await p.locator('.key-from').innerText()));
  });

  await scene('gerador de MP3 só ao exportar', async (p, ctx) => {
    const asked = [];
    p.on('request', (r) => { if (/lame\.min\.js/.test(r.url())) asked.push(r.url()); });
    await demo(p);
    check('abrir o site e o editor não baixa o gerador', asked.length === 0);
    await p.getByRole('button', { name: 'Exportar' }).click();
    const dlg = p.getByRole('dialog');
    await dlg.getByText('WAV · 16 bits').click();
    await Promise.all([p.waitForEvent('download'), dlg.getByRole('button', { name: 'Exportar WAV' }).click()]);
    check('exportar WAV também não', asked.length === 0);
    await dlg.getByRole('button', { name: 'Concluir' }).click();
    await ctx.route(/lame\.min\.js/, (r) => r.abort());
    await p.getByRole('button', { name: 'Exportar' }).click();
    await dlg.getByText('MP3 · 320 kbps').click();
    await dlg.getByRole('button', { name: 'Exportar MP3' }).click();
    check('sem internet, explica o que fazer', await dlg.getByText('Confira a internet').waitFor({ timeout: 6000 }).then(() => true, () => false));
    await ctx.unroute(/lame\.min\.js/);
    const [dl] = await Promise.all([p.waitForEvent('download'), dlg.getByRole('button', { name: 'Exportar MP3' }).click()]);
    const mp3 = fs.readFileSync(await dl.path());
    check('com internet de volta, exporta um MP3 de verdade', mp3.length > 50000 && mp3[0] === 0xFF && (mp3[1] & 0xE0) === 0xE0, `${mp3.length} bytes`);
    check('o endereço leva a versão do arquivo', /\?v=[0-9a-f]{10}$/.test(asked[0] || ''));
  });

  await scene('memória com vários áudios longos', async (p) => {
    // 90 s estéreo = ~33 MB decodificado cada um; seis passam do limite
    const big = path.join(dir, 'longo.wav');
    const L = new Float32Array(48000 * 90);
    for (let i = 0; i < L.length; i++) L[i] = 0.2 * Math.sin(i * 0.02);
    fs.writeFileSync(big, Buffer.from(await require('../js/wav.js').encodeWav(L, L, 48000).arrayBuffer()));
    await p.goto(URL + '#/biblioteca');
    await ready(p);
    const buf = fs.readFileSync(big);
    for (let i = 1; i <= 6; i++) {
      await p.locator('header input[type=file]').setInputFiles({ name: `longo ${i}.wav`, mimeType: 'audio/wav', buffer: buf });
      await p.waitForFunction((n) => window.__youtune.getState().data.audio.length === n, i, { timeout: 30000 });
      await p.waitForTimeout(150);
    }
    const info = await p.evaluate(() => window.__youtune.cacheInfo());
    const first = (await data(p)).audio.find((a) => a.name === 'longo 1').id;
    check('a memória fica dentro do limite e os mais antigos saem', info.bytes <= info.max && info.ids.length >= 3 && !info.ids.includes(first), `${info.ids.length} de 6, ${(info.bytes / 1048576).toFixed(0)} MB`);
    await p.locator('tr', { hasText: 'longo 1' }).getByRole('button', { name: 'Abrir no editor' }).click();
    await p.waitForFunction(() => window.__youtune.engine.buffer && window.__youtune.engine.buffer.duration > 89, null, { timeout: 20000 });
    const back = await p.evaluate(() => window.__youtune.cacheInfo());
    check('o que saiu da memória abre normalmente', back.ids.includes(first) && back.bytes <= back.max);
  });

  check('nenhum erro de página', errors.length === 0, errors.join(' | '));
  await browser.close();
  srv.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${C.oks} ok, ${C.fails} falhas`);
  process.exit(C.fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
