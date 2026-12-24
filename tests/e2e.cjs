/*
 * Teste de ponta a ponta no Chromium (Playwright), usando o build da raiz.
 *   npm run build && npm run test:e2e
 * Usa um microfone falso tocando uma melodia desafinada.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { measurePitch, cents, midiToHz } = require('./harness.cjs');
const { serve, checker } = require('./web.cjs');

const SHOTS = process.env.SHOTS || '';
const C = checker();
const check = C.check;

function parseWav(buf) {
  const ch = buf.readUInt16LE(22), sr = buf.readUInt32LE(24);
  let off = 12;
  while (buf.toString('ascii', off, off + 4) !== 'data') off += 8 + buf.readUInt32LE(off + 4);
  const n = buf.readUInt32LE(off + 4) / 2 / ch;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = buf.readInt16LE(off + 8 + i * ch * 2) / 32768;
  return { x, sr };
}

(async () => {
  const wav = path.join(require('os').tmpdir(), 'youtune-mic.wav');
  execFileSync('node', [path.join(__dirname, 'make-test-wav.cjs'), wav]);
  const srv = await serve();
  const URL = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch({
    env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' }, // nomes de arquivo com acento
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.grantPermissions(['microphone']);
  // registra quando o motor de alta qualidade (Signalsmith) fica pronto em cada autotune
  await ctx.addInitScript(() => {
    window.__hq = [];
    const A = window.AudioWorkletNode;
    if (!A) return;
    window.AudioWorkletNode = class extends A {
      constructor(c, n, o) {
        super(c, n, o);
        if (n !== 'autotune-processor') return;
        const off = typeof OfflineAudioContext !== 'undefined' && c instanceof OfflineAudioContext;
        this.port.addEventListener('message', (e) => {
          if (e.data && e.data.type === 'hqready') window.__hq.push({ ok: !!e.data.ok, off });
        });
      }
    };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const st = () => page.evaluate(() => {
    const s = window.__youtune.getState();
    return JSON.parse(JSON.stringify({ data: s.data, prefs: s.prefs }));
  });
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const waitAnalysis = async () => {
    await page.waitForTimeout(400);
    await page.waitForSelector('.arrange-badge', { state: 'detached', timeout: 20000 });
  };

  console.log('\n== início');
  await page.goto(URL);
  await page.waitForSelector('.drop');
  check('página inicial carrega', await page.locator('h1').innerText() === 'Afine um vocal novo');
  await shot('01-inicio-vazio');

  console.log('\n== voz de exemplo -> editor');
  await page.getByRole('button', { name: 'Usar voz de exemplo' }).click();
  await page.waitForURL(/#\/editor\//);
  await waitAnalysis();
  let s = await st();
  let proj = s.data.projects[0];
  check('projeto de exemplo criado com preset T-Pain', s.data.projects.length === 1 && proj.preset === 'tpain' && proj.settings.retune === 0);
  check('áudio de exemplo na biblioteca', s.data.audio.length === 1 && s.data.audio[0].kind === 'demo');
  check('projeto novo é rascunho (não aparece em Meus projetos)', proj.saved === false && await page.locator('.ed-meta .unsaved').isVisible()
    && !s.data.projects.some((p) => p.saved !== false));
  await page.waitForTimeout(400);
  check('editor sem barra lateral, só a logo no canto', !(await page.locator('.sidebar').isVisible()) && await page.locator('.ed-head .ed-logo .logo').isVisible()
    && await page.locator('.side-wrap').evaluate((e) => e.getBoundingClientRect().width) < 1);
  await page.keyboard.press('Control+s');
  await page.locator('#prompt-input').fill('Exemplo: melodia em Lá menor');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
  s = await st();
  check('Ctrl+S salva o projeto', s.data.projects[0].saved === true && await page.locator('.ed-meta .saved').isVisible() && await page.locator('.save-btn').count() === 0);
  await shot('02-editor');

  console.log('\n== tom automático');
  await waitAnalysis();   // o tom só é achado depois da análise da voz
  check('projeto novo já vem com o tom automático, achado pela voz', proj.autoKey === true && /Achado pela sua voz/.test(await page.locator('.key-from').innerText()), (await page.locator('.key-name').innerText()));

  console.log('\n== knobs, desfazer, refazer');
  await page.locator('#k-humanize').focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp');
  s = await st();
  check('knob Humanize sobe com as setas', s.data.projects[0].settings.humanize === 5, 'humanize ' + s.data.projects[0].settings.humanize);
  check('preset marcado como modificado', await page.locator('.preset-btn .mod').count() === 1);
  await page.locator('#k-humanize').dblclick();
  s = await st();
  check('duplo clique volta ao valor do preset', s.data.projects[0].settings.humanize === 0);
  await page.locator('body').click({ position: { x: 600, y: 20 } });
  await page.keyboard.press('Control+z');
  s = await st();
  check('Ctrl+Z desfaz', s.data.projects[0].settings.humanize === 5, 'humanize ' + s.data.projects[0].settings.humanize);
  await page.keyboard.press('Control+Shift+z');
  s = await st();
  check('Ctrl+Shift+Z refaz', s.data.projects[0].settings.humanize === 0);

  console.log('\n== presets');
  await page.locator('.preset-btn').click();
  await shot('03-menu-presets');
  await page.getByRole('menuitemradio', { name: /Travis Scott/ }).click();
  s = await st();
  proj = s.data.projects[0];
  check('preset Travis Scott aplicado', proj.preset === 'travis' && proj.settings.revMix === 26 && proj.settings.revSize === 3.5 && proj.settings.retune === 0);
  check('tom e escala não mudam com o preset', proj.settings.key === 9 && proj.settings.scale === 'minor');
  await page.getByRole('button', { name: 'De onde vêm esses valores?' }).click();
  check('janela de fontes do preset abre', await page.getByRole('dialog').isVisible());
  await page.keyboard.press('Escape');
  {
    // desfazer a troca de preset volta o som E o nome do preset (antes voltava só o som)
    await page.locator('.preset-btn').click();
    await page.getByRole('menuitemradio', { name: /Don Toliver/ }).click();
    await page.locator('.preset-btn').click();
    await page.getByRole('menuitemradio', { name: /Travis Scott/ }).click();
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    let p1 = (await st()).data.projects[0];
    const eng = () => page.evaluate(() => { const e = window.__youtune.engine; return { rev: e.settings && e.settings.revSize, ir: e.irKey }; });
    check('Ctrl+Z depois de trocar de preset volta o nome e o som juntos', p1.preset === 'don' && p1.settings.revSize === 1.8
      && /Don Toliver/.test(await page.locator('.preset-btn').getAttribute('aria-label')) && (await eng()).rev === 1.8, `${p1.preset}, reverb ${p1.settings.revSize} s`);
    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(300);
    p1 = (await st()).data.projects[0];
    const e2 = await eng();
    check('refazer volta para o Travis com o reverb grande', p1.preset === 'travis' && p1.settings.revSize === 3.5 && e2.rev === 3.5 && (!e2.ir || e2.ir === '3.50|70'), JSON.stringify(e2));
  }
  await page.locator('.preset-btn').click();
  await page.getByRole('menuitemradio', { name: /Hide and Seek/ }).click();
  s = await st();
  check('preset Hide and Seek liga o harmonizador no modo Teclado', s.data.projects[0].preset === 'imogen' && s.data.projects[0].settings.harm === 100 && s.data.projects[0].settings.harmMode === 3);
  check('modo Teclado marcado', await page.getByRole('group', { name: 'Vozes do harmonizador' }).getByRole('button', { name: 'Teclado' }).getAttribute('aria-pressed') === 'true');
  check('teclado do coro aparece embaixo do gráfico', await page.locator('.synth-keys.sk-coro').isVisible()
    && await page.evaluate(() => window.__youtune.engine.keyTarget) === 'coro');
  await shot('03a-coro-teclado');
  await page.keyboard.down('a'); await page.keyboard.down('d'); await page.keyboard.down('g');
  await page.waitForTimeout(150);
  check('teclas seguradas viram as notas do coro', await page.evaluate(() => [...window.__youtune.engine.heldKeys].join()) === '48,52,55');
  await page.keyboard.up('a'); await page.keyboard.up('d'); await page.keyboard.up('g');
  await page.getByRole('button', { name: 'Gravar acordes' }).click();
  await page.waitForTimeout(300);
  await page.keyboard.down('a'); await page.keyboard.down('d'); await page.keyboard.down('g');
  await page.waitForTimeout(500);
  await page.keyboard.up('a'); await page.keyboard.up('d'); await page.keyboard.up('g');
  await page.keyboard.down('f');
  await page.waitForTimeout(400);
  await page.keyboard.up('f');
  await page.getByRole('button', { name: 'Parar', exact: true }).click();
  await page.waitForTimeout(300);
  {
    const hn = (await st()).data.projects[0].harmNotes || [];
    check('acordes gravados na faixa do coro', hn.length === 4 && hn.map((n) => n.n).join() === '48,52,55,53' && hn[3].t > hn[0].t + 0.4
      && (await st()).data.projects[0].synthNotes === undefined, hn.map((n) => `${n.n}@${n.t.toFixed(2)}`).join(' '));
  }
  {
    await page.locator('.preset-btn').click();
    await page.getByRole('menuitemradio', { name: /Instant Crush/ }).click();
    const p0 = (await st()).data.projects[0];
    check('preset Instant Crush liga o harmonizador no modo Instant Crush', p0.preset === 'instantcrush' && p0.settings.harm === 70 && p0.settings.harmMode === 4 && p0.settings.retune === 0);
    check('modo Instant Crush marcado e explicado', await page.getByRole('group', { name: 'Vozes do harmonizador' }).getByRole('button', { name: 'Crush', exact: true }).getAttribute('aria-pressed') === 'true'
      && await page.locator('.harm-hint', { hasText: 'pedal' }).isVisible() && await page.locator('.synth-keys').count() === 0);
    const key0 = p0.settings.key, sc0 = p0.settings.scale;
    await shot('03a2-instant-crush');
    if (SHOTS) {
      const row = page.locator('.talk-row-2');
      await row.scrollIntoViewIfNeeded();
      await row.screenshot({ path: path.join(SHOTS, '03a3-instant-crush-vozes.png') });
    }
    await page.getByRole('button', { name: 'Usar o tom da música' }).click();
    const p1 = (await st()).data.projects[0];
    check('botão põe o tom da música (A# menor natural)', p1.settings.key === 10 && p1.settings.scale === 'minor' && await page.getByRole('button', { name: 'Usar o tom da música' }).count() === 0);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    const p2 = (await st()).data.projects[0];
    check('Ctrl+Z volta o tom de antes', p2.settings.key === key0 && p2.settings.scale === sc0, `${p2.settings.key} ${p2.settings.scale}`);
  }
  await page.getByRole('group', { name: 'Vozes do harmonizador' }).getByRole('button', { name: 'Coral' }).click();
  check('fora do modo Teclado o teclado do coro some', await page.locator('.synth-keys').count() === 0);
  await page.locator('#k-harm').focus();
  await page.keyboard.press('Home');
  s = await st();
  check('knob Harmonizador desliga', s.data.projects[0].settings.harm === 0);
  {
    await page.locator('#k-vibDepth').focus();
    for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowUp');
    const v1 = (await st()).data.projects[0].settings;
    check('knob Vibrato na aba Auto-Tune', v1.vibDepth === 30 && v1.vibRate === 5.5 && v1.vibDelay === 300, `±${v1.vibDepth} cents, ${v1.vibRate} Hz, ${v1.vibDelay} ms`);
    await page.waitForTimeout(400);
    await page.waitForFunction(() => !document.querySelector('.arrange .analyzing, .analyzing'), null, { timeout: 15000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    await shot('03b-vibrato');
    await page.locator('#k-vibDepth').dblclick();
    check('duplo clique desliga o vibrato', (await st()).data.projects[0].settings.vibDepth === 0);
  }
  await page.locator('#k-dist').focus();
  await page.keyboard.press('End');
  await page.getByRole('group', { name: 'Estilo da distorção' }).getByRole('button', { name: 'Rádio' }).click();
  s = await st();
  check('distorção na aba Auto-Tune (knob + estilo)', s.data.projects[0].settings.dist === 100 && s.data.projects[0].settings.distStyle === 1);
  await page.locator('.preset-btn').click();
  await page.getByRole('menuitemradio', { name: /Runaway/ }).click();
  s = await st();
  check('preset Runaway: distorção fuzz pesada', s.data.projects[0].preset === 'runaway' && s.data.projects[0].settings.dist === 80 && s.data.projects[0].settings.distStyle === 2);
  await page.locator('.preset-btn').click();
  await page.getByRole('menuitemradio', { name: /Travis Scott/ }).click();

  console.log('\n== texto de ajuda não cobre os controles');
  for (const [w, h] of [[1366, 640], [1280, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.mouse.move(5, 5);
    await page.waitForTimeout(350);
    const strip = page.locator('.info-strip'), idle = await strip.boundingBox();
    const cut = [], moved = [];
    let seen = 0;
    for (const tab of [/Auto-Tune/, /Efeitos/]) {
      await page.getByRole('tab', { name: tab }).click();
      // passa por cada controle do painel, como o mouse faria
      const els = page.locator('.rack-scroll .knob, .rack-scroll .seg, .rack-scroll .scale-row, .rack-scroll .piano, .rack-scroll .btn, .rack-scroll .select');
      for (let i = 0; i < await els.count(); i++) {
        await els.nth(i).hover({ force: true });
        const r = await strip.evaluate((e) => { const q = e.querySelector('p'); return { h: e.getBoundingClientRect().height, over: q.getBoundingClientRect().bottom > e.getBoundingClientRect().bottom - 6, t: q.innerText }; });
        seen++;
        if (r.over && !cut.includes(r.t)) cut.push(r.t);
        if (r.h !== idle.height) moved.push(r.t.slice(0, 30));
      }
    }
    check(`${w}×${h}: a caixa de ajuda não muda de tamanho`, seen >= 40 && moved.length === 0, `${seen} controles, ${idle.height} px ${moved[0] || ''}`);
    check(`${w}×${h}: nenhum texto de ajuda sai cortado`, cut.length === 0, cut.map((x) => x.length + ' letras: ' + x.slice(0, 40)).join(' | '));
    await page.getByRole('tab', { name: /Auto-Tune/ }).click();
    const seg = page.getByRole('group', { name: 'Vozes do harmonizador' });
    for (const n of ['Terça', 'Crush', 'Coral']) {
      const btn = seg.getByRole('button', { name: n, exact: true });
      await btn.scrollIntoViewIfNeeded();
      const b0 = await btn.boundingBox();
      await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2);
      await page.waitForTimeout(350);
      await page.mouse.down(); await page.mouse.up();
      check(`${w}×${h}: clicar em ${n} com o mouse funciona`, await btn.getAttribute('aria-pressed') === 'true');
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  console.log('\n== tom e escala');
  await page.locator('.pk', { hasText: /^C$/ }).first().click();
  s = await st();
  check('teclado escolhe o tom (Dó)', s.data.projects[0].settings.key === 0);
  await page.locator('#sel-scale').selectOption('chromatic');
  s = await st();
  check('escala cromática', s.data.projects[0].settings.scale === 'chromatic');
  check('mexer à mão desliga o tom automático', s.data.projects[0].autoKey === false && /Escolhido por você/.test(await page.locator('.key-from').innerText()));
  await waitAnalysis();
  await page.getByRole('button', { name: 'Detectar' }).click();
  await page.waitForTimeout(300);
  s = await st();
  const k = s.data.projects[0].settings;
  check('detectar tom encontra Lá menor (ou o relativo Dó maior)', (k.key === 9 && k.scale === 'minor') || (k.key === 0 && k.scale === 'major'), `${k.key} ${k.scale}`);
  check('tom automático ligado de novo', s.data.projects[0].autoKey === true);
  {
    const cur = async () => { const q = (await st()).data.projects[0]; return { k: q.settings.key, s: q.settings.scale, a: q.autoKey }; };
    const same = (x, y) => page.evaluate(([x1, y1]) => sameNotes(x1.k, x1.s, y1.k, y1.s), [x, y]);
    const k0 = await cur(), seen = [k0];
    for (let i = 0; i < 3; i++) { await page.getByRole('button', { name: 'Tentar outro tom' }).click(); await page.waitForTimeout(80); seen.push(await cur()); }
    let distinct = true;
    for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) if (await same(seen[i], seen[j])) distinct = false;
    check('"Tentar outro tom" passa por tons com notas diferentes', distinct && seen[1].a === false, seen.map((x) => x.k + x.s).join(' '));
    await page.getByRole('button', { name: 'Tentar outro tom' }).click();
    check('depois do último volta ao primeiro', await same(await cur(), k0));
    for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
    const u = await cur();
    check('Ctrl+Z volta para o tom automático', u.a === true && await same(u, k0), JSON.stringify(u));
    await waitAnalysis();
  }

  console.log('\n== reprodução');
  await page.getByRole('button', { name: 'Tocar' }).click();
  await page.waitForTimeout(1500);
  const pos = await page.evaluate(() => window.__youtune.engine.position());
  check('toca o áudio', pos > 0.8 && pos < 3, pos.toFixed(2) + ' s');
  const rd = await page.locator('.ro-cell.out .ro-note').innerText();
  check('visor mostra a nota de saída', /^[A-G]#?\d$/.test(rd), rd);
  await shot('04-tocando');
  await page.getByRole('button', { name: 'Processado' }).click();
  await page.getByRole('button', { name: 'Original' }).click();
  check('A/B: ouvir o original', await page.evaluate(() => window.__youtune.engine.comparing));
  await page.keyboard.press('b');
  check('atalho B volta para o processado', !(await page.evaluate(() => window.__youtune.engine.comparing)));
  await page.getByRole('button', { name: 'Pausar' }).click();
  const p1 = await page.evaluate(() => window.__youtune.engine.position());
  await page.waitForTimeout(400);
  const p2 = await page.evaluate(() => window.__youtune.engine.position());
  check('pausa', p1 === p2);
  const box = await page.locator('.arrange').boundingBox();
  await page.mouse.click(box.x + 52 + (box.width - 52) * 0.5, box.y + 200);
  const p3 = await page.evaluate(() => window.__youtune.engine.position());
  check('clicar na linha do tempo pula para o ponto', Math.abs(p3 - 6.16) < 0.4, p3.toFixed(2) + ' s');
  await page.getByRole('tab', { name: /Efeitos/ }).click();
  check('aba Efeitos usa knobs', (await page.locator('.fx-knobs .knob-dial').count()) === 18);
  {
    // noise gate e de-esser chegam ao processador da cadeia
    await page.locator('#fx-gate').focus();
    for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowUp');
    await page.locator('#fx-deess').focus();
    for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(150);
    const cl = await page.evaluate(() => { const c = window.__youtune.engine.chain.clean.parameters; return [c.get('gate').value, c.get('deess').value]; });
    const ps0 = (await st()).data.projects[0].settings;
    check('noise gate e de-esser ligados pelo painel', ps0.gate === -50 && ps0.deess === 40 && cl[0] === -50 && cl[1] === 40, cl.join(' / '));
    await page.locator('#fx-gate').dblclick();
    await page.locator('#fx-deess').dblclick();
    const ps1 = (await st()).data.projects[0].settings;
    check('duplo clique desliga o gate e o de-esser', ps1.gate === -80 && ps1.deess === 0);
  }
  await page.locator('#fx-revMix').focus();
  const rm0 = (await st()).data.projects[0].settings.revMix;
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  s = await st();
  check('knob de efeito atualiza o valor', s.data.projects[0].settings.revMix === rm0 + 2, rm0 + ' -> ' + s.data.projects[0].settings.revMix);
  await page.getByRole('button', { name: 'Grande' }).click();
  s = await st();
  const ps = s.data.projects[0].settings;
  check('ambiência Grande aplica o reverb antigo', ps.revSize === 3.5 && ps.revDamp === 70 && ps.revPredelay === 30 && ps.revMix === 26);
  await page.getByRole('button', { name: 'Seco' }).click();
  s = await st();
  check('ambiência Seco zera o reverb', s.data.projects[0].settings.revMix === 0);
  await shot('05-efeitos');
  await page.getByRole('tab', { name: /Auto-Tune/ }).click();

  console.log('\n== editar notas no gráfico');
  {
    await page.getByRole('button', { name: /Editar notas/ }).click();
    await page.waitForFunction(() => (window.__youtuneNotes || []).length > 5, null, { timeout: 15000 });
    const notes = await page.evaluate(() => window.__youtuneNotes);
    // a nota longa do fim (A3) sobe dois semitons (B3)
    const last = notes.reduce((a, b) => (b.t1 - b.t0 > a.t1 - a.t0 ? b : a));
    const box2 = await page.locator('.arrange').boundingBox();
    await page.mouse.move(box2.x + last.x, box2.y + last.y);
    await page.mouse.down();
    await page.mouse.move(box2.x + last.x, box2.y + last.y - last.rowH, { steps: 4 });
    await page.mouse.move(box2.x + last.x, box2.y + last.y - 2 * last.rowH, { steps: 4 });
    await shot('04a-arrastando-nota');
    await page.mouse.up();
    let ed = (await st()).data.projects[0].noteEdits || [];
    check('arrastar a nota cria a edição', ed.length === 1 && ed[0].to === last.auto + 2 && Math.abs(ed[0].t0 - last.t0) < 0.01, JSON.stringify(ed));
    // a análise roda de novo com a edição: a linha verde vai para a nota nova
    await page.waitForFunction((t) => (window.__youtuneNotes || []).some((n) => n.edited && Math.abs(n.out - n.n) < 0.3 && n.t0 <= t && n.t1 > t), (last.t0 + last.t1) / 2, { timeout: 15000 })
      .then(() => check('linha verde vai para a nota arrastada (B3)', true), () => check('linha verde vai para a nota arrastada (B3)', false));
    await shot('04b-nota-editada');
    // setas: sobe mais um semitom a nota selecionada; Delete volta para a nota da escala
    await page.keyboard.press('ArrowUp');
    ed = (await st()).data.projects[0].noteEdits || [];
    check('seta para cima move a nota selecionada', ed.length === 1 && ed[0].to === last.auto + 3);
    await page.keyboard.press('Delete');
    check('Delete volta a nota para a da escala', ((await st()).data.projects[0].noteEdits || []).length === 0);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    ed = (await st()).data.projects[0].noteEdits || [];
    check('Ctrl+Z desfaz as edições de nota', ed.length === 1 && ed[0].to === last.auto + 2);
    await page.getByRole('button', { name: /Desfazer edições/ }).click();
    check('Desfazer edições limpa tudo', ((await st()).data.projects[0].noteEdits || []).length === 0);
    await page.getByRole('button', { name: /Editando notas/ }).click();
    check('sair do modo de edição', await page.locator('.arrange.editing').count() === 0);
  }

  console.log('\n== exportação');
  // volta a uma configuração conhecida: T-Pain em Lá menor, sem efeitos
  await page.locator('.preset-btn').click();
  await page.getByRole('menuitemradio', { name: /T-Pain/ }).click();
  await page.locator('.pk', { hasText: /^A$/ }).first().click();
  await page.locator('#sel-scale').selectOption('minor');
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.getByRole('switch', { name: /Com efeitos/ }).click();
  await shot('06-exportar');
  let [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar WAV' }).click()]);
  const wavPath = await dl.path();
  const wbuf = fs.readFileSync(wavPath);
  check('WAV baixado', wbuf.toString('ascii', 0, 4) === 'RIFF' && /\.wav$/.test(dl.suggestedFilename()), dl.suggestedFilename() + ', ' + wbuf.length + ' bytes');
  // a nota longa final (A3, cantada 26 cents acima com vibrato) sai afinada no Lá
  const { x, sr } = parseWav(wbuf);
  let worst = 0;
  for (const t of [10.75, 10.95, 11.15]) {
    const m = measurePitch(x, sr, Math.round(t * sr), Math.round(0.04 * sr), midiToHz(57));
    worst = Math.max(worst, Math.abs(cents(m.f, midiToHz(57))));
  }
  check('áudio exportado está afinado (A3)', worst < 8, `pior erro ${worst.toFixed(1)} cents`);
  {
    const hq = await page.evaluate(() => window.__hq);
    check('coro/Formant em alta qualidade no arquivo e na exportação', hq.some((h) => h.ok && !h.off) && hq.some((h) => h.ok && h.off) && !hq.some((h) => !h.ok), JSON.stringify(hq));
  }
  await shot('07-exportado');
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.getByRole('button', { name: 'MP3 · 320 kbps' }).click();
  [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: 'Exportar MP3' }).click()]);
  const mbuf = fs.readFileSync(await dl.path());
  check('MP3 baixado', mbuf[0] === 0xff && (mbuf[1] & 0xe0) === 0xe0 && /\.mp3$/.test(dl.suggestedFilename()), dl.suggestedFilename() + ', ' + mbuf.length + ' bytes');
  await page.getByRole('button', { name: 'Concluir' }).click();
  s = await st();
  check('histórico guarda as 2 exportações', s.data.history.length === 2 && s.data.history[0].format === 'mp3');

  console.log('\n== páginas');
  await page.goto(URL + '#/');
  await page.waitForSelector('.history-item');
  check('início lista o projeto recente e os arquivos processados', await page.locator('.projects-table tbody tr').count() === 1 && await page.locator('.history-item').count() === 2);
  await shot('08-inicio');
  [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.history-item').first().getByRole('button', { name: /Baixar/ }).click()]);
  check('baixar de novo pelo histórico', /\.mp3$/.test(dl.suggestedFilename()));
  await page.getByRole('link', { name: /Meus projetos/ }).click();
  await page.waitForSelector('.projects-table');
  await page.getByRole('button', { name: /Ações de/ }).click();
  await page.getByRole('menuitem', { name: 'Duplicar' }).click();
  check('duplicar projeto', await page.locator('.projects-table tbody tr').count() === 2);
  await page.getByPlaceholder('Buscar projeto').fill('cópia');
  check('busca de projetos', await page.locator('.projects-table tbody tr').count() === 1);
  await page.getByRole('button', { name: /Ações de/ }).click();
  await page.getByRole('menuitem', { name: 'Renomear' }).click();
  await page.locator('#prompt-input').fill('Minha faixa');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByPlaceholder('Buscar projeto').fill('');
  check('renomear projeto', await page.getByText('Minha faixa').count() === 1);
  await page.getByRole('button', { name: /Ações de Minha faixa/ }).click();
  await page.getByRole('menuitem', { name: 'Excluir' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
  check('excluir projeto (com confirmação)', await page.locator('.projects-table tbody tr').count() === 1);
  await shot('09-projetos');
  await page.getByRole('link', { name: 'Biblioteca' }).click();
  await page.waitForSelector('.table');
  check('biblioteca lista o áudio', await page.locator('.table tbody tr').count() === 1);
  await page.getByRole('button', { name: /^Ouvir / }).click();
  await page.waitForTimeout(300);
  check('pré-escuta na biblioteca', await page.locator('.play-chip.on').count() === 1);
  await page.getByRole('button', { name: /^Parar / }).click();
  await shot('10-biblioteca');
  await page.getByRole('tab', { name: /Exportações/ }).click();
  check('aba de exportações', await page.locator('.history-item').count() === 2);

  console.log('\n== configurações');
  await page.getByRole('button', { name: 'Configurações' }).click();
  {
    // digitando de verdade, tecla por tecla: o cursor não pode sair do campo (fill() não pega esse defeito)
    const nm = page.locator('#set-name'), stays = () => nm.evaluate((e) => document.activeElement === e);
    await nm.click();
    await page.keyboard.press('End');
    let ok = true;
    for (let i = 0; i < 9; i++) { await page.keyboard.press('Backspace'); await page.waitForTimeout(45); ok = ok && await stays(); }
    check('apagar o nome inteiro sem sair do campo', ok && await nm.inputValue() === '', JSON.stringify(await nm.inputValue()));
    for (const c of 'MC Teste') { await page.keyboard.press(c === ' ' ? 'Space' : c); await page.waitForTimeout(45); ok = ok && await stays(); }
    check('escrever o nome novo sem sair do campo', ok && await nm.inputValue() === 'MC Teste', JSON.stringify(await nm.inputValue()));
  }
  await shot('11-configuracoes');
  await page.keyboard.press('Escape');
  check('nome do usuário salvo', (await st()).prefs.userName === 'MC Teste' && await page.locator('.sidebar .avatar').innerText() === 'MT');

  console.log('\n== tema');
  // a troca acontece um quadro depois do clique (o tema novo abre num círculo)
  const themeIs = (t) => page.waitForFunction((x) => document.documentElement.dataset.theme === x, t, { timeout: 3000 }).then(() => true, () => false);
  await page.locator('.theme-btn').click();
  check('modo claro liga pela barra lateral', await themeIs('light') && (await st()).prefs.theme === 'light');
  await shot('11a-modo-claro');
  await page.locator('.theme-btn').click();
  check('modo escuro volta', await themeIs('dark'));

  console.log('\n== pílula das opções e menu ao fechar');
  {
    // a pílula para exatamente embaixo da opção ativa, na barra lateral e nos filtros
    const under = (box, on) => page.evaluate(async ([b, o]) => {
      await new Promise((r) => setTimeout(r, 500));
      const el = document.querySelector(b), p = el.querySelector(':scope > .pill').getBoundingClientRect(), a = el.querySelector(o).getBoundingClientRect();
      return Math.max(Math.abs(p.left - a.left), Math.abs(p.right - a.right), Math.abs(p.top - a.top), Math.abs(p.bottom - a.bottom));
    }, [box, on]);
    await page.locator('.nav-item', { hasText: 'Biblioteca' }).click();
    const nav = await under('.nav', '.active');
    check('barra lateral: pílula na página aberta', nav <= 1.5, String(nav));
    await page.getByRole('tab', { name: /Áudios/ }).click();
    await page.getByRole('button', { name: 'Importados', exact: true }).click();
    const seg = await under('.toolbar .seg', '[aria-pressed="true"]');
    check('filtros: pílula na opção escolhida', seg <= 1.5, String(seg));
    // desliza de verdade, até com as animações desligadas no sistema
    for (const [rm, para] of [['no-preference', 'Todos'], ['reduce', 'Importados'], ['reduce', 'Todos']]) {
      await page.emulateMedia({ reducedMotion: rm });
      const n = await page.evaluate(async (nome) => {
        const seg = document.querySelector('.toolbar .seg'), p = seg.querySelector('.pill'), xs = new Set(), t0 = performance.now();
        Array.from(seg.querySelectorAll('button')).find((b) => b.textContent === nome).click();
        while (performance.now() - t0 < 600) { await new Promise(requestAnimationFrame); xs.add(Math.round(p.getBoundingClientRect().left)); }
        return xs.size;
      }, para);
      check(`filtros: a pílula desliza (${rm}, ${para})`, n >= 5, n + ' posições');
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.getByRole('button', { name: /^Ações de/ }).first().click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    check('menu fechado não deixa nada na tela', await page.locator('.menu, .menu-ghost').count() === 0);
    await page.locator('.nav-item', { hasText: 'Auto-Tune' }).click();
  }

  console.log('\n== microfone e gravação');
  await page.getByRole('button', { name: 'Novo projeto' }).first().click();
  await shot('12-novo-projeto');
  await page.getByRole('dialog').getByRole('button', { name: 'Gravar com microfone' }).click();
  await page.waitForURL(/#\/editor\//);
  await page.getByRole('button', { name: 'Ligar microfone' }).click();
  await page.waitForTimeout(1500);
  check('microfone liga', await page.evaluate(() => window.__youtune.engine.micOn));
  const live = await page.evaluate(() => { const f = window.__youtune.engine.last; return f && f.voiced; });
  check('voz ao vivo detectada', !!live);

  console.log('\n== atraso');
  const lat0 = await page.evaluate(() => window.__youtune.engine.latency);
  check('atraso do autotune na faixa grave ~36 ms', Math.abs(lat0 * 1000 - 35.9) < 1, (lat0 * 1000).toFixed(1) + ' ms');
  check('medidor de atraso aparece', await page.locator('.lat-tag').isVisible(), await page.locator('.lat-tag').innerText());
  await page.getByRole('group', { name: 'Faixa da voz' }).getByRole('button', { name: 'Média' }).click();
  await page.waitForTimeout(900);
  const lat1 = await page.evaluate(() => window.__youtune.engine.latency);
  const live1 = await page.evaluate(() => { const f = window.__youtune.engine.last; return !!(f && f.voiced); });
  check('faixa média: atraso cai para ~25 ms e a voz continua sendo afinada', Math.abs(lat1 * 1000 - 25.1) < 1 && live1, (lat1 * 1000).toFixed(1) + ' ms');
  check('faixa salva no projeto', (await st()).data.projects[0].settings.voiceRange === 'media');
  await page.getByRole('group', { name: 'Faixa da voz' }).getByRole('button', { name: 'Grave' }).click();

  console.log('\n== voz em chamadas');
  await page.getByRole('button', { name: 'Usar em chamadas' }).click();
  const callDlg = page.getByRole('dialog', { name: 'Usar a voz em chamadas' });
  check('janela de chamadas abre', await callDlg.isVisible());
  await callDlg.getByRole('switch', { name: /Enviar a voz para a chamada/ }).click();
  await page.waitForTimeout(400);
  check('envio para a chamada liga', await page.evaluate(() => window.__youtune.engine.callOn));
  const callDb = await page.evaluate(async () => {
    const stream = window.__youtune.engine.callStream;
    const ctx = new AudioContext();
    const an = ctx.createAnalyser(); an.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(an);
    await ctx.resume();
    const buf = new Float32Array(an.fftSize);
    let peak = 0;
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 40));
      an.getFloatTimeDomainData(buf);
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
    }
    ctx.close();
    return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
  });
  check('a voz processada chega na saída da chamada', callDb > -40, callDb.toFixed(1) + ' dB');
  await shot('13a-chamadas');
  await callDlg.getByRole('switch', { name: /Enviando a voz/ }).click();
  check('envio para a chamada desliga', !(await page.evaluate(() => window.__youtune.engine.callOn)));
  await page.keyboard.press('Escape');
  check('botão volta para "Usar em chamadas"', await page.getByRole('button', { name: 'Usar em chamadas' }).isVisible());
  await page.getByRole('button', { name: 'Gravar', exact: true }).click();
  await page.waitForTimeout(2600);
  await shot('13-gravando');
  {
    // o microfone falso canta Lá, Dó, Ré e Mi: o tom achado tem de aceitar as quatro notas
    const lk = await page.evaluate(() => { const q = window.__youtune.getState().data.projects[0]; const n = scaleNotes(q.settings.key, q.settings.scale); return { ok: q.autoKey && [9, 0, 2, 4].every((i) => n[i]), k: q.settings.key + q.settings.scale }; });
    check('ao vivo: tom achado pela voz do microfone', lk.ok && /Achado pela sua voz/.test(await page.locator('.key-from').innerText()), lk.k);
  }
  await page.getByRole('button', { name: 'Parar gravação' }).click();
  await page.waitForTimeout(800);
  s = await st();
  const rec = s.data.projects.find((p) => p.name.startsWith('Gravação'));
  const take = rec && s.data.audio.find((a) => a.id === rec.audioId);
  check('gravação vira o áudio do projeto', !!take && take.kind === 'take' && take.duration > 2 && take.duration < 3.5, take ? take.duration.toFixed(2) + ' s' : 'sem áudio');
  check('editor volta para o modo arquivo', await page.getByRole('button', { name: 'Tocar' }).isVisible());
  await waitAnalysis();
  await shot('14-gravacao-no-editor');

  console.log('\n== persistência');
  await page.reload();
  await page.waitForSelector('.editor');
  await waitAnalysis();
  s = await st();
  check('dados continuam depois de recarregar', s.data.projects.length === 2 && s.data.audio.length === 2 && s.data.history.length === 2);

  console.log('\n== beat');
  const beatWav = path.join(require('os').tmpdir(), 'youtune-beat-120.wav');
  {
    // 8 s de beat a 120 BPM: bumbo nos tempos 1 e 3, caixa no 2 e 4, chimbal em colcheias
    const bsr = 44100, n = bsr * 8, L = new Float32Array(n);
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
    for (let k = 0; k < 32; k++) {
      const i0 = Math.round(k * 0.25 * bsr);
      for (let j = 0; j < bsr * 0.2 && i0 + j < n; j++) {
        const t = j / bsr;
        if (k % 4 === 0) L[i0 + j] += 0.7 * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-t * 30)) * t) * Math.exp(-t * 9);
        if (k % 4 === 2) L[i0 + j] += 0.35 * rnd() * Math.exp(-t * 22);
        L[i0 + j] += 0.08 * rnd() * Math.exp(-t * 90);
      }
    }
    const b = Buffer.alloc(44 + n * 4);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8);
    b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(bsr, 24);
    b.writeUInt32LE(bsr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
    for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, L[i])) * 32767 | 0; b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4); }
    fs.writeFileSync(beatWav, b);
  }
  await page.getByRole('button', { name: 'Adicionar beat' }).click();
  const beatDlg = page.getByRole('dialog', { name: 'Beat' });
  await beatDlg.locator('input[type=file]').setInputFiles(beatWav);
  await page.waitForFunction(() => window.__youtune.getState().data.projects.some((p) => p.beatId), null, { timeout: 15000 });
  s = await st();
  const bp = s.data.projects.find((p) => p.beatId);
  const beatItem = s.data.audio.find((a) => a.id === bp.beatId);
  check('beat importado no projeto', !!beatItem && beatItem.kind === 'beat' && Math.abs(beatItem.duration - 8) < 0.05);
  check('andamento do beat detectado e usado no eco', beatItem && Math.abs(beatItem.bpm - 120) <= 1 && bp.settings.bpm === beatItem.bpm, beatItem && beatItem.bpm + ' BPM');
  await shot('14a-beat');
  await beatDlg.getByRole('button', { name: 'Pronto' }).click();
  await page.waitForTimeout(300);
  check('beat carregado no motor', await page.evaluate(() => { const b = window.__youtune.engine.beat; return !!b && Math.abs(b.duration - 8) < 0.05; }));
  check('beat só de bateria não manda no tom', !/seu beat/.test(await page.locator('.key-from').innerText()), await page.locator('.key-from span').innerText());
  {
    // troca por um beat com acordes em Fá# maior: o tom do projeto acompanha o beat, não a voz
    const bsr = 44100, n = bsr * 8, buf = Buffer.alloc(44 + n * 2), x = new Float32Array(n);
    [[54, 58, 61], [59, 63, 66], [61, 65, 68], [54, 58, 61]].forEach((ch, q) => ch.concat(ch[0] - 12).forEach((m) => {
      const f = 440 * 2 ** ((m - 69) / 12);
      for (let i = 0; i < bsr * 2; i++) { const t = i / bsr; for (let h = 1; h < 6; h++) x[q * bsr * 2 + i] += 0.06 * Math.sin(2 * Math.PI * f * h * t) / h * Math.exp(-t); }
    }));
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(bsr, 24); buf.writeUInt32LE(bsr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-1, Math.min(1, x[i])) * 32767 | 0, 44 + i * 2);
    const id0 = bp.beatId, set0 = { key: bp.settings.key, scale: bp.settings.scale };
    await page.locator('.beat-btn').click();
    await beatDlg.locator('input[type=file]').setInputFiles({ name: 'youtune-acordes.wav', mimeType: 'audio/wav', buffer: buf });
    await page.waitForFunction((id) => window.__youtune.getState().data.projects.some((p) => p.beatId && p.beatId !== id), id0, { timeout: 15000 });
    await beatDlg.getByRole('button', { name: 'Pronto' }).click();
    await page.waitForTimeout(900);
    const keyNow = () => page.evaluate((pid) => { const q = window.__youtune.getState().data.projects.find((p) => p.id === pid).settings; return { fs: sameNotes(q.key, q.scale, 6, 'major'), key: q.key, scale: q.scale }; }, bp.id);
    const k1 = await keyNow();
    check('beat com melodia: o tom do projeto acompanha o beat', k1.fs && /Achado pelo seu beat/.test(await page.locator('.key-from').innerText()), await page.locator('.key-name').innerText());
    await shot('14b-tom-do-beat');
    // volta para o beat de bateria: o tom volta a vir da voz
    await page.evaluate(([pid, bid]) => window.__youtune.actions.updateProject(pid, { beatId: bid }), [bp.id, id0]);
    await page.waitForTimeout(900);
    const k2 = await keyNow();
    check('sem melodia no beat, o tom volta a vir da voz', k2.key === set0.key && k2.scale === set0.scale, `${k2.key} ${k2.scale}`);
  }
  check('nome do beat no cabeçalho', (await page.locator('.ed-meta').innerText()).includes('youtune-beat-120'));
  await page.getByRole('button', { name: 'Exportar' }).click();
  check('exportação oferece "Com o beat"', await page.getByRole('switch', { name: /Com o beat/ }).getAttribute('aria-checked') === 'true');
  await page.getByRole('button', { name: 'WAV · 16 bits' }).click();
  [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar WAV' }).click()]);
  {
    const { x: bx, sr: bsr } = parseWav(fs.readFileSync(await dl.path()));
    let e = 0, pk = 0;
    const a0 = Math.round(5 * bsr), a1 = Math.round(7 * bsr);
    for (let i = a0; i < a1; i++) e += bx[i] * bx[i];
    for (const v of bx) pk = Math.max(pk, Math.abs(v));
    const db = 10 * Math.log10(e / (a1 - a0) + 1e-12);
    check('música exportada tem o beat inteiro (depois da voz acabar)', bx.length / bsr >= 7.99 && db > -40 && pk <= 0.98, `${(bx.length / bsr).toFixed(2)} s, beat ${db.toFixed(0)} dB, pico ${pk.toFixed(2)}`);
  }
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.getByRole('switch', { name: /Com o beat/ }).click();
  [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar WAV' }).click()]);
  {
    const { x: vx, sr: vsr } = parseWav(fs.readFileSync(await dl.path()));
    check('sem o beat sai só o vocal', vx.length / vsr < 5, (vx.length / vsr).toFixed(2) + ' s');
  }
  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.getByRole('group', { name: 'Fonte do áudio' }).getByRole('button', { name: /Microfone/ }).click();
  await page.getByRole('button', { name: 'Ligar microfone' }).click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Tocar beat' }).click();
  check('beat toca para ensaiar', await page.evaluate(() => window.__youtune.engine.beatPlaying));
  await page.getByRole('button', { name: 'Parar beat' }).click();
  await page.getByRole('button', { name: 'Gravar', exact: true }).click();
  await page.waitForTimeout(300);
  check('gravar com beat: o beat começa junto', await page.evaluate(() => window.__youtune.engine.beatPlaying && window.__youtune.engine.recording));
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Parar gravação' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Usar gravação nova' }).click();
  await page.waitForTimeout(800);
  s = await st();
  {
    const p2 = s.data.projects.find((p) => p.beatId);
    const t2 = s.data.audio.find((a) => a.id === p2.audioId);
    check('tomada gravada em cima do beat vira o áudio do projeto', !!t2 && t2.kind === 'take' && t2.duration > 1.8 && t2.duration < 3 && !(await page.evaluate(() => window.__youtune.engine.beatPlaying)),
      t2 ? t2.duration.toFixed(2) + ' s' : 'sem áudio');
  }

  console.log('\n== synth');
  await page.getByRole('group', { name: 'Fonte do áudio' }).getByRole('button', { name: /Arquivo/ }).click();
  check('sem aba Synth no editor (ela mora na página Synths)', await page.getByRole('tab').count() === 2);
  // projeto antigo, com o synth ligado na voz: a aba continua lá
  await page.evaluate(() => { const y = window.__youtune, p = y.getState().data.projects.find((x) => x.beatId); y.actions.updateProject(p.id, { synth: { ...p.synth, voice: 5 } }); });
  await page.getByRole('tab', { name: /Synth/ }).click();
  await page.evaluate(() => { const y = window.__youtune, p = y.getState().data.projects.find((x) => x.beatId); y.actions.updateProject(p.id, { synth: { ...p.synth, voice: 0 } }); });
  check('projeto que já usava o synth mantém a aba, mesmo ao desligar', await page.getByRole('tab').count() === 3);
  check('aba Synth mostra o painel e o teclado', await page.locator('#sy-cut').isVisible() && await page.locator('.synth-keys').isVisible());
  {
    const labels = await page.locator('.synth-keys .sk-k').allInnerTexts();
    check('teclas mostram a letra do teclado do computador', labels.length === 17 && labels.includes('A') && labels.includes('Ç') && labels.includes('W'), labels.join(' '));
    const keysOnScreen = await page.locator('.synth-keys .sk-piano > button').count();
    const unlabeled = await page.locator('.synth-keys .sk-piano > button:not(:has(.sk-k))').count();
    check('piano da tela só tem as teclas que o teclado do computador toca', keysOnScreen === 17 && unlabeled === 0, `${keysOnScreen} teclas, ${unlabeled} sem letra`);
    await page.locator('.synth-keys').screenshot({ path: SHOTS ? path.join(SHOTS, 'teclado-letras.png') : '/dev/null' }).catch(() => undefined);
  }
  await page.getByRole('button', { name: /^Som do synth/ }).click();
  await page.getByRole('menuitemradio', { name: /^Baixo Moog/ }).click();
  const syProj = async () => (await st()).data.projects.find((p) => p.beatId);
  check('som pronto Baixo Moog aplicado', ((await syProj()).synth || {}).oc1 === -1);
  const synthPeak = () => page.evaluate(() => {
    const e = window.__youtune.engine;
    if (!e.__an) { e.__an = e.ctx.createAnalyser(); e.__an.fftSize = 2048; e.moogOut.connect(e.__an); }
    const b = new Float32Array(2048);
    e.__an.getFloatTimeDomainData(b);
    let p = 0; for (const v of b) p = Math.max(p, Math.abs(v));
    return p;
  });
  await synthPeak();
  await page.waitForTimeout(200);
  await page.keyboard.down('h');
  await page.waitForTimeout(400);
  const pOn = await synthPeak();
  await page.keyboard.up('h');
  await page.waitForTimeout(900);
  const pOff = await synthPeak();
  check('teclado do computador toca o synth e solta', pOn > 0.02 && pOff < 0.002, `pico ${pOn.toFixed(3)} tocando, ${pOff.toExponential(1)} depois`);
  const keyC4 = page.getByRole('button', { name: 'Tocar C4' });
  await keyC4.hover();
  await page.mouse.down();
  await page.waitForTimeout(300);
  const pMouse = await synthPeak();
  check('piano da tela toca o synth', pMouse > 0.02 && await keyC4.evaluate((el) => el.classList.contains('down')));
  await page.mouse.up();
  await page.waitForTimeout(200);

  await page.getByRole('button', { name: 'Gravar faixa' }).click();
  await page.waitForTimeout(300);
  check('gravar faixa toca o áudio do projeto', await page.evaluate(() => window.__youtune.engine.playing && window.__youtune.engine.synthRecording));
  for (const k of ['a', 'd', 'g']) {
    await page.keyboard.down(k);
    if (k === 'd') { await page.keyboard.down('ArrowDown'); await page.waitForTimeout(300); await page.keyboard.up('ArrowDown'); }
    else await page.waitForTimeout(300);
    await page.keyboard.up(k); await page.waitForTimeout(80);
  }
  await page.getByRole('button', { name: 'Parar', exact: true }).click();
  await page.waitForTimeout(300);
  let notes = (await syProj()).synthNotes || [];
  check('faixa do synth gravada com as notas tocadas', notes.length === 3 && notes.map((n) => n.n).join() === '48,52,55'
    && notes.every((n) => n.d > 0.2 && n.d < 0.45) && notes[1].t > notes[0].t + 0.3, notes.map((n) => `${n.n}@${n.t.toFixed(2)}+${n.d.toFixed(2)}`).join(' '));
  check('notas da faixa aparecem no teclado do synth', (await page.locator('.sk-count').innerText()) === '3 notas na faixa');
  {
    const bends = (await syProj()).synthBends || [];
    const low = bends.find((b) => b.v === -1);
    check('pitch bend gravado junto com a faixa', !!low && low.t > notes[1].t && low.t < notes[1].t + notes[1].d + 0.25 && bends[bends.length - 1].v === 0,
      bends.map((b) => `${b.v.toFixed(2)}@${b.t.toFixed(2)}`).slice(0, 4).join(' ') + ` … (${bends.length})`);
  }
  await shot('15-synth');
  await page.keyboard.press('Control+z');
  check('Ctrl+Z desfaz a gravação da faixa', ((await syProj()).synthNotes || []).length === 0 && ((await syProj()).synthBends || []).length === 0);
  await page.keyboard.press('Control+Shift+z');
  check('Ctrl+Shift+Z refaz', ((await syProj()).synthNotes || []).length === 3 && ((await syProj()).synthBends || []).some((b) => b.v === -1));

  const exportRms = async (track) => {
    await page.getByRole('button', { name: 'Exportar' }).click();
    const sw = page.getByRole('switch', { name: /Com a faixa do synth \(3 notas\)/ });
    const ok = await sw.isVisible();
    if ((await sw.getAttribute('aria-checked') === 'true') !== track) await sw.click();
    await page.getByRole('switch', { name: /Com o beat/ }).click();
    await page.getByRole('button', { name: 'WAV · 16 bits' }).click();
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar WAV' }).click()]);
    const { x, sr: r } = parseWav(fs.readFileSync(await d.path()));
    await page.getByRole('button', { name: 'Concluir' }).click();
    let e = 0;
    const n0 = Math.round(notes[0].t * r), n1 = Math.round((notes[2].t + notes[2].d) * r);
    for (let i = n0; i < n1; i++) e += x[i] * x[i];
    return { ok, rms: Math.sqrt(e / (n1 - n0)), x, n0, n1 };
  };
  const noSynth = await exportRms(false);
  const withTrack = await exportRms(true);
  await page.locator('#sy-voice').focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+ArrowUp');
  check('knob Na voz liga o synth junto com a voz', (await syProj()).synth.voice === 100);
  const voiceSynth = await exportRms(false);
  check('exportação oferece a faixa do synth', withTrack.ok);
  {
    // a diferença entre as duas exportações é só a faixa do synth (a mixagem com a faixa pode ter sido
    // abaixada para não passar de 0 dB: o ganho g sai do trecho sem notas)
    const a = withTrack.x, b = noSynth.x, i2 = withTrack.n1 + 20000, i3 = Math.min(a.length, b.length);
    let ab = 0, bb = 0;
    for (let i = i2; i < i3; i++) { ab += a[i] * b[i]; bb += b[i] * b[i]; }
    const g = bb > 0 ? ab / bb : 1;
    const r = (i0, i1) => { let e = 0; for (let i = i0; i < i1; i++) e += (a[i] - g * b[i]) ** 2; return Math.sqrt(e / (i1 - i0)); };
    const inNotes = r(withTrack.n0, withTrack.n1), after = r(i2, i3);
    check('faixa do synth entra na exportação', inNotes > 0.02 && after < inNotes * 0.05, `faixa ${inNotes.toFixed(3)} nas notas, ${after.toExponential(1)} depois`);
  }
  check('synth na voz entra na exportação', voiceSynth.rms > noSynth.rms * 1.1, `${voiceSynth.rms.toFixed(3)} vs ${noSynth.rms.toFixed(3)}`);

  // sons de músicas de trap: menu, fonte e recursos novos (poli, arpejador)
  await page.getByRole('button', { name: /^Som do synth/ }).click();
  check('menu de sons tem as músicas de trap', await page.getByText('Músicas de trap', { exact: true }).isVisible() && await page.getByRole('menuitemradio', { name: /^20 Min/ }).count() === 1
    && await page.getByRole('menuitemradio', { name: /^XO Tour Llif3/ }).isVisible());
  await page.getByRole('menuitemradio', { name: /^STARGAZING/ }).click();
  {
    const sy = (await syProj()).synth;
    check('preset STARGAZING: polifônico, com unison e reverb', sy.poly === 1 && sy.uni === 2 && sy.rvb === 30 && sy.voice === 100 && await page.locator('.synth-meta .tag').innerText() === 'Parte com fonte');
  }
  await page.locator('.synth-meta').getByRole('button', { name: 'De onde vêm esses valores?' }).click();
  check('fontes do preset de synth', await page.getByRole('dialog').getByRole('link').count() >= 1 && await page.getByRole('dialog').getByText(/Syntorial/).first().isVisible());
  await shot('16-synth-fontes');
  await page.keyboard.press('Escape');
  await synthPeak();
  for (const k of ['a', 'd', 'g']) await page.keyboard.down(k);
  await page.waitForTimeout(500);
  const pChord = await synthPeak();
  for (const k of ['a', 'd', 'g']) await page.keyboard.up(k);
  check('acorde no modo poli soa', pChord > 0.05, pChord.toFixed(3));
  await page.getByRole('button', { name: /^Som do synth/ }).click();
  await page.getByRole('menuitemradio', { name: /^20 Min/ }).click();
  {
    const sy = (await syProj()).synth;
    check('preset 20 Min: um som só, serra + pulso uma oitava abaixo, sobe no ataque e cai ao soltar', sy.w1 === 2 && sy.w2 === 4 && sy.oc2 === -1 && sy.lv2 === 60 && sy.pe === -12 && sy.pr === -12 && await page.locator('.synth-meta .tag').innerText() === 'Parte com fonte');
  }
  {
    // pitch bend pela seta ↓: a faixa desce e volta ao meio ao soltar
    await page.keyboard.down('ArrowDown');
    await page.waitForTimeout(400);
    const down = Number(await page.locator('.sk-bend').getAttribute('aria-valuenow'));
    await page.keyboard.up('ArrowDown');
    await page.waitForTimeout(400);
    const back = Number(await page.locator('.sk-bend').getAttribute('aria-valuenow'));
    check('pitch bend pela seta ↓ desce e volta', down === -1 && back === 0, `${down} -> ${back}`);
  }
  await page.getByRole('heading', { name: 'Afinação', exact: true }).scrollIntoViewIfNeeded();
  await shot('17b-synth-afinacao');
  await page.getByRole('heading', { name: 'Efeitos do synth', exact: true }).scrollIntoViewIfNeeded();
  await shot('17c-synth-efeitos');
  await page.getByRole('combobox', { name: 'Modo do arpejador' }).selectOption('3');
  await page.getByRole('combobox', { name: 'Divisão do arpejador' }).selectOption({ label: '1/16' });
  check('arpejador liga pelo menu', (await syProj()).synth.arp === 3 && await page.getByRole('combobox', { name: 'Modo do arpejador' }).inputValue() === '3');
  await page.waitForTimeout(1500);
  {
    // arpejo: com as teclas seguradas o som pulsa (liga e desliga a cada passo)
    for (const k of ['a', 'd', 'g']) await page.keyboard.down(k);
    const vals = [];
    for (let i = 0; i < 16; i++) { await page.waitForTimeout(37); vals.push(await synthPeak()); }
    for (const k of ['a', 'd', 'g']) await page.keyboard.up(k);
    check('arpejador toca no teclado', Math.max(...vals) > 0.03, vals.map((v) => v.toFixed(2)).join(' '));
  }
  await shot('17-synth-famosos');

  console.log('\n== rascunho descartado');
  {
    const before = await st();
    const draft = before.data.projects.find((p) => p.saved === false);
    const draftAudio = draft && draft.audioId;
    await page.goto(URL + '#/');
    await page.waitForTimeout(500);
    const after = await st();
    check('sair do editor sem salvar descarta o rascunho e a gravação dele', !!draft && !after.data.projects.some((p) => p.id === draft.id)
      && !after.data.audio.some((a) => a.id === draftAudio) && after.data.audio.some((a) => a.kind === 'beat'),
      `${before.data.projects.length} -> ${after.data.projects.length} projetos`);
    check('projeto salvo continua', after.data.projects.length >= 1 && after.data.projects.every((p) => p.saved !== false));
  }

  console.log('\n== telas menores');
  for (const [w, h, name] of [[1024, 768, 'tablet'], [390, 844, 'celular']]) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(URL + '#/');
    await page.waitForTimeout(400);
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    check(`início sem rolagem lateral (${name})`, !over);
    check(`a logo aparece uma vez no início (${name})`, await page.locator('.logo:visible').count() === 1);
    await shot(`15-${name}-inicio`);
    await page.goto(URL + '#/projetos');
    await page.locator('.projects-table tbody tr').first().click();
    await page.waitForSelector('.editor');
    await waitAnalysis();
    const over2 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    check(`editor sem rolagem lateral (${name})`, !over2);
    await shot(`16-${name}-editor`);
  }

  check('nenhum erro no console', errors.length === 0, errors.join(' | '));
  await browser.close();
  srv.close();
  console.log(`\n${C.oks} ok, ${C.fails} falhas`);
  process.exit(C.fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
