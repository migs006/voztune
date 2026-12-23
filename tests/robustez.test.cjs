/*
 * Testes de robustez sem navegador: limites do WAV, MP3 longo sem cópias inteiras do áudio,
 * e a checagem de caminho do servidor de desenvolvimento (vite.config.mts → scripts/engine-path.mjs).
 *   node tests/robustez.test.cjs
 */
'use strict';
const vm = require('vm');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checker } = require('./web.cjs');

const ROOT = path.join(__dirname, '..');
const C = checker();
const check = C.check;

/** Carrega um script do motor (js/…) como o navegador faria, com o lamejs junto. */
function loadEngine(file, extra = {}) {
  const ctx = { console, Blob, setTimeout, Math, Uint8Array, Float32Array, Int16Array, module: { exports: {} }, ...extra };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/vendor/lame.min.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx);
  return ctx.module.exports;
}

async function wavTests() {
  console.log('\n== WAV');
  const { encodeWav, WAV_MAX_DATA } = loadEngine('js/wav.js');
  const sr = 48000, n = 300001;   // mais de um pedaço interno, com resto
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = Math.sin(i * 0.01) * 1.2; R[i] = -L[i] * 0.5; }
  const buf = Buffer.from(await encodeWav(L, R, sr).arrayBuffer());
  check('tamanho do arquivo = 44 + 4 bytes por quadro', buf.length === 44 + n * 4, String(buf.length));
  check('cabeçalho RIFF/WAVE/data com tamanhos certos',
    buf.toString('ascii', 0, 4) === 'RIFF' && buf.readUInt32LE(4) === 36 + n * 4 && buf.toString('ascii', 8, 12) === 'WAVE'
    && buf.toString('ascii', 36, 40) === 'data' && buf.readUInt32LE(40) === n * 4 && buf.readUInt32LE(24) === sr);
  let ok = true;
  for (const i of [0, 1, 262143, 262144, 262145, n - 1]) {
    const q = (x) => { const s = Math.max(-1, Math.min(1, x)); return s < 0 ? Math.round(s * 32768) : Math.round(s * 32767); };
    if (buf.readInt16LE(44 + i * 4) !== q(L[i]) || buf.readInt16LE(46 + i * 4) !== q(R[i])) ok = false;
  }
  check('amostras certas inclusive na emenda dos pedaços (com saturação em ±1)', ok);

  // o maior tamanho que cabe e o primeiro que não cabe (arrays falsos: o limite é checado antes de ler o áudio)
  const maxFrames = Math.floor(WAV_MAX_DATA / 4);
  const fake = (len) => ({ length: len });
  let msg = '';
  try { encodeWav(fake(maxFrames + 1), fake(maxFrames + 1), sr); } catch (e) { msg = e.message; }
  check('acima de 4 GB: erro claro em vez de arquivo corrompido', /longo demais para WAV/.test(msg) && /MP3/.test(msg), msg);
  check('a mensagem diz quantos minutos cabem (~372 min a 48 kHz)', /cerca de 372 minutos/.test(msg));
  check('36 + dados do maior WAV aceito ainda cabe em 32 bits', 36 + maxFrames * 4 <= 0xFFFFFFFF);
  msg = '';
  try { encodeWav(L, R.subarray(1), sr); } catch (e) { msg = e.message; }
  check('canais de tamanhos diferentes: erro', /mesmo tamanho/.test(msg));
  const mono = Buffer.from(await encodeWav(L, null, sr).arrayBuffer());
  let same = true;
  for (let i = 0; i < n; i += 997) if (mono.readInt16LE(44 + i * 2) !== buf.readInt16LE(44 + i * 4)) same = false;
  check('mono: metade do tamanho, cabeçalho certo e as mesmas amostras', same && mono.length === 44 + n * 2
    && mono.readUInt16LE(22) === 1 && mono.readUInt16LE(32) === 2 && mono.readUInt32LE(28) === sr * 2 && mono.readUInt32LE(40) === n * 2);
  msg = '';
  try { encodeWav(L, undefined, sr); } catch (e) { msg = e.message; }
  check('esquecer o canal direito continua sendo erro', /mesmo tamanho/.test(msg));
  msg = '';
  try { encodeWav(L, R, 0); } catch (e) { msg = e.message; }
  check('taxa de amostragem inválida: erro', /taxa de amostragem/.test(msg));
  const empty = Buffer.from(await encodeWav(new Float32Array(0), new Float32Array(0), sr).arrayBuffer());
  check('áudio vazio gera só o cabeçalho válido', empty.length === 44 && empty.readUInt32LE(40) === 0);
}

async function mp3Tests() {
  console.log('\n== MP3 longo');
  // conta os Int16Array criados: a conversão não pode mais copiar o áudio inteiro
  let biggest = 0;
  class I16 extends Int16Array {
    constructor(...a) { super(...a); if (this.length > biggest) biggest = this.length; }
  }
  let yields = 0;
  const st = (fn, ms) => { yields++; return setTimeout(fn, ms); };
  const { encodeMp3, MP3_BITRATE } = loadEngine('js/mp3.js', { Int16Array: I16, setTimeout: st });
  const sr = 48000, secs = 60, n = sr * secs;
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = 0.5 * Math.sin(i * 2 * Math.PI * 220 / sr); R[i] = 0.5 * Math.sin(i * 2 * Math.PI * 330 / sr); }
  const prog = [];
  const t0 = Date.now();
  const blob = await encodeMp3(L, R, sr, (f) => prog.push(f));
  const ms = Date.now() - t0;
  const bytes = blob.size;
  const expect = MP3_BITRATE * 1000 / 8 * secs;
  check('320 kbps mantido (tamanho ≈ 320 kbps × duração)', Math.abs(bytes - expect) / expect < 0.02, `${bytes} bytes, esperado ~${expect}`);
  check('nenhuma cópia inteira em 16 bits (maior Int16Array ≤ 1 quadro de 1152… do lamejs)', biggest < n / 10, `maior: ${biggest} amostras, áudio: ${n}`);
  check('cede a vez para a interface ~1 vez por segundo de áudio', yields >= secs, `${yields} pausas`);
  check('progresso sobe até 1', prog.length >= secs && prog.every((p, i) => i === 0 || p >= prog[i - 1]) && prog[prog.length - 1] === 1);
  const head = Buffer.from(await blob.slice(0, 4).arrayBuffer());
  check('começa com cabeçalho de quadro MPEG-1 Layer III a 320 kbps / 48 kHz',
    head[0] === 0xFF && (head[1] & 0xFE) === 0xFA && (head[2] >> 4) === 0xE && ((head[2] >> 2) & 3) === 1);
  console.log(`  (60 s de áudio codificados em ${(ms / 1000).toFixed(1)} s)`);
  let msg = '';
  try { await encodeMp3(L, R.subarray(1), sr); } catch (e) { msg = e.message; }
  check('canais de tamanhos diferentes: erro', /mesmo tamanho/.test(msg));
}

async function pathTests() {
  console.log('\n== servidor de desenvolvimento: caminhos de /js/');
  const { engineFile } = await import(path.join(ROOT, 'scripts/engine-path.mjs'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'youtune-path-'));
  fs.mkdirSync(path.join(tmp, 'js/vendor'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'js-other'));
  fs.writeFileSync(path.join(tmp, 'js/a.js'), '1');
  fs.writeFileSync(path.join(tmp, 'js/vendor/b.js'), '2');
  fs.writeFileSync(path.join(tmp, 'js-other/segredo.js'), '3');
  fs.writeFileSync(path.join(tmp, 'segredo.txt'), '4');
  let link = true;
  try { fs.symlinkSync(path.join(tmp, 'segredo.txt'), path.join(tmp, 'js/link.js')); } catch { link = false; }
  const real = (p) => fs.realpathSync(path.join(tmp, p));
  check('arquivo normal é servido', engineFile(tmp, '/js/a.js') === real('js/a.js'));
  check('com ?v=hash também', engineFile(tmp, '/js/a.js?v=123abc') === real('js/a.js'));
  check('subpasta (vendor) é servida', engineFile(tmp, '/js/vendor/b.js') === real('js/vendor/b.js'));
  check('".." voltando para dentro de js/ ainda funciona', engineFile(tmp, '/js/vendor/../a.js') === real('js/a.js'));
  check('".." saindo da pasta é recusado', engineFile(tmp, '/js/../segredo.txt') === null);
  check('pasta com nome parecido (js-other) é recusada', engineFile(tmp, '/js/../js-other/segredo.js') === null);
  check('vários ".." são recusados', engineFile(tmp, '/js/../../../../etc/passwd') === null);
  check('a própria pasta js/ não é servida', engineFile(tmp, '/js/') === null && engineFile(tmp, '/js/vendor') === null);
  check('arquivo inexistente segue para o Vite', engineFile(tmp, '/js/nao-existe.js') === null);
  check('fora de /js/ não é com este plugin', engineFile(tmp, '/segredo.txt') === null && engineFile(tmp, '/js-other/segredo.js') === null);
  check('byte nulo é recusado', engineFile(tmp, '/js/a.js\0.png') === null);
  if (link) check('link simbólico apontando para fora de js/ é recusado', engineFile(tmp, '/js/link.js') === null);
  fs.rmSync(tmp, { recursive: true, force: true });
}

(async () => {
  await wavTests();
  await mp3Tests();
  await pathTests();
  console.log(`\n${C.oks} ok, ${C.fails} falhas`);
  process.exit(C.fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
