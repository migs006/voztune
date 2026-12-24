/*
 * Testes do motor da mesa de DJ (sem navegador): js/dj-worklet.js e a grade de batidas do js/music.js.
 *   node tests/dj.test.cjs
 */
'use strict';
const { checker } = require('./web.cjs');
const { loadProcessors } = require('./harness.cjs');
const { djWorkletSource } = require('../js/dj-worklet.js');
const { detectGrid } = require('../js/music.js');

const C = checker(), check = C.check;
const SR = 44100, B = 128;

function mesa() {
  const { registry, messages } = loadProcessors(SR);
  djWorkletSource();
  const proc = new registry['dj-decks']();
  const send = (d, type, x) => proc.port.onmessage({ data: { d, type, ...x } });
  const run = (sec) => {
    const n = Math.ceil(sec * SR / B) * B, out = [new Float32Array(n), new Float32Array(n)];
    const o = [[new Float32Array(B), new Float32Array(B)], [new Float32Array(B), new Float32Array(B)]];
    for (let i = 0; i < n; i += B) { for (const s of o) for (const c of s) c.fill(0); proc.process([], o); out[0].set(o[0][0], i); out[1].set(o[1][0], i); }
    return out;
  };
  return { proc, send, run, messages, deck: proc.d };
}
const sine = (f, sec, sr = SR, amp = 0.5) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * Math.sin(2 * Math.PI * f * i / sr));
const load = (m, d, x, bpm = 120, off = 0, sr = SR) => m.send(d, 'load', { L: x, R: x, sr, bpm, off });
/** Frequência pelos cruzamentos de zero. */
function freq(x, a = 0, b = x.length) { let n = 0, p0 = -1, p1 = 0; for (let i = a + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) { const t = i - x[i] / (x[i] - x[i - 1]); if (p0 < 0) p0 = t; else n++; p1 = t; } return n * SR / (p1 - p0); }
const peak = (x, a = 0, b = x.length) => { let p = 0; for (let i = a; i < b; i++) p = Math.max(p, Math.abs(x[i])); return p; };
/** Maior salto entre amostras vizinhas (estalo). */
const jumpy = (x) => { let p = 0; for (let i = 1; i < x.length; i++) p = Math.max(p, Math.abs(x[i] - x[i - 1])); return p; };
/** Instantes (s) em que cada pulso começa. */
function hits(x, th = 0.2) { const r = []; let quiet = 1e9; for (let i = 0; i < x.length; i++) { if (Math.abs(x[i]) > th) { if (quiet > 0.1 * SR) r.push(i / SR); quiet = 0; } else quiet++; } return r; }
/** Batida seca: um tique grave a cada batida. */
function clicks(bpm, sec, off = 0, sr = SR) {
  const x = new Float32Array(Math.round(sec * sr));
  for (let t = off; t < sec; t += 60 / bpm) { const s = Math.round(t * sr); for (let i = 0; i < 0.03 * sr && s + i < x.length; i++) x[s + i] = 0.8 * Math.exp(-i / (0.006 * sr)) * Math.cos(2 * Math.PI * 180 * i / sr); }
  return x;
}

console.log('\n== tocar');
{
  const m = mesa(), x = sine(440, 4);
  load(m, 0, x);
  check('deck parado não faz som', peak(m.run(0.1)[0]) === 0);
  m.send(0, 'play');
  const [a, b] = m.run(1);
  let e = 0; for (let i = 400; i < a.length; i++) e = Math.max(e, Math.abs(a[i] - x[i]));
  check('na velocidade normal o som sai idêntico ao arquivo', e === 0, String(e));
  check('o outro deck continua mudo', peak(b) === 0);
  m.send(0, 'pause');
  const s = m.run(0.2)[0];
  check('pausar some em 5 ms, sem estalo', peak(s, 300) === 0 && jumpy(s) < 0.06, jumpy(s).toFixed(3));
  m.send(0, 'jump', { at: 3.9 }); m.send(0, 'play'); m.run(0.3);
  check('no fim da música o deck para', !m.deck[0].playing && m.messages.some((q) => q.type === 'pos' && q.d[0].end));
  const m2 = mesa();
  load(m2, 0, sine(440, 4, 48000), 120, 0, 48000); m2.send(0, 'play');
  const f = freq(m2.run(1)[0], 1000);
  check('arquivo de 48 kHz toca na nota certa', Math.abs(f - 440) < 0.2, f.toFixed(2));
}

console.log('\n== velocidade');
for (const r of [0.84, 0.94, 1.08, 1.16]) {
  const m = mesa();
  load(m, 0, sine(220, 12)); m.send(0, 'rate', { v: r }); m.send(0, 'play');
  const y = m.run(4)[0], f = freq(y, 4410);
  const adv = m.deck[0].pos / SR;
  check(`${r}x com o tom mantido: nota igual e música na velocidade certa`, Math.abs(f - 220) < 1 && Math.abs(adv - m.deck[0].rate * y.length / SR) < 1e-3, `${f.toFixed(1)} Hz`);
  let lo = 9; for (let i = 8820; i + 500 < y.length; i += 500) lo = Math.min(lo, peak(y, i, i + 500));
  check(`${r}x: sem buracos nem estalos no volume`, lo > 0.44 && peak(y) < 0.53 && jumpy(y) < 0.03, `${lo.toFixed(2)}..${peak(y).toFixed(2)}`);
  m.send(0, 'key', { on: false });
  const f2 = freq(m.run(1)[0], 2000);
  check(`${r}x sem manter o tom: a nota acompanha a velocidade (vinil)`, Math.abs(f2 - 220 * r) < 1, f2.toFixed(1));
}
{
  // as batidas saem no tempo certo com o tom mantido
  const m = mesa(); load(m, 0, clicks(120, 20), 120); m.send(0, 'rate', { v: 128 / 120 }); m.send(0, 'play');
  const h = hits(m.run(8)[0]); let e = 0;
  h.forEach((t, i) => { e = Math.max(e, Math.abs(t - i * 60 / 128)); });
  check('batidas a 128 BPM no lugar (até 12 ms)', h.length >= 16 && e < 0.012, `${h.length} batidas, erro ${(e * 1000).toFixed(1)} ms`);
}

console.log('\n== cue, pulos e loop');
{
  const m = mesa(), x = Float32Array.from({ length: 10 * SR }, (_, i) => i / (10 * SR)); // o valor diz a posição
  const where = (y) => y[y.length - 1] * 10;
  load(m, 0, x, 120, 0.1); m.send(0, 'play'); m.run(0.5);
  m.send(0, 'jump', { at: 6.1, q: false }); let t = where(m.run(0.05)[0]);
  check('pulo exato', Math.abs(t - 6.1 - 0.05) < 0.004, t.toFixed(3));
  const ph0 = m.deck[0].phase() % 1; m.send(0, 'jump', { at: 2.1, q: true });
  check('pulo no ritmo mantém o lugar na batida', Math.abs(((m.deck[0].phase() % 1) + 1) % 1 - ph0) < 1e-6 && Math.abs(m.deck[0].pos / SR - 2.1) < 0.26);
  const p0 = m.deck[0].pos; m.send(0, 'skip', { beats: 4 });
  check('pular 4 batidas = 2 s a 120 BPM', Math.abs(m.deck[0].pos - p0 - 2 * SR) < 1);
  m.send(0, 'jump', { at: 3 }); m.send(0, 'loop', { on: true, a: 3, b: 3.5 }); m.run(1.75);
  check('loop de 0,5 s repete no lugar exato', Math.abs(m.deck[0].pos / SR - 3.25) < 0.004, (m.deck[0].pos / SR).toFixed(3));
  m.send(0, 'loop', { on: false }); m.run(1);
  check('sair do loop segue em frente', m.deck[0].pos / SR > 4.2);
  m.send(0, 'loop', { on: true, a: 3, b: 3.5 });
  m.run(0.01);
  check('loop ligado com a música já passada volta para dentro dele', m.deck[0].pos / SR >= 3 && m.deck[0].pos / SR < 3.5);
  const m2 = mesa(); load(m2, 0, sine(110, 8)); m2.send(0, 'play'); m2.send(0, 'loop', { on: true, a: 1, b: 1.2371 }); m2.send(0, 'jump', { at: 1 });
  check('a volta do loop não estala', jumpy(m2.run(2)[0]) < 0.03);
}

console.log('\n== efeitos dos pads');
{
  const m = mesa(); load(m, 0, clicks(120, 20)); m.send(0, 'play'); m.run(2);
  const p0 = m.deck[0].pos;
  m.send(0, 'fx', { on: true, kind: 'roll', beats: 0.5 });
  const h = hits(m.run(1)[0]);
  check('roll de 1/2 repete 2 vezes por batida', h.length >= 4 && h.slice(1).every((t, i) => i === 0 || Math.abs(t - h[i] - 0.25) < 0.003), h.length + ' em 1 s');
  m.send(0, 'fx', { on: false, kind: 'roll' });
  check('ao soltar, a música volta para onde estaria', Math.abs(m.deck[0].pos - p0 - Math.ceil(SR / B) * B) < 2);
  const p1 = m.deck[0].pos; m.send(0, 'fx', { on: true, kind: 'rev' }); m.run(0.5);
  check('ao contrário anda para trás', m.deck[0].pos < p1 - 0.45 * SR);
  m.send(0, 'fx', { on: false, kind: 'rev' });
  m.send(0, 'fx', { on: true, kind: 'brake' }); m.run(1.2); const p2 = m.deck[0].pos; const q = m.run(0.3)[0];
  check('freio para o disco e silencia', Math.abs(m.deck[0].pos - p2) < 1 && peak(q) === 0);
  m.run(2); m.send(0, 'fx', { on: false, kind: 'brake' });
  check('soltar o freio continua de onde parou, sem pulo', Math.abs(m.deck[0].pos - p2) < 1); m.run(0.5);
  check('e já na velocidade normal', Math.abs(m.deck[0].pos - p2 - 0.5 * SR) < 130); check('e tocando', hits(m.run(1)[0]).length >= 1);

  const s = mesa(); load(s, 0, sine(300, 20)); s.send(0, 'play'); s.run(1); s.send(0, 'fx', { on: true, kind: 'brake' }); s.run(3);
  s.send(0, 'fx', { on: false, kind: 'brake' }); check('o som volta inteiro em até 10 ms', peak(s.run(0.02)[0].slice(Math.round(0.01 * SR))) > 0.9 * peak(s.run(0.2)[0]));

  const lp = mesa(); load(lp, 0, clicks(120, 20)); lp.send(0, 'loop', { on: true, a: 1, b: 1.5 }); lp.send(0, 'jump', { at: 1.4 }); lp.send(0, 'play');
  lp.send(0, 'fx', { on: true, kind: 'brake' }); lp.run(2);
  check('frear dentro do loop não sai dele', lp.deck[0].pos >= SR && lp.deck[0].pos < 1.5 * SR);

  const y = mesa(); load(y, 0, clicks(120, 20)); load(y, 1, clicks(120, 20)); y.send(0, 'play'); y.send(1, 'play'); y.run(1);
  y.send(0, 'fx', { on: true, kind: 'brake' }); y.run(1.83); y.send(0, 'fx', { on: false, kind: 'brake', sync: true, mult: 1 });
  const df = (y.deck[0].pos - y.deck[1].pos) / (SR / 2); check('com Sync, volta na batida do outro deck', Math.abs(df - Math.round(df)) < 0.001, df.toFixed(3));
}

console.log('\n== disco (scratch)');
{
  const m = mesa(); load(m, 0, sine(300, 10)); m.send(0, 'jump', { at: 5 });
  m.send(0, 'scratch', { on: true });
  check('mão parada no disco: silêncio', peak(m.run(0.2)[0], 400) < 1e-3);
  m.send(0, 'hand', { by: 0.3 }); const y = m.run(0.3)[0];
  check('mexer no disco parado faz som e anda junto', peak(y) > 0.3 && Math.abs(m.deck[0].pos / SR - 5.3) < 0.001);
  m.send(0, 'hand', { by: -0.6 }); m.run(0.4);
  check('para trás também', Math.abs(m.deck[0].pos / SR - 4.7) < 0.001);
  m.send(0, 'scratch', { on: false }); check('soltar com o deck parado: fica parado', peak(m.run(0.2)[0], 400) === 0);

  // embalo: solto no meio do giro, o disco continua e vai perdendo força
  const spin = (v, playing, x = {}) => {
    const q = mesa(); load(q, 0, sine(300, 30)); q.send(0, 'jump', { at: 12 });
    if (playing) q.send(0, 'play'); q.run(0.1);
    q.send(0, 'scratch', { on: true }); q.run(0.05); q.send(0, 'scratch', { on: false, v, ...x });
    return q;
  };
  const steps = (q, n, dt) => Array.from({ length: n }, () => { const a = q.deck[0].pos; q.run(dt); return (q.deck[0].pos - a) / SR / dt; });
  let q = spin(4, false), s = steps(q, 8, 0.25);
  check('parado: gira no embalo, sempre mais devagar', s[0] > 3 && s.every((v, i) => !i || v < s[i - 1]) && s[7] > 0.3, s.map((v) => v.toFixed(2)).join(' '));
  q.run(5); check('e para sozinho, em silêncio', !q.deck[0].coast && !q.deck[0].playing && peak(q.run(0.2)[0], 400) === 0);
  q = spin(-4, false); s = steps(q, 4, 0.25); check('para trás também gira no embalo', s[0] < -3 && s[3] > s[0] && s[3] < 0);
  q = spin(4, true); s = steps(q, 18, 0.25); check('tocando: volta à velocidade normal', s[0] > 2.5 && s.slice(8).every((v) => Math.abs(v - 1) < 0.02) && !q.deck[0].coast && q.deck[0].playing, s.map((v) => v.toFixed(2)).join(' '));
  q = spin(-3, true); const back = q.run(5)[0]; check('jogado para trás tocando: vai, volta e segue, sem estalo', q.deck[0].playing && !q.deck[0].coast && jumpy(back) < 0.09, jumpy(back).toFixed(3));
  const fine = (q, sec) => { const r = []; for (let t = 0; t < sec; t += B / SR) { const a = q.deck[0].pos; q.run(B / SR); r.push((q.deck[0].pos - a) / B); } return r; };
  q = spin(-3, true); const f = fine(q, 2.5), turn = f.findIndex((v) => v > 0.05);
  check('jogado para trás: toca ao contrário, perdendo força', turn > 100 && f[0] < -2.5 && f.slice(1, turn - 1).every((v, i) => v > f[i] && v < 0), String(turn));
  check('e volta de uma vez na velocidade normal, sem acelerar aos poucos', f.slice(turn + 1).every((v) => Math.abs(v - 1) < 0.001), f.slice(turn - 1, turn + 3).map((v) => v.toFixed(2)).join(' '));
  q = spin(0.7, true); check('solto para a frente mais devagar que a música: normal na hora', fine(q, 0.3).slice(1).every((v) => Math.abs(v - 1) < 0.001));
  q = spin(0, true); q.send(0, 'scratch', { on: true }); q.run(0.5); q.send(0, 'scratch', { on: false, v: 0 }); const back1 = q.run(0.3)[0];
  check('segurar e soltar: som inteiro em até 10 ms', peak(back1, 0.01 * SR, 0.02 * SR) > 0.95 * peak(back1));
  q = spin(0, true); q.send(0, 'scratch', { on: true }); const hv = [];
  for (let i = 0; i < 60; i++) { q.send(0, 'hand', { by: -0.0174 }); for (let j = 0; j < 6; j++) { const a = q.deck[0].pos; q.run(B / SR); if (i > 10) hv.push((q.deck[0].pos - a) / B); } }
  check('puxar com a mão toca ao contrário, liso', Math.max(...hv) < -0.8 && Math.min(...hv) > -1.2, Math.min(...hv).toFixed(2) + ' a ' + Math.max(...hv).toFixed(2));
  q = spin(0.3, false); const p0 = q.deck[0].pos; q.run(0.3); check('soltar devagar não embala', q.deck[0].pos === p0);
  q = spin(4, false); q.run(0.2); q.send(0, 'scratch', { on: true }); q.run(0.1); const p1 = q.deck[0].pos; q.run(0.3); check('encostar no disco segura na hora', Math.abs(q.deck[0].pos - p1) < 2);
  q = spin(4, false); q.run(0.2); q.send(0, 'play'); q.run(0.05); check('Tocar no meio do embalo toca normal', !q.deck[0].coast && Math.abs(steps(q, 1, 0.2)[0] - 1) < 0.01);
  q = spin(4, false); q.run(0.2); q.send(0, 'jump', { at: 3 }); q.run(0.2); check('pular no meio do embalo para no lugar certo', Math.abs(q.deck[0].pos / SR - 3) < 1e-6);
  q = spin(6, true); q.send(0, 'jump', { at: 29 }); q.send(0, 'scratch', { on: true }); q.send(0, 'scratch', { on: false, v: 6 }); q.run(1); check('embalo até o fim da música: termina', !q.deck[0].playing && !q.deck[0].coast);
  q = spin(-6, false); q.send(0, 'jump', { at: 0.5 }); q.send(0, 'scratch', { on: true }); q.send(0, 'scratch', { on: false, v: -6 }); q.run(1); check('embalo até o começo: para no zero', q.deck[0].pos === 0 && !q.deck[0].coast);
  q = spin(1, true); q.send(0, 'loop', { on: true, a: 12, b: 13 }); q.send(0, 'scratch', { on: true }); q.send(0, 'scratch', { on: false, v: 5 }); q.run(4); check('embalo dentro do loop não escapa dele', q.deck[0].pos >= 12 * SR && q.deck[0].pos <= 13 * SR);
  q = mesa(); for (const d of [0, 1]) { load(q, d, clicks(120, 30)); q.send(d, 'play'); } q.run(1);
  q.send(0, 'scratch', { on: true }); q.run(0.1); q.send(0, 'scratch', { on: false, v: 3.3, sync: true, mult: 1 }); q.run(5);
  const ph = q.deck.map((d) => d.phase()), dp = ph[0] - ph[1]; check('com Sync, acaba o embalo já na batida do outro', !q.deck[0].coast && Math.abs(dp - Math.round(dp)) < 1e-3, String(dp));
}

console.log('\n== sincronia');
for (const [b0, b1, mult, nome] of [[123, 128, 1, '123 com 128'], [140, 70, 0.5, '140 com 70'], [87, 174, 2, '87 com 174']]) {
  const m = mesa();
  load(m, 0, clicks(b0, 40, 0.21), b0, 0.21); load(m, 1, clicks(b1, 40, 0.37), b1, 0.37);
  m.send(0, 'play'); m.run(1.3);
  m.send(1, 'rate', { v: b0 * mult / b1 }); m.send(1, 'play', { sync: true, mult });
  m.run(1);
  const [a, b] = m.run(20), ha = hits(a), hb = hits(b);
  const slow = ha.length < hb.length ? ha : hb, fast = slow === ha ? hb : ha;
  let e = 0; for (const t of slow) if (t > 0.1 && t < 19.8) e = Math.max(e, Math.min(...fast.map((u) => Math.abs(u - t))));
  const ph = m.deck[0].phase() * mult - m.deck[1].phase(), q = mult < 1 ? mult : 1, d = Math.abs(ph / q - Math.round(ph / q));
  check(`${nome}: batidas juntas por 20 s`, e < 0.012 && d < 1e-3 && slow.length > 10, `erro ${(e * 1000).toFixed(1)} ms`);
}

console.log('\n== grade de batidas');
{
  let seed = 3; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
  for (const [bpm, off] of [[128, 0.31], [123, 1.02], [98.5, 0.2], [174, 0.12], [140, 0.77]]) {
    const sec = 90, x = new Float32Array(sec * SR), beat = 60 / bpm;
    for (let b = 0, t = off; t < sec - 0.5; b++, t += beat) {
      const s = Math.round(t * SR), g = b % 4 === 0 ? 0.8 : 0.5;
      if (b % 4 === 0 || b % 4 === 2) for (let i = 0; i < 0.2 * SR; i++) x[s + i] += g * Math.exp(-i / (0.06 * SR)) * Math.sin(2 * Math.PI * 55 * i / SR);
      else for (let i = 0; i < 0.12 * SR; i++) x[s + i] += 0.3 * Math.exp(-i / (0.03 * SR)) * rnd();
      const h = Math.round((t + beat / 2) * SR); for (let i = 0; i < 0.04 * SR; i++) x[h + i] += 0.12 * Math.exp(-i / (0.01 * SR)) * rnd();
    }
    const t0 = Date.now(), g = detectGrid(x, SR), ms = Date.now() - t0;
    const r = g ? g.bpm / bpm : 0, k = [0.5, 1, 2].find((q) => Math.abs(r - q) < 5e-4);
    const d = g ? (g.offset - off) / beat : 9, e = (d - Math.round(d)) * beat;
    check(`${bpm} BPM: andamento e batida no lugar`, !!k && Math.abs(e) < 0.012, g ? `${g.bpm}, erro ${(e * 1000).toFixed(1)} ms, compasso ${((Math.round(d) % 4) + 4) % 4}, ${ms} ms` : 'nada');
  }
  check('sem ritmo: não inventa grade', detectGrid(new Float32Array(20 * SR), SR) === null);
}

console.log('\n== acapella e instrumental');
{
  const m = mesa(), v = sine(300, 6, SR, 0.3), beat = sine(1000, 6, SR, 0.3), x = v.map((a, i) => a + beat[i]);
  load(m, 0, x);
  m.send(0, 'part', { part: 'voice' }); m.send(0, 'play');
  check('sem a voz separada, o botão não muda nada', m.run(0.2)[0].slice(400).every((a, i) => a === x[i + 400]));
  m.send(0, 'stems', { L: v.slice(0, 1000), R: v.slice(0, 1000) });
  check('voz de tamanho errado é recusada', m.deck[0].VL === null);
  m.send(0, 'stems', { L: v, R: v });
  const at = () => Math.round(m.deck[0].pos), off = (o, y, p) => { let e = 0; for (let i = 800; i < o.length; i++) e = Math.max(e, Math.abs(o[i] - y[p + i])); return e; };
  let p = at(); check('a música inteira segue idêntica', off(m.run(0.3)[0], x, p) === 0);
  p = at(); m.send(0, 'part', { part: 'voice' }); let o = m.run(0.5)[0];
  check('acapella: só a voz, no mesmo ponto', off(o, v, p) < 1e-6);
  check('trocar não estala', jumpy(o) < jumpy(x) * 1.05, jumpy(o).toFixed(3));
  p = at(); m.send(0, 'part', { part: 'inst' }); o = m.run(0.5)[0];
  check('instrumental: a música sem a voz', off(o, beat, p) < 1e-6);
  p = at(); m.send(0, 'part', { part: 'full' }); check('volta para a música inteira', off(m.run(0.3)[0], x, p) === 0);
  m.send(0, 'part', { part: 'voice' }); m.send(0, 'rate', { v: 1.1 }); m.run(0.2); o = m.run(1)[0];
  check('acapella acelerada mantém o tom', Math.abs(freq(o, 0) - 300) < 2, freq(o, 0).toFixed(1));
  m.send(0, 'rate', { v: 1 }); m.send(0, 'pause'); m.run(0.1); load(m, 0, x); m.send(0, 'play'); m.run(0.05); p = at();
  check('música nova no deck começa inteira', off(m.run(0.3)[0], x, p) === 0);
}

console.log(`\n${C.oks} ok, ${C.fails} falhas`);
process.exit(C.fails ? 1 : 0);
