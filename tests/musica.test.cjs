/*
 * Testes do motor da seção Música (sem navegador): 'music-processor' e 'music-master'
 * do js/dsp-worklet.js rodando em Node.
 *   node tests/musica.test.cjs
 */
'use strict';
const { checker } = require('./web.cjs');
const { loadProcessors } = require('./harness.cjs');

const C = checker();
const check = C.check;
const SR = 44100;
const B = 128;

function make(name, opts) {
  const { registry, messages } = loadProcessors(SR);
  const proc = new registry[name](opts ? { processorOptions: opts } : undefined);
  return { proc, messages };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function ready(messages) {
  for (let i = 0; i < 100 && !messages.some((m) => m.type === 'ready'); i++) await wait(20);
  return messages.find((m) => m.type === 'ready');
}

/** Roda um processador estéreo inteiro em blocos de 128; cb(i) pode mandar mensagens no meio. */
function runStereo(proc, L, R, cb) {
  const n = Math.floor(L.length / B) * B;
  const oL = new Float32Array(n), oR = new Float32Array(n);
  const a = new Float32Array(B), b = new Float32Array(B);
  for (let i = 0; i < n; i += B) {
    if (cb) cb(i);
    proc.process([[L.subarray(i, i + B), R.subarray(i, i + B)]], [[a, b]]);
    oL.set(a, i); oR.set(b, i);
  }
  return [oL, oR];
}

const sine = (f, amp, sec, ph = 0) => {
  const x = new Float32Array(Math.round(sec * SR));
  for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin(2 * Math.PI * f * i / SR + ph);
  return x;
};
const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
const peak = (x, a = 0, b = x.length) => { let p = 0; for (let i = a; i < b; i++) p = Math.max(p, Math.abs(x[i])); return p; };
const db = (v) => 20 * Math.log10(v);
function zc(x, a, b) { let c = 0; for (let i = a + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) c++; return c / ((b - a) / SR); }

/** Pico real aproximado: interpola 8 pontos entre amostras com seno cardinal longo (64 pontos). */
function truePeak(x) {
  let p = peak(x);
  const H = 32;
  for (let f = 1; f < 8; f++) {
    const fr = f / 8, k = [];
    for (let j = -H + 1; j <= H; j++) {
      const t = j - fr;
      const s = Math.sin(Math.PI * t) / (Math.PI * t), w = 0.5 + 0.5 * Math.cos(Math.PI * t / H);
      k.push(s * w);
    }
    for (let i = H; i < x.length - H; i++) {
      let v = 0;
      for (let j = 0; j < 2 * H; j++) v += k[j] * x[i - H + 1 + j];
      if (Math.abs(v) > p) p = Math.abs(v);
    }
  }
  return p;
}

async function mainTests() {
  console.log('\n== Música: estágio principal (music-processor)');
  const LAT = Math.round(0.12 * SR);
  let { proc, messages } = make('music-processor');
  const rd = await ready(messages);
  check('fica pronto com o Signalsmith e diz o atraso (0,12 s)', rd && rd.ok && rd.latency === LAT, JSON.stringify(rd));

  // neutro = entrada atrasada, sem nenhuma diferença
  const nL = sine(440, 0.5, 1), nR = sine(660, 0.3, 1);
  let [yL, yR] = runStereo(proc, nL, nR);
  let err = 0;
  for (let i = LAT; i < yL.length; i++) err = Math.max(err, Math.abs(yL[i] - nL[i - LAT]), Math.abs(yR[i] - nR[i - LAT]));
  check('sem efeitos: sai o próprio áudio, só atrasado', err === 0, 'erro ' + err);

  // grave na frequência escolhida
  const gainAt = (params, f, sec = 1) => {
    const p = make('music-processor', { params }).proc;
    const x = sine(f, 0.05, sec);
    const [l] = runStereo(p, x, x);
    return db(rms(l, l.length / 2, l.length) / rms(x, x.length / 2, x.length));
  };
  let g = gainAt({ bass: 12, bassFreq: 60 }, 60);
  check('grave +12 dB em 60 Hz: sobe ~12 dB em 60 Hz', Math.abs(g - 12) < 0.3, g.toFixed(2) + ' dB');
  g = gainAt({ bass: 12, bassFreq: 60 }, 2000);
  check('grave +12 dB: 2 kHz quase não muda', Math.abs(g) < 0.3, g.toFixed(2) + ' dB');
  g = gainAt({ bass: 12, bassFreq: 40 }, 40);
  check('frequência do grave em 40 Hz: o reforço vai junto', Math.abs(g - 12) < 0.4, g.toFixed(2) + ' dB');
  g = gainAt({ bass: 12, bassFreq: 60 }, 10, 3);
  check('grave aumentado não reforça o subsônico (10 Hz)', g < 6, g.toFixed(2) + ' dB');
  g = gainAt({ bass: -12, bassFreq: 60 }, 60);
  check('grave −12 dB tira o grave', Math.abs(g + 12) < 0.3, g.toFixed(2) + ' dB');
  g = gainAt({ treble: 6 }, 14000);
  check('agudo +6 dB: 14 kHz sobe ~6 dB', Math.abs(g - 6) < 0.6, g.toFixed(2) + ' dB');
  g = gainAt({ treble: 6 }, 200);
  check('agudo +6 dB: 200 Hz não muda', Math.abs(g) < 0.2, g.toFixed(2) + ' dB');
  g = gainAt({ eq: [0, 0, 6, 0, 0] }, 1000);
  check('equalizador 1 kHz +6 dB', Math.abs(g - 6) < 0.2, g.toFixed(2) + ' dB');
  g = gainAt({ eq: [0, -6, 0, 0, 0] }, 250);
  check('equalizador 250 Hz −6 dB', Math.abs(g + 6) < 0.2, g.toFixed(2) + ' dB');

  // tom
  for (const [semis, want] of [[12, 440], [-12, 110], [7, 220 * Math.pow(2, 7 / 12)]]) {
    ({ proc, messages } = make('music-processor', { params: { semis } }));
    await ready(messages);
    const x = sine(220, 0.3, 2);
    [yL] = runStereo(proc, x, x);
    const f = zc(yL, yL.length - SR, yL.length);
    check(`tom ${semis > 0 ? '+' : ''}${semis}: 220 Hz vira ${want.toFixed(0)} Hz`, Math.abs(f - want) / want < 0.01, f.toFixed(1) + ' Hz');
  }

  // original (comparar): passa o áudio atrasado, mesmo com efeitos ligados
  ({ proc, messages } = make('music-processor', { params: { bass: 12, treble: -6, drive: 60, comp: 50, semis: 5, width: 0 } }));
  await ready(messages);
  proc.port.onmessage({ data: { type: 'bypass', on: true } });
  const bx = sine(100, 0.4, 1.5), by = sine(300, 0.2, 1.5);
  [yL, yR] = runStereo(proc, bx, by);
  err = 0;
  for (let i = LAT + 2000; i < yL.length; i++) err = Math.max(err, Math.abs(yL[i] - bx[i - LAT]), Math.abs(yR[i] - by[i - LAT]));
  check('"Original": sai o áudio sem efeito, com o mesmo atraso', err === 0, 'erro ' + err);
  // volta para os efeitos sem estalo (transição de 20 ms)
  // (continua a mesma onda do trecho anterior, para o único salto possível ser o da troca)
  const x2 = sine(100, 0.4, 1, 2 * Math.PI * 100 * yL.length / SR);
  const y2 = sine(300, 0.2, 1, 2 * Math.PI * 300 * yL.length / SR);
  let jump = 0, prev = null;
  [yL] = runStereo(proc, x2, y2, (i) => { if (i === 128 * 40) proc.port.onmessage({ data: { type: 'bypass', on: false } }); });
  for (let i = 1; i < yL.length; i++) { jump = Math.max(jump, Math.abs(yL[i] - yL[i - 1])); prev = yL[i]; }
  check('trocar original/efeitos não dá estalo', jump < 0.05 && Number.isFinite(prev), 'maior salto ' + jump.toFixed(3));

  // saturação mantém o nível de −12 dBFS
  proc = make('music-processor', { params: { drive: 70 } }).proc;
  let x = sine(200, 0.25, 1);
  [yL] = runStereo(proc, x, x);
  const pkd = peak(yL, SR / 2, yL.length);
  check('saturação: −12 dBFS continua perto de −12 dBFS', Math.abs(db(pkd / 0.25)) < 1, db(pkd).toFixed(2) + ' dBFS');
  x = sine(200, 1, 1);
  [yL] = runStereo(make('music-processor', { params: { drive: 100 } }).proc, x, x);
  check('saturação forte: o pico fica contido', peak(yL) < 0.4, db(peak(yL)).toFixed(2) + ' dBFS');

  // compressor: som alto desce, a diferença entre alto e baixo diminui
  const loudQuiet = (comp) => {
    const p = make('music-processor', { params: { comp } }).proc;
    const z = new Float32Array(3 * SR);
    for (let i = 0; i < z.length; i++) z[i] = (i < 1.5 * SR ? 0.8 : 0.08) * Math.sin(2 * Math.PI * 150 * i / SR);
    const [l] = runStereo(p, z, z);
    return db(rms(l, SR, 1.5 * SR) / rms(l, 2.5 * SR, l.length));
  };
  const d0 = loudQuiet(0), d1 = loudQuiet(80);
  check('compressor: diferença alto/baixo cai bastante', d0 - d1 > 8, `${d0.toFixed(1)} → ${d1.toFixed(1)} dB`);

  // largura 0 = mono
  [yL, yR] = runStereo(make('music-processor', { params: { width: 0 } }).proc, sine(300, 0.3, 0.5), sine(500, 0.3, 0.5));
  err = 0;
  for (let i = 0; i < yL.length; i++) err = Math.max(err, Math.abs(yL[i] - yR[i]));
  check('largura 0%: esquerda = direita (mono)', err < 1e-6);

  // 8D: o som vai de um lado para o outro, conforme a hora da música
  const pan8 = (pos0) => {
    const p = make('music-processor', { params: { eightD: 100, eightRate: 0.5 }, pos: { start: 0, pos0 } }).proc;
    const z = sine(500, 0.3, 4);
    const [l, r] = runStereo(p, z, z);
    const out = [];
    for (let k = 0; k < 16; k++) {
      const a = LAT + Math.round(k * 0.25 * SR), b = a + Math.round(0.05 * SR);
      if (b > l.length) break;
      out.push(db(rms(l, a, b) / rms(r, a, b)));
    }
    return out;
  };
  const p0 = pan8(0), p1 = pan8(1);
  const span = Math.max(...p0) - Math.min(...p0);
  check('8D: o som passa da esquerda para a direita', Math.max(...p0) > 15 && Math.min(...p0) < -15, `de ${Math.min(...p0).toFixed(0)} a ${Math.max(...p0).toFixed(0)} dB`);
  // começando 1 s depois na música, a posição é a mesma de 1 s depois no começo
  let dif = 0;
  for (let k = 0; k + 4 < p0.length && k < p1.length; k++) if (Math.abs(p0[k + 4]) < 20) dif = Math.max(dif, Math.abs(p1[k] - p0[k + 4]));
  check('8D: a posição segue a hora da música (tocar do meio = exportar)', span > 30 && dif < 1, 'diferença ' + dif.toFixed(2) + ' dB');

  // eco: repete depois do tempo pedido, de um lado e depois do outro
  proc = make('music-processor', { params: { echoMix: 100, echoTime: 250, echoFb: 50 } }).proc;
  const imp = new Float32Array(SR);
  imp[0] = 1;
  [yL, yR] = runStereo(proc, imp, imp);
  const at = LAT + Math.round(0.25 * SR), at2 = LAT + Math.round(0.5 * SR);
  check('eco: primeira repetição na esquerda depois de 250 ms', peak(yL, at - 3, at + 3) > 0.5 && peak(yR, at - 3, at + 3) < 0.01,
    `E ${peak(yL, at - 3, at + 3).toFixed(2)} D ${peak(yR, at - 3, at + 3).toFixed(3)}`);
  check('eco: segunda repetição na direita, mais baixa', peak(yR, at2 - 30, at2 + 30) > 0.05 && peak(yR, at2 - 30, at2 + 30) < 0.5,
    peak(yR, at2 - 30, at2 + 30).toFixed(3));

  // entrada mono (1 canal) sai nos dois lados
  proc = make('music-processor').proc;
  const a = new Float32Array(B), b = new Float32Array(B), mono = new Float32Array(B).fill(0.2);
  for (let k = 0; k < 60; k++) proc.process([[mono]], [[a, b]]);
  check('entrada mono sai nos dois lados', Math.abs(a[0] - 0.2) < 1e-7 && Math.abs(b[0] - 0.2) < 1e-7);
  // sem entrada (fonte parada) não quebra
  proc.process([[]], [[a, b]]);
  check('sem entrada: não quebra', Number.isFinite(a[0]));
}

async function masterTests() {
  console.log('\n== Música: volume e teto (music-master)');
  const W = Math.round(0.005 * SR);
  let proc = make('music-master').proc;
  const nL = sine(440, 0.5, 0.5), nR = sine(880, 0.25, 0.5);
  let [yL, yR] = runStereo(proc, nL, nR);
  let err = 0;
  for (let i = W; i < yL.length; i++) err = Math.max(err, Math.abs(yL[i] - nL[i - W + 1]), Math.abs(yR[i] - nR[i - W + 1]));
  check('volume 0 dB sem passar do teto: sai igual (atraso de 5 ms)', err < 1e-7, 'erro ' + err);

  // limitador: +18 dB num som com pico de −9 dBFS (passa do teto)
  const hf = new Float32Array(2 * SR);
  for (let i = 0; i < hf.length; i++) hf[i] = 0.25 * Math.sin(2 * Math.PI * 60 * i / SR) + 0.1 * Math.sin(2 * Math.PI * 11025 * i / SR + 0.785);
  proc = make('music-master', { params: { volume: 18, loud: 'limit' } }).proc;
  [yL] = runStereo(proc, hf, hf);
  const pk = peak(yL), tp = truePeak(yL.subarray(SR / 2));
  check('limitador: nenhuma amostra passa de −1 dBFS', db(pk) <= -0.999, db(pk).toFixed(3) + ' dBFS');
  check('limitador: o pico real (entre amostras) também fica perto de −1', db(tp) < -0.6, db(tp).toFixed(2) + ' dBTP');
  check('limitador: o volume subiu', rms(yL, SR, yL.length) > rms(hf) * 1.3);

  // estourado: corta em 0 dBFS e fica mais alto
  proc = make('music-master', { params: { volume: 18, loud: 'clip' } }).proc;
  const [cL] = runStereo(proc, hf, hf);
  check('estourado: nunca passa de 0 dBFS', peak(cL) <= 1, db(peak(cL)).toFixed(3) + ' dBFS');
  check('estourado fica mais alto que o limitador', rms(cL, SR, cL.length) > rms(yL, SR, yL.length) * 1.1,
    `${db(rms(cL, SR, cL.length)).toFixed(1)} x ${db(rms(yL, SR, yL.length)).toFixed(1)} dB`);

  // original: passa sem volume nem teto
  proc = make('music-master', { params: { volume: 12, loud: 'clip' }, bypass: true }).proc;
  [yL] = runStereo(proc, hf, hf);
  err = 0;
  for (let i = W; i < yL.length; i++) err = Math.max(err, Math.abs(yL[i] - hf[i - W + 1]));
  check('"Original": sem volume nem teto, mesmo atraso', err < 1e-7);

  // troca de modo e volume no meio, sem estalo
  proc = make('music-master', { params: { volume: 0 } }).proc;
  const s = sine(200, 0.5, 1);
  let jump = 0;
  [yL] = runStereo(proc, s, s, (i) => {
    if (i === B * 100) proc.port.onmessage({ data: { type: 'params', volume: 10, loud: 'clip' } });
    if (i === B * 200) proc.port.onmessage({ data: { type: 'params', loud: 'limit' } });
  });
  for (let i = 1; i < yL.length; i++) jump = Math.max(jump, Math.abs(yL[i] - yL[i - 1]));
  check('mudar volume e modo tocando: sem estalo', jump < 0.15, 'maior salto ' + jump.toFixed(3));
}

(async () => {
  await mainTests();
  await masterTests();
  console.log(`\n${C.oks} ok, ${C.fails} falhas`);
  process.exit(C.fails ? 1 : 0);
})();
