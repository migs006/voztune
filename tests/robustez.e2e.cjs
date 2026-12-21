/*
 * Testes de robustez no Chromium (Playwright), usando o build da raiz:
 *   falha do localStorage (espaço cheio) e do IndexedDB, cópia de segurança e recuperação,
 *   limite do histórico e limpeza de arquivos órfãos, falha no meio da criação do AudioContext,
 *   e o microfone desligando direito depois de falhas e de liga/desliga rápido.
 *   npm run build && node tests/robustez.e2e.cjs
 */
'use strict';
const { chromium } = require('playwright');
const { serve, checker } = require('./web.cjs');

const C = checker();
const check = C.check;

(async () => {
  const srv = await serve();
  const URL = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch({
    env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' }, // nomes de arquivo com acento
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  await ctx.grantPermissions(['microphone']);
  // falhas sob comando do teste (window.__fail…) e registro de contextos de áudio e fluxos do microfone
  await ctx.addInitScript(() => {
    window.__failLS = false;
    const si = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (window.__failLS && String(k).startsWith('voztune')) throw new DOMException('cota excedida', 'QuotaExceededError');
      return si.call(this, k, v);
    };
    window.__failPut = false;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...a) {
      if (window.__failPut) throw new DOMException('disco cheio', 'QuotaExceededError');
      return put.apply(this, a);
    };
    window.__failWorklet = 0;
    const am = AudioWorklet.prototype.addModule;
    AudioWorklet.prototype.addModule = function (...a) {
      if (window.__failWorklet > 0) { window.__failWorklet--; return Promise.reject(new DOMException('módulo recusado', 'AbortError')); }
      return am.apply(this, a);
    };
    window.__ctxs = [];
    const AC = window.AudioContext;
    window.AudioContext = class extends AC { constructor(o) { super(o); window.__ctxs.push(this); } };
    window.__failSource = 0;
    const cms = AC.prototype.createMediaStreamSource;
    AC.prototype.createMediaStreamSource = function (s) {
      if (window.__failSource > 0) { window.__failSource--; throw new DOMException('taxa diferente', 'NotSupportedError'); }
      return cms.call(this, s);
    };
    window.__offs = [];
    const OAC = window.OfflineAudioContext;
    window.OfflineAudioContext = class extends OAC { constructor(...a) { super(...a); window.__offs.push(this); } };
    window.__streams = [];
    const gum = MediaDevices.prototype.getUserMedia;
    MediaDevices.prototype.getUserMedia = async function (c) { const s = await gum.call(this, c); window.__streams.push(s); return s; };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const ready = () => page.evaluate(() => window.__voztune.storageReady);
  const status = () => page.evaluate(() => window.__voztune.getSaveStatus().state);
  const lsHas = (name) => page.evaluate((n) => (localStorage.getItem('voztune.v2.data') || '').includes(n), name);

  await page.goto(URL);
  await page.waitForSelector('.drop');
  await ready();

  console.log('\n== salvamento com o localStorage cheio');
  const pid = await page.evaluate(() => {
    window.__failLS = true;
    const p = window.__voztune.actions.createProject('Projeto sem espaço', null);
    window.__voztune.actions.saveProject(p.id);
    return p.id;
  });
  await page.waitForFunction(() => window.__voztune.getSaveStatus().state === 'backup');
  check('falha de cota detectada como espaço cheio', await page.evaluate(() => window.__voztune.getSaveStatus().problem) === 'quota');
  check('aviso fixo aparece (cópia de segurança)', await page.locator('.save-notice.backup').isVisible()
    && /espaço do navegador para este site acabou/.test(await page.locator('.save-notice').innerText()));
  check('o localStorage não recebeu nada pela metade', !(await lsHas('Projeto sem espaço')));
  check('o estado na tela continua com o projeto', await page.evaluate((id) => window.__voztune.getState().data.projects.some((p) => p.id === id), pid));
  check('a cópia de segurança está no IndexedDB', await page.evaluate(async () => {
    const b = await window.__voztune.blobs.get('__voztune_backup__');
    return !!b && (await b.text()).includes('Projeto sem espaço');
  }));
  check('flushSave não diz "salvo" quando só a cópia foi gravada', await page.evaluate(() => window.__voztune.flushSave()) === 'backup');

  console.log('\n== localStorage e IndexedDB falhando juntos');
  await page.evaluate((id) => { window.__failPut = true; window.__voztune.actions.updateProject(id, { name: 'Projeto renomeado' }); }, pid);
  await page.waitForFunction(() => window.__voztune.getSaveStatus().state === 'failed');
  check('aviso de "não foram salvas"', await page.locator('.save-notice.failed').isVisible()
    && /não foram salvas/.test(await page.locator('.save-notice').innerText()));
  check('flushSave devolve "failed"', await page.evaluate(() => window.__voztune.flushSave()) === 'failed');
  await page.evaluate(() => { window.__failPut = false; });
  await page.locator('.save-notice').getByRole('button', { name: 'Tentar de novo' }).click();
  await page.waitForFunction(() => window.__voztune.getSaveStatus().state === 'backup');
  check('"Tentar de novo" grava a cópia quando o IndexedDB volta', await page.locator('.save-notice.backup').isVisible());

  console.log('\n== recuperação ao abrir de novo');
  await page.reload();
  await page.waitForSelector('.drop');
  await ready();
  const rec = await page.evaluate((id) => {
    const p = window.__voztune.getState().data.projects.find((x) => x.id === id);
    return { name: p && p.name, st: window.__voztune.getSaveStatus() };
  }, pid);
  check('a mudança que não coube voltou da cópia de segurança', rec.name === 'Projeto renomeado', JSON.stringify(rec));
  check('e agora está no localStorage', await lsHas('Projeto renomeado'));
  check('a cópia de segurança foi apagada depois de recuperar', await page.evaluate(async () => !(await window.__voztune.blobs.get('__voztune_backup__'))));
  check('aviso de recuperação para o usuário', await page.getByText('foram recuperadas da cópia de segurança').isVisible());
  check('sem aviso de problema depois de recuperar', await page.locator('.save-notice').count() === 0);

  console.log('\n== cópia mais velha que o localStorage não sobrescreve nada');
  await page.evaluate(async () => {
    const json = JSON.stringify({ data: { projects: [] }, prefs: {}, savedAt: 1 });
    await window.__voztune.blobs.put('__voztune_backup__', new Blob([json]));
  });
  await page.reload();
  await page.waitForSelector('.drop');
  await ready();
  check('projetos intactos e cópia velha apagada', await page.evaluate(async (id) =>
    window.__voztune.getState().data.projects.some((p) => p.id === id) && !(await window.__voztune.blobs.get('__voztune_backup__')), pid));

  console.log('\n== histórico com mais de 200 exportações');
  const hist = await page.evaluate(async () => {
    const v = window.__voztune;
    const ids = [];
    for (let i = 0; i < 203; i++) {
      const h = await v.actions.addHistory(new Blob(['export ' + i]), { projectId: 'p', projectName: 'P', fileName: `f${i}.wav`, format: 'wav', duration: 1, preset: 'X' });
      ids.push(h.blobId);
    }
    const keys = await v.blobs.keys();
    const hs = v.getState().data.history;
    return {
      len: hs.length, newest: hs[0].fileName, oldest: hs[hs.length - 1].fileName,
      droppedGone: ids.slice(0, 3).every((k) => !keys.includes(k)),
      keptThere: hs.every((h) => keys.includes(h.blobId)),
      xKeys: keys.filter((k) => k.startsWith('x_')).length,
    };
  });
  check('histórico fica com as 200 mais novas', hist.len === 200 && hist.newest === 'f202.wav' && hist.oldest === 'f3.wav', JSON.stringify(hist));
  check('os arquivos das 3 que saíram foram apagados do IndexedDB', hist.droppedGone);
  check('os arquivos das que ficaram continuam lá', hist.keptThere && hist.xKeys === 200, `${hist.xKeys} arquivos x_`);
  const failAdd = await page.evaluate(async () => {
    const v = window.__voztune;
    const before = v.getState().data.history.length;
    window.__failPut = true;
    let err = '';
    try { await v.actions.addHistory(new Blob(['z']), { projectId: 'p', projectName: 'P', fileName: 'z.wav', format: 'wav', duration: 1, preset: 'X' }); }
    catch (e) { err = e.name; }
    window.__failPut = false;
    return { err, same: v.getState().data.history.length === before && v.getState().data.history[0].fileName === 'f202.wav' };
  });
  check('falha ao gravar a exportação: erro e histórico intacto', failAdd.err === 'QuotaExceededError' && failAdd.same, JSON.stringify(failAdd));
  const del = await page.evaluate(async () => {
    const v = window.__voztune;
    const h = v.getState().data.history[0];
    await v.actions.deleteHistory(h.id);
    return !(await v.blobs.keys()).includes(h.blobId) && !v.getState().data.history.some((x) => x.id === h.id);
  });
  check('apagar do histórico apaga o arquivo', del);

  console.log('\n== conferência dos arquivos (órfãos)');
  const orph = await page.evaluate(async () => {
    const v = window.__voztune;
    const old = 'x_' + (Date.now() - 3600e3).toString(36) + 'velho';
    const fresh = 'x_' + Date.now().toString(36) + 'novo';
    const oldAudio = 'a_' + (Date.now() - 3600e3).toString(36) + 'velho';
    await v.blobs.put(old, new Blob(['o']));
    await v.blobs.put(fresh, new Blob(['n']));
    await v.blobs.put(oldAudio, new Blob(['a']));
    await v.blobs.put('outra-chave', new Blob(['?']));
    const lost = v.getState().data.history[5];
    await v.blobs.del(lost.blobId);   // exportação cujo arquivo sumiu
    const r = await v.checkStorage();
    const keys = await v.blobs.keys();
    const hs = v.getState().data.history;
    return {
      r, oldGone: !keys.includes(old) && !keys.includes(oldAudio), freshKept: keys.includes(fresh), otherKept: keys.includes('outra-chave'),
      lostRemoved: !hs.some((h) => h.id === lost.id), refsKept: hs.every((h) => keys.includes(h.blobId)),
    };
  });
  check('órfãos antigos apagados (exportação e áudio)', orph.oldGone && orph.r.removedFiles === 2, JSON.stringify(orph.r));
  check('arquivo recém-gravado (talvez de outra aba) é mantido', orph.freshKept);
  check('chaves que não são do VozTune não são tocadas', orph.otherKept);
  check('exportação sem arquivo sai do histórico', orph.lostRemoved && orph.r.removedHistory === 1);
  check('nenhum arquivo ainda usado foi apagado', orph.refsKept);

  console.log('\n== AudioContext: falha no meio da inicialização');
  const init = await page.evaluate(async () => {
    const e = window.__voztune.engine;
    const n0 = window.__ctxs.length;
    window.__failWorklet = 2;   // o endereço blob: e o data: falham
    let err = '';
    try { await e.init(); } catch (x) { err = x.message; }
    const failed = window.__ctxs[n0];
    await new Promise((r) => setTimeout(r, 300));
    const after = { err, failedState: failed && failed.state, engineCtx: e.ctx === null, created: window.__ctxs.length - n0 };
    await e.init();
    const good = e.ctx;
    await e.init();   // chamar de novo não cria nem fecha nada
    await new Promise((r) => setTimeout(r, 300));
    return { ...after, retryNew: good && good !== failed, goodState: good && good.state, same: e.ctx === good, total: window.__ctxs.length - n0 };
  });
  check('erro chega a quem chamou', /módulo recusado/.test(init.err), init.err);
  check('o contexto que falhou foi fechado e solto', init.failedState === 'closed' && init.engineCtx && init.created === 1, JSON.stringify(init));
  check('nova tentativa cria um contexto novo que funciona', init.retryNew && init.goodState !== 'closed' && init.same && init.total === 2, JSON.stringify(init));

  console.log('\n== microfone');
  const live = () => page.evaluate(() => window.__streams.reduce((n, s) => n + s.getTracks().filter((t) => t.readyState === 'live').length, 0));
  await page.evaluate(() => window.__voztune.engine.startMic());
  check('liga normalmente', await page.evaluate(() => window.__voztune.engine.micOn) && await live() === 1);
  await page.evaluate(() => window.__voztune.engine.stopMic());
  check('desligar solta o microfone', await live() === 0 && !(await page.evaluate(() => window.__voztune.engine.micOn)));

  const race = await page.evaluate(async () => {
    const e = window.__voztune.engine;
    const p = e.startMic();
    await e.stopMic();   // desliga antes do navegador entregar o microfone
    let name = '';
    try { await p; } catch (x) { name = x.name; }
    return { name, on: e.micOn };
  });
  check('ligar e desligar logo em seguida: pedido cancelado', race.name === 'AbortError' && !race.on, JSON.stringify(race));
  check('o microfone que chegou atrasado foi desligado', await live() === 0);

  const wire = await page.evaluate(async () => {
    const e = window.__voztune.engine;
    window.__failSource = 1;
    let err = null;
    try { await e.startMic(); } catch (x) { err = { name: x.name, msg: x.message }; }
    return { err, on: e.micOn };
  });
  check('falha ao ligar o microfone no áudio: erro com explicação', wire.err && wire.err.name === 'NotSupportedError' && /taxa de amostragem/.test(wire.err.msg) && !wire.on, JSON.stringify(wire));
  check('e o microfone não fica aceso', await live() === 0);
  await page.evaluate(async () => { const e = window.__voztune.engine; await e.startMic(); });
  check('depois da falha, liga de novo', await page.evaluate(() => window.__voztune.engine.micOn) && await live() === 1);

  await page.evaluate(async () => {
    const e = window.__voztune.engine;
    const ps = [];
    for (let i = 0; i < 6; i++) { ps.push(e.startMic().catch(() => '')); if (i % 2) ps.push(e.stopMic()); }
    await Promise.all(ps);
    await e.stopMic();
  });
  check('liga/desliga repetido termina sem microfone aceso', await live() === 0 && !(await page.evaluate(() => window.__voztune.engine.micOn)),
    `${await page.evaluate(() => window.__streams.length)} pedidos ao navegador`);

  await page.evaluate(async () => { await window.__voztune.engine.startMic(); });
  await page.evaluate(() => window.__streams[window.__streams.length - 1].getAudioTracks()[0].dispatchEvent(new Event('ended')));
  await page.waitForTimeout(100);
  check('microfone desconectado (faixa terminou): o site desliga', !(await page.evaluate(() => window.__voztune.engine.micOn)) && await live() === 0);

  console.log('\n== mensagem de falta de espaço em português');
  const q = await page.evaluate(async () => {
    window.__failPut = true;
    let r = null;
    try { await window.__voztune.actions.addAudio(new Blob(['a']), { name: 'x', kind: 'import', duration: 1, sampleRate: 48000, channels: 1, peaks: [] }); }
    catch (e) { r = { name: e.name, msg: e.message }; }
    window.__failPut = false;
    return r;
  });
  check('importar sem espaço: erro em português (e o nome do erro preservado)', q && q.name === 'QuotaExceededError' && /sem espaço/.test(q.msg), JSON.stringify(q));

  console.log('\n== ganho de entrada e volume do fone na tela de gravação');
  await page.goto(URL + '#/');
  await page.waitForSelector('.drop');
  await page.getByRole('button', { name: 'Gravar com microfone' }).click();
  await page.waitForSelector('.mic-bar');
  check('ganho de entrada em destaque logo na tela de gravação', await page.locator('.mic-gain').isVisible()
    && /Ganho de entrada/.test(await page.locator('.mic-gain').innerText()));
  check('com dica antes de ligar o microfone', /Ligue o microfone/.test(await page.locator('.gain-tip').innerText()));
  await page.locator('#mic-gain').fill('6');
  check('mexer no ganho muda a preferência', await page.evaluate(() => window.__voztune.getState().prefs.inputGain) === 6);
  await page.getByRole('button', { name: 'Ligar microfone' }).click();
  await page.waitForFunction(() => window.__voztune.engine.micOn);
  await page.waitForTimeout(1200);
  const gainNow = await page.evaluate(() => window.__voztune.engine.inGain.gain.value);
  check('e o ganho do áudio (+6 dB) vale ao ligar o microfone', Math.abs(gainNow - Math.pow(10, 6 / 20)) < 0.02, String(gainNow));
  await page.locator('#mic-gain').fill('3');
  await page.waitForTimeout(200);
  check('mexer com o microfone ligado muda o ganho na hora', Math.abs(await page.evaluate(() => window.__voztune.engine.inGain.gain.value) - Math.pow(10, 3 / 20)) < 0.02);
  check('a dica reage à voz', !/Ligue o microfone/.test(await page.locator('.gain-tip').innerText()), await page.locator('.gain-tip').innerText());
  const monG = () => page.evaluate(() => window.__voztune.engine.monitor.gain.value);
  check('fone desligado: voz muda no fone', (await monG()) < 0.001);
  check('controle de volume do fone aparece (apagado com o fone desligado)', await page.locator('.mon-vol.off #mon-vol').isVisible());
  await page.locator('.mic-monitor .switch').click();
  await page.waitForTimeout(200);
  check('fone ligado: volume 0 dB', Math.abs((await monG()) - 1) < 0.02);
  await page.locator('#mon-vol').fill('-12');
  await page.waitForTimeout(200);
  check('volume do fone em −12 dB', Math.abs((await monG()) - Math.pow(10, -12 / 20)) < 0.02 && await page.evaluate(() => window.__voztune.getState().prefs.monitorVol) === -12);
  check('o volume do fone não mexe no ganho da gravação', Math.abs(await page.evaluate(() => window.__voztune.engine.inGain.gain.value) - Math.pow(10, 3 / 20)) < 0.02);
  await page.locator('#mon-vol').fill('-40');
  await page.waitForTimeout(200);
  check('volume do fone no mínimo = mudo', (await monG()) < 0.001 && /mudo/.test(await page.locator('.mon-vol output').innerText()));
  await page.locator('.mic-monitor .switch').click();
  await page.locator('#mic-gain').fill('0');
  await page.getByRole('button', { name: 'Desligar microfone' }).click();

  console.log('\n== duas abas abertas');
  await page.goto(URL + '#/');
  await page.waitForSelector('.drop');
  const pageB = await ctx.newPage();
  pageB.on('pageerror', (e) => errors.push('B: ' + e.message));
  await pageB.goto(URL + '#/projetos');
  await pageB.evaluate(() => window.__voztune.storageReady);
  const mk = (pg, name) => pg.evaluate((n) => { const a = window.__voztune.actions; const p = a.createProject(n, null); a.saveProject(p.id); return p.id; }, name);
  const idA = await mk(page, 'Projeto da aba A');
  await page.waitForTimeout(400);
  const idB = await mk(pageB, 'Projeto da aba B');
  await page.waitForTimeout(800);
  const names = (pg) => pg.evaluate(() => window.__voztune.getState().data.projects.map((p) => p.name));
  const lsNames = await page.evaluate(() => JSON.parse(localStorage.getItem('voztune.v2.data')).projects.map((p) => p.name));
  check('projeto criado na aba A aparece na aba B', (await names(pageB)).includes('Projeto da aba A'));
  check('e o da aba B aparece na aba A', (await names(page)).includes('Projeto da aba B'));
  check('nenhum dos dois se perdeu no salvamento', lsNames.includes('Projeto da aba A') && lsNames.includes('Projeto da aba B'), lsNames.join(', '));
  check('a lista de Meus projetos da aba B atualiza sozinha', await pageB.getByText('Projeto da aba A').first().isVisible());
  // as duas mexem ao mesmo tempo, em projetos diferentes, sem esperar a outra salvar
  await Promise.all([
    page.evaluate((id) => window.__voztune.actions.updateProject(id, { name: 'A renomeado' }), idA),
    pageB.evaluate((id) => window.__voztune.actions.updateProject(id, { name: 'B renomeado' }), idB),
  ]);
  await page.waitForTimeout(1200);
  const both = async (pg) => { const n = await names(pg); return n.includes('A renomeado') && n.includes('B renomeado'); };
  check('mudanças simultâneas nas duas abas: as duas ficam', await both(page) && await both(pageB));
  check('e o localStorage tem as duas', await page.evaluate(() => { const n = JSON.parse(localStorage.getItem('voztune.v2.data')).projects.map((p) => p.name); return n.includes('A renomeado') && n.includes('B renomeado'); }));
  await pageB.evaluate((id) => window.__voztune.actions.deleteProject(id), idA);
  await page.waitForTimeout(800);
  check('apagar numa aba apaga na outra (não volta)', !(await names(page)).includes('A renomeado')
    && !(await page.evaluate(() => localStorage.getItem('voztune.v2.data'))).includes('A renomeado'));
  await page.evaluate(() => window.__voztune.actions.setPrefs({ followPlayhead: false }));
  await page.waitForTimeout(600);
  check('preferências também passam de uma aba para a outra', await pageB.evaluate(() => window.__voztune.getState().prefs.followPlayhead) === false);
  await page.evaluate(() => window.__voztune.actions.setPrefs({ followPlayhead: true }));

  console.log('\n== rascunho aberto em outra aba não é descartado');
  await page.getByRole('button', { name: 'Gravar com microfone' }).click();
  await page.waitForSelector('.mic-bar');
  const draft = await page.evaluate(() => location.hash.split('/').pop());
  await page.waitForTimeout(600);
  const pageC = await ctx.newPage();
  await pageC.goto(URL + '#/');
  await pageC.evaluate(() => window.__voztune.storageReady);
  await page.waitForTimeout(600);
  check('abrir o site em outra aba mantém o rascunho aberto no editor', await page.evaluate((id) => window.__voztune.getState().data.projects.some((p) => p.id === id), draft)
    && await pageC.evaluate((id) => window.__voztune.getState().data.projects.some((p) => p.id === id), draft));
  await pageC.close();
  await pageB.close();
  await page.goto(URL + '#/');
  await page.waitForTimeout(600);
  check('sair do editor sem salvar ainda descarta o rascunho', !(await page.evaluate((id) => window.__voztune.getState().data.projects.some((p) => p.id === id), draft)));

  console.log('\n== cancelar a exportação');
  await page.getByRole('button', { name: 'Usar voz de exemplo' }).click();
  await page.waitForURL(/#\/editor\//);
  await page.waitForSelector('.arrange-badge', { state: 'detached', timeout: 20000 });
  const histBefore = await page.evaluate(() => window.__voztune.getState().data.history.length);
  let downloads = 0;
  page.on('download', () => { downloads++; });
  for (const fmt of ['WAV', 'MP3']) {
    await page.getByRole('button', { name: 'Exportar' }).click();
    await page.getByRole('dialog').getByText(fmt === 'WAV' ? 'WAV · 16 bits' : 'MP3 · 320 kbps').click();
    await page.getByRole('button', { name: 'Exportar ' + fmt }).click();
    await page.waitForSelector('.progress');
    await page.getByRole('button', { name: 'Cancelar exportação' }).click();
    await page.waitForTimeout(300);
    check(`${fmt}: cancelar para a exportação e avisa`, await page.getByText('Exportação cancelada.').first().isVisible()
      && await page.getByRole('button', { name: 'Exportar ' + fmt }).isEnabled() && await page.locator('.progress').count() === 0);
    await page.waitForTimeout(2500);
    if (fmt === 'WAV') {
      const st = await page.evaluate(() => { const o = window.__offs[window.__offs.length - 1]; return o && o.state; });
      check('WAV: a renderização cancelada fica parada (não termina em segundo plano)', st === 'suspended', st);
    }
    check(`${fmt}: nada é baixado nem vai para o histórico depois de cancelar`, downloads === 0
      && await page.evaluate(() => window.__voztune.getState().data.history.length) === histBefore);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }
  await page.getByRole('button', { name: 'Exportar' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: 'Exportar MP3' }).click()]);
  check('depois de cancelar, exportar de novo funciona', !!dl && /\.mp3$/.test(dl.suggestedFilename()), dl && dl.suggestedFilename());
  await page.keyboard.press('Escape');

  check('nenhum erro de página', errors.length === 0, errors.join(' | '));
  await browser.close();
  srv.close();
  console.log(`\n${C.oks} ok, ${C.fails} falhas`);
  process.exit(C.fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
