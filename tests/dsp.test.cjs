// Testes do DSP do autotune: node tests/dsp.test.js
'use strict';
const { createAutotune, run, synthVoice, measurePitch, rms, cents, midiToHz } = require('./harness.cjs');

let failures = 0, passes = 0;
function check(name, cond, detail) {
  if (cond) { passes++; console.log(`  ok   ${name}${detail ? '  (' + detail + ')' : ''}`); }
  else { failures++; console.log(`  FAIL ${name}${detail ? '  (' + detail + ')' : ''}`); }
}

const ALL = new Array(12).fill(true);
const C_MAJOR = [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1].map(Boolean);

// Mede o pitch em várias janelas e devolve [min, max] em cents relativo a ref
function pitchSpread(y, sr, ref, t0, t1) {
  const len = Math.round(sr * 0.04);
  let lo = Infinity, hi = -Infinity, minClar = 1;
  for (let t = t0; t < t1; t += 0.05) {
    const s = Math.round(t * sr);
    const { f, clarity } = measurePitch(y, sr, s, len, ref);
    const c = cents(f, ref);
    lo = Math.min(lo, c); hi = Math.max(hi, c);
    minClar = Math.min(minClar, clarity);
  }
  return { lo, hi, minClar };
}

for (const sr of [44100, 48000]) {
  console.log(`\n=== sampleRate ${sr} ===`);

  // 1) Correção de nota desafinada (cromática, retune 0) em várias alturas
  for (const midi of [43, 50, 57, 64, 69, 74]) { // G2 (98 Hz) .. D5 (587 Hz)
    for (const det of [+38, -42]) {
      const { proc } = createAutotune(sr, { retune: 0, humanize: 0, mix: 100, allowed: ALL });
      const fin = midiToHz(midi) * Math.pow(2, det / 1200);
      const x = synthVoice(sr, 1.5, () => fin, { noise: 0.002 });
      const y = run(proc, x);
      const r = pitchSpread(y, sr, midiToHz(midi), 0.4, 1.4);
      check(`corrige ${fin.toFixed(1)} Hz (${det > 0 ? '+' : ''}${det}c) -> ${midiToHz(midi).toFixed(1)} Hz`,
        Math.abs(r.lo) < 6 && Math.abs(r.hi) < 6 && r.minClar > 0.9,
        `erro ${r.lo.toFixed(1)}..${r.hi.toFixed(1)} cents, clareza ${r.minClar.toFixed(3)}`);
    }
  }

  // 2) Escala: C maior, entrada em C#4 +10c => alvo mais próximo permitido é D4
  {
    const { proc } = createAutotune(sr, { retune: 0, mix: 100, allowed: C_MAJOR });
    const fin = midiToHz(61.1);
    const y = run(proc, synthVoice(sr, 1.2, () => fin));
    const r = pitchSpread(y, sr, midiToHz(62), 0.4, 1.1);
    check('escala Dó maior: C#4+10c -> D4', Math.abs(r.lo) < 6 && Math.abs(r.hi) < 6, `${r.lo.toFixed(1)}..${r.hi.toFixed(1)} c`);
  }
  {
    const { proc } = createAutotune(sr, { retune: 0, mix: 100, allowed: C_MAJOR });
    const fin = midiToHz(60.9); // C4 + 90c (abaixo do meio entre C e D)
    const y = run(proc, synthVoice(sr, 1.2, () => fin));
    const r = pitchSpread(y, sr, midiToHz(60), 0.4, 1.1);
    check('escala Dó maior: C4+90c -> C4', Math.abs(r.lo) < 6 && Math.abs(r.hi) < 6, `${r.lo.toFixed(1)}..${r.hi.toFixed(1)} c`);
  }

  // 3) Transposição de ±12 semitons e formant sem mudar pitch
  for (const [tr, fm] of [[12, 0], [-12, 0], [5, 0], [0, 3], [0, -3], [-12, 3]]) {
    const { proc } = createAutotune(sr, { retune: 0, mix: 100, transpose: tr, formant: fm, allowed: ALL });
    const fin = midiToHz(57);
    const y = run(proc, synthVoice(sr, 1.2, () => fin));
    const ref = midiToHz(57 + tr);
    const r = pitchSpread(y, sr, ref, 0.4, 1.1);
    const lvl = 20 * Math.log10(rms(y, sr * 0.4, sr * 0.7) / rms(synthVoice(sr, 1.2, () => fin), sr * 0.4, sr * 0.7));
    check(`transpose ${tr} st, formant ${fm} st -> ${ref.toFixed(1)} Hz`,
      Math.abs(r.lo) < 8 && Math.abs(r.hi) < 8 && Math.abs(lvl) < 1.5,
      `${r.lo.toFixed(1)}..${r.hi.toFixed(1)} c, clareza ${r.minClar.toFixed(3)}, nível ${lvl.toFixed(1)} dB`);
  }

  // 4) Retune speed: com 0 ms achata o vibrato; com 400 ms + humanize deixa passar
  {
    const vib = (t) => midiToHz(57) * Math.pow(2, (40 / 1200) * Math.sin(2 * Math.PI * 5.5 * t));
    const x = synthVoice(sr, 2.0, vib);
    const ref = midiToHz(57);
    const hard = pitchSpread(run(createAutotune(sr, { retune: 0, allowed: ALL }).proc, x), sr, ref, 0.5, 1.9);
    const soft = pitchSpread(run(createAutotune(sr, { retune: 400, humanize: 100, allowed: ALL }).proc, x), sr, ref, 0.5, 1.9);
    const dry = pitchSpread(x, sr, ref, 0.5, 1.9);
    check('retune 0 ms achata vibrato de ±40c', hard.hi - hard.lo < 10, `faixa ${(hard.hi - hard.lo).toFixed(1)} c (seco ${(dry.hi - dry.lo).toFixed(1)} c)`);
    check('retune 400 ms + humanize preserva vibrato', soft.hi - soft.lo > 50, `faixa ${(soft.hi - soft.lo).toFixed(1)} c`);
  }

  // 5) Retune speed controla o tempo de chegada ao alvo
  {
    const fin = midiToHz(57.4); // 40 cents acima de A3
    const x = synthVoice(sr, 1.5, () => fin);
    const len = Math.round(sr * 0.03);
    const at = (y, t) => cents(measurePitch(y, sr, Math.round(t * sr), len, fin).f, midiToHz(57));
    const yFast = run(createAutotune(sr, { retune: 0, allowed: ALL }).proc, x);
    const ySlow = run(createAutotune(sr, { retune: 300, allowed: ALL }).proc, x);
    const lat = 0.045;
    const s1 = at(ySlow, 0.1 + lat), s2 = at(ySlow, 0.6 + lat), f1 = at(yFast, 0.12 + lat);
    check('retune 300 ms: no início ainda está desafinado, depois chega', s1 > 10 && Math.abs(s2) < 6, `início ${s1.toFixed(1)} c, após 0,6 s ${s2.toFixed(1)} c`);
    check('retune 0 ms: correção imediata', Math.abs(f1) < 6, `${f1.toFixed(1)} c`);
  }

  // 6) Glissando com retune 0 vira "escadinha" de semitons
  {
    const x = synthVoice(sr, 3.0, (t) => 196 * Math.pow(2, (t / 3.0) * (7 / 12)));
    const y = run(createAutotune(sr, { retune: 0, allowed: ALL }).proc, x);
    const len = Math.round(sr * 0.03);
    let good = 0, n = 0;
    for (let t = 0.3; t < 2.85; t += 0.02) {
      const fin = 196 * Math.pow(2, (t / 3.0) * (7 / 12));
      const fo = measurePitch(y, sr, Math.round((t + 0.06) * sr), len, fin).f;
      const m = 69 + 12 * Math.log2(fo / 440);
      n++;
      if (Math.abs(m - Math.round(m)) * 100 < 3) good++;
    }
    // só as janelas que caem bem na troca de nota podem ficar fora do semitom
    check('glissando G3->D4 fica em degraus de semitom', good / n > 0.88, `${good}/${n} janelas a menos de 3 cents de um semitom`);
  }

  // 7) Mix 0 = sinal seco atrasado exatamente `latency` amostras
  {
    const { proc, messages } = createAutotune(sr, { mix: 0, allowed: ALL });
    const lat = messages.find((m) => m.type === 'ready').latency;
    const x = synthVoice(sr, 0.5, () => 200, { noise: 0.01 });
    const y = run(proc, x);
    let maxErr = 0;
    for (let i = lat; i < x.length - 128; i++) maxErr = Math.max(maxErr, Math.abs(y[i] - x[i - lat]));
    check('mix 0% = entrada atrasada', maxErr < 1e-6, `latência ${lat} amostras = ${(1000 * lat / sr).toFixed(1)} ms, erro ${maxErr.toExponential(1)}`);
  }

  // 8) Silêncio e ruído (consoantes) passam sem ganho estranho
  {
    const z = run(createAutotune(sr, { allowed: ALL }).proc, new Float32Array(sr));
    let pk = 0; for (const v of z) pk = Math.max(pk, Math.abs(v));
    check('silêncio -> silêncio', pk < 1e-9, `pico ${pk}`);
    let seed = 7; const nz = new Float32Array(sr * 2);
    for (let i = 0; i < nz.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; nz[i] = 0.1 * (seed / 0x7fffffff * 2 - 1); }
    for (const fm of [0, 4, -4]) {
      const y = run(createAutotune(sr, { allowed: ALL, formant: fm }).proc, nz);
      const g = 20 * Math.log10(rms(y, sr * 0.5, sr) / rms(nz, sr * 0.5, sr));
      let bad = false; for (const v of y) if (!isFinite(v)) bad = true;
      check(`ruído (formant ${fm}) mantém nível`, Math.abs(g) < 1 && !bad, `${g.toFixed(2)} dB`);
    }
  }

  // 9) Nível da voz corrigida ~ igual ao original
  {
    const x = synthVoice(sr, 1.5, () => midiToHz(60.3));
    const y = run(createAutotune(sr, { retune: 0, allowed: ALL }).proc, x);
    const g = 20 * Math.log10(rms(y, sr * 0.5, sr * 0.8) / rms(x, sr * 0.5, sr * 0.8));
    check('nível preservado na correção', Math.abs(g) < 1.5, `${g.toFixed(2)} dB`);
  }


  // 11) Voz que muda de altura rápido como fala/rap (até ~48 semitons/s).
  // Compara com uma voz "idealmente robótica" (mesmo contorno arredondado
  // para semitons), medida do mesmo jeito: janelas que caem na troca de nota
  // nunca medem "na nota", então o teto não é 100%.
  {
    const contour = (t) => 57 + 2.5 * Math.sin(2 * Math.PI * 1.3 * t) + 1.5 * Math.sin(2 * Math.PI * 2.9 * t + 1);
    const dur = 4;
    const x = synthVoice(sr, dur, (t) => midiToHz(contour(t)), { noise: 0.003 });
    const { proc, messages } = createAutotune(sr, { retune: 0, humanize: 0, allowed: ALL });
    const lat = messages.find((m) => m.type === 'ready').latency;
    const y = run(proc, x);
    const ideal = synthVoice(sr, dur, (t) => midiToHz(Math.round(contour(t))));
    const len = Math.round(sr * 0.02);
    const onGrid = (sig, offset) => {
      let good = 0, n = 0;
      for (let t = 0.4; t < dur - 0.2; t += 0.005) {
        const m0 = contour(t);
        const r = measurePitch(sig, sr, Math.round(t * sr) + offset, len, midiToHz(m0));
        const m = 69 + 12 * Math.log2(r.f / 440);
        n++;
        if (Math.abs(m - Math.round(m)) < 0.1) good++;
      }
      return good / n;
    };
    const got = onGrid(y, lat), best = onGrid(ideal, 0);
    check('voz rápida (estilo rap) fica travada nas notas', got >= 0.9 * best,
      `${(100 * got).toFixed(0)}% das janelas na nota; voz robótica ideal: ${(100 * best).toFixed(0)}%`);
  }


  // 12) Camada de oitava (efeito "heartbreak" do 808s): soma a voz uma oitava abaixo
  {
    const fin = midiToHz(57.3); // A3 desafinado
    const x = synthVoice(sr, 1.5, () => fin);
    const y0 = run(createAutotune(sr, { retune: 0, allowed: ALL, octave: 0 }).proc, x);
    const y1 = run(createAutotune(sr, { retune: 0, allowed: ALL, octave: 100 }).proc, x);
    // energia em 110 Hz (oitava abaixo de A3=220) medida por correlação com senoide
    const tone = (y, f) => {
      let c = 0, q = 0; const s0 = Math.round(0.5 * sr), n = Math.round(0.8 * sr);
      for (let i = s0; i < s0 + n; i++) { c += y[i] * Math.cos(2 * Math.PI * f * i / sr); q += y[i] * Math.sin(2 * Math.PI * f * i / sr); }
      return Math.sqrt(c * c + q * q) / n;
    };
    const ratio0 = tone(y0, 110) / tone(y0, 220), ratio1 = tone(y1, 110) / tone(y1, 220);
    const main = pitchSpread(y1, sr, midiToHz(57), 0.4, 1.1);
    check('camada de oitava: adiciona 110 Hz a uma voz em 220 Hz', ratio0 < 0.01 && ratio1 > 0.1,
      `110/220 Hz: desligada ${ratio0.toFixed(3)}, ligada ${ratio1.toFixed(3)}`);
    // a 100% a camada tem o mesmo volume da voz principal
    const layer = y1.map((v, i) => v - y0[i]);
    const lv = 20 * Math.log10(rms(layer, sr * 0.5, sr * 0.8) / rms(y0, sr * 0.5, sr * 0.8));
    check('camada de oitava a 100% tem o volume da voz principal', Math.abs(lv) < 2, `${lv.toFixed(1)} dB`);
    const per110 = measurePitch(y1, sr, Math.round(0.6 * sr), Math.round(0.04 * sr), 110);
    check('camada de oitava: afinada exatamente em A2', Math.abs(cents(per110.f, 110)) < 6 && per110.clarity > 0.9,
      `${cents(per110.f, 110).toFixed(1)} cents, clareza ${per110.clarity.toFixed(3)}`);
  }

  // 12b) A camada de oitava sozinha tem que soar como uma voz mais grave, e não como a voz
  // original com o volume pulsando (isso soa como um filtro metálico): a correlação no
  // período original fica baixa e os harmônicos novos (ímpares de f/2) não ficam fracos.
  for (const f of [110, 147, 196, 262]) {
    const T0 = Math.round(sr / f);
    const x = synthVoice(sr, 1.5, () => f, { noise: 0.002 });
    const base = { retune: 0, humanize: 0, mix: 100, allowed: ALL };
    const a0 = run(createAutotune(sr, { ...base, octave: 0 }).proc, x);
    const a1 = run(createAutotune(sr, { ...base, octave: 100 }).proc, x);
    const L = a1.map((v, i) => v - a0[i]);
    const s0 = Math.round(0.5 * sr), n = Math.round(0.6 * sr);
    let num = 0, d1 = 0, d2 = 0;
    for (let i = s0; i < s0 + n; i++) { num += L[i] * L[i + T0]; d1 += L[i] * L[i]; d2 += L[i + T0] * L[i + T0]; }
    const r = num / Math.sqrt(d1 * d2);
    const amp = (fr) => {
      let c = 0, q = 0;
      for (let i = s0; i < s0 + n; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i - s0) / n); c += w * L[i] * Math.cos(2 * Math.PI * fr * i / sr); q += w * L[i] * Math.sin(2 * Math.PI * fr * i / sr); }
      return 20 * Math.log10(Math.hypot(c, q) + 1e-12);
    };
    let odd = 0, even = 0;
    for (let k = 1; k <= 12; k++) { if (k % 2) odd += amp(k * f / 2); else even += amp(k * f / 2); }
    const bal = (odd - even) / 6;
    check(`camada de oitava em ${f} Hz soa uma oitava abaixo (sem "filtro")`, r < 0.2 && bal > -1,
      `correlação no período original ${r.toFixed(2)}, harmônicos novos ${bal >= 0 ? '+' : ''}${bal.toFixed(1)} dB`);
  }

  // 13) Flex-Tune: com flex alto, nota longe do alvo passa; perto do alvo é corrigida
  {
    const run1 = (flex, det) => {
      const { proc } = createAutotune(sr, { retune: 0, humanize: 0, mix: 100, flex, allowed: ALL });
      const y = run(proc, synthVoice(sr, 1.2, () => midiToHz(57 + det / 100)));
      return pitchSpread(y, sr, midiToHz(57), 0.4, 1.1);
    };
    const a = run1(0, 40), b = run1(100, 40), c = run1(100, 3), d = run1(50, 12);
    check('flex-tune 0: +40c é corrigido', Math.abs(a.lo) < 6 && Math.abs(a.hi) < 6, `${a.lo.toFixed(1)}..${a.hi.toFixed(1)} c`);
    check('flex-tune 100: +40c passa como foi cantado', a.hi < 6 && b.lo > 34 && b.hi < 46, `${b.lo.toFixed(1)}..${b.hi.toFixed(1)} c`);
    check('flex-tune 100: +3c (já perto) é corrigido', Math.abs(c.lo) < 3 && Math.abs(c.hi) < 3, `${c.lo.toFixed(1)}..${c.hi.toFixed(1)} c`);
    check('flex-tune 50: +12c ainda é corrigido', Math.abs(d.lo) < 6 && Math.abs(d.hi) < 6, `${d.lo.toFixed(1)}..${d.hi.toFixed(1)} c`);
  }

  // 14) Faixa da voz: nota mais grave menor = menos atraso, mesma precisão dentro da faixa
  {
    const lat = (fmin) => createAutotune(sr, { allowed: ALL }, fmin).messages.find((m) => m.type === 'ready').latency;
    const l70 = lat(70), l100 = lat(100), l150 = lat(150);
    const ms = (v) => (1000 * v / sr).toFixed(1) + ' ms';
    check('faixa grave/média/aguda: atraso diminui', l70 > l100 && l100 > l150 && 1000 * l150 / sr < 20,
      `grave ${ms(l70)}, média ${ms(l100)}, aguda ${ms(l150)}`);
    for (const [fmin, midis] of [[100, [45, 57, 69]], [150, [52, 62, 74]]]) {
      for (const midi of midis) {
        const { proc } = createAutotune(sr, { retune: 0, humanize: 0, mix: 100, allowed: ALL }, fmin);
        const y = run(proc, synthVoice(sr, 1.5, () => midiToHz(midi) * Math.pow(2, 38 / 1200), { noise: 0.002 }));
        const r = pitchSpread(y, sr, midiToHz(midi), 0.4, 1.4);
        check(`faixa ${fmin} Hz corrige ${midiToHz(midi).toFixed(0)} Hz`, Math.abs(r.lo) < 6 && Math.abs(r.hi) < 6 && r.minClar > 0.9,
          `erro ${r.lo.toFixed(1)}..${r.hi.toFixed(1)} cents`);
      }
    }
    // nota abaixo da faixa: passa sem correção e sem ruído estranho
    {
      const { proc } = createAutotune(sr, { retune: 0, humanize: 0, mix: 100, allowed: ALL }, 150);
      const f = 110 * Math.pow(2, 38 / 1200);
      const x = synthVoice(sr, 1.5, () => f, { noise: 0.002 });
      const y = run(proc, x);
      const r = pitchSpread(y, sr, f, 0.4, 1.4);
      const st = Math.floor(0.4 * sr), len = Math.floor(sr);
      const g = 20 * Math.log10(rms(y, st, len) / rms(x, st, len));
      check('faixa aguda: nota grave demais passa sem correção', Math.abs(r.lo) < 6 && Math.abs(r.hi) < 6 && Math.abs(g) < 3,
        `pitch ${r.lo.toFixed(1)}..${r.hi.toFixed(1)} c do original, nível ${g.toFixed(1)} dB`);
    }
    // grão limitado: nota no limite grave com formant -5 mantém a afinação
    {
      const { proc } = createAutotune(sr, { retune: 0, humanize: 0, mix: 100, formant: -5, allowed: ALL });
      const y = run(proc, synthVoice(sr, 1.5, () => midiToHz(39) * Math.pow(2, 30 / 1200), { noise: 0.002 }));
      const r = pitchSpread(y, sr, midiToHz(39), 0.4, 1.4);
      check('nota grave (78 Hz) com formant -5 continua afinada', Math.abs(r.lo) < 8 && Math.abs(r.hi) < 8,
        `erro ${r.lo.toFixed(1)}..${r.hi.toFixed(1)} cents`);
    }
  }

  // 15) Talkbox: sintetizador na nota afinada, com o formato da boca da voz
  {
    const dft = (y, st, len, f) => {
      let re = 0, im = 0;
      for (let j = 0; j < len; j++) {
        const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / len), a = 2 * Math.PI * f * j / sr;
        re += y[st + j] * w * Math.cos(a); im -= y[st + j] * w * Math.sin(a);
      }
      return 20 * Math.log10(Math.hypot(re, im) + 1e-12);
    };
    const fin = 220 * Math.pow(2, 25 / 1200);
    const x = synthVoice(sr, 1.6, () => fin, { noise: 0.001 });
    const st = Math.round(0.5 * sr), len = Math.round(0.8 * sr);
    const y0 = run(createAutotune(sr, { retune: 0, humanize: 0, allowed: C_MAJOR }).proc, x);
    const y1 = run(createAutotune(sr, { retune: 0, humanize: 0, allowed: C_MAJOR, talk: 100 }).proc, x);
    const r = pitchSpread(y1, sr, 220, 0.4, 1.4);
    check('talkbox toca a nota afinada', Math.abs(r.lo) < 6 && Math.abs(r.hi) < 6, `${r.lo.toFixed(1)}..${r.hi.toFixed(1)} cents de A3`);
    const g = 20 * Math.log10(rms(y1, st, len) / rms(y0, st, len));
    check('talkbox com o mesmo volume da voz', Math.abs(g) < 2, `${g.toFixed(1)} dB`);
    // formato da boca: os harmônicos perto dos formantes (700/1220 Hz) ficam acima dos de longe
    const e = (y, h) => dft(y, st, 8192, 220 * h);
    const shape1 = e(y1, 3) - e(y1, 12), shape0 = e(y0, 3) - e(y0, 12);
    let diff = 0;
    for (let i = 0; i < y1.length; i++) diff += Math.abs(y1[i] - y0[i]);
    check('talkbox segue os formantes da voz e muda o som', shape1 > 15 && Math.abs(shape1 - shape0) < 10 && diff / y1.length > 0.005,
      `formante/longe ${shape1.toFixed(1)} dB (voz ${shape0.toFixed(1)} dB)`);
    const y2 = run(createAutotune(sr, { retune: 0, humanize: 0, allowed: C_MAJOR, talk: 100, talkHarm: 2 }).proc, x);
    const c4 = dft(y2, st, 16384, midiToHz(60)), e4 = dft(y2, st, 16384, midiToHz(64)), cs4 = dft(y2, st, 16384, midiToHz(61));
    const c4off = dft(y1, st, 16384, midiToHz(60));
    check('acorde do talkbox: terça (Dó) e quinta (Mi) na escala de Dó maior', c4 - c4off > 25 && e4 - cs4 > 25,
      `Dó +${(c4 - c4off).toFixed(0)} dB, Mi ${(e4 - cs4).toFixed(0)} dB acima de Dó#`);
    // silêncio e consoantes
    const sil = run(createAutotune(sr, { retune: 0, allowed: ALL, talk: 100 }).proc, new Float32Array(sr));
    check('talkbox em silêncio fica em silêncio', sil.every((v) => v === 0 || Math.abs(v) < 1e-6));
    const nz = synthVoice(sr, 1, () => 200, { noise: 0 }).map((_, i) => ((Math.sin(i * 12.9898) * 43758.5453) % 1) * 0.05);
    const yn = run(createAutotune(sr, { retune: 0, allowed: ALL, talk: 100 }).proc, nz);
    const gn = 20 * Math.log10(rms(yn, Math.round(0.3 * sr), Math.round(0.5 * sr)) / rms(nz, Math.round(0.3 * sr), Math.round(0.5 * sr)));
    check('consoantes (ruído) passam pelo talkbox', Math.abs(gn) < 3 && yn.every(Number.isFinite), `${gn.toFixed(1)} dB`);
    const t0 = process.hrtime.bigint();
    run(createAutotune(sr, { retune: 0, allowed: C_MAJOR, talk: 100, talkHarm: 2 }).proc, synthVoice(sr, 5, (t) => 150 + 60 * Math.sin(t)));
    const secs = Number(process.hrtime.bigint() - t0) / 1e9;
    check('talkbox roda em tempo real', secs / 5 < 0.25, `${(100 * secs / 5).toFixed(1)}% de um núcleo`);
  }

  // 16) Distorção da voz: mesmo volume e mesma nota, mais harmônicos, silêncio continua silêncio
  {
    const x = synthVoice(sr, 1.6, () => 220, { noise: 0.001 });
    const st = Math.round(0.5 * sr), len = Math.round(0.8 * sr);
    const crest = (y) => { let pk = 0; for (let i = st; i < st + len; i++) pk = Math.max(pk, Math.abs(y[i])); return pk / rms(y, st, len); };
    const y0 = run(createAutotune(sr, { retune: 0, allowed: ALL }).proc, x);
    for (const [style, name] of [[0, 'leve'], [1, 'rádio'], [2, 'fuzz']]) {
      const y = run(createAutotune(sr, { retune: 0, allowed: ALL, dist: 85, distStyle: style }).proc, x);
      const g = 20 * Math.log10(rms(y, st, len) / rms(y0, st, len));
      const pm = measurePitch(y, sr, st, 4096, 220);
      check(`distorção ${name}: mesmo volume, mesma nota e voz mais "quadrada"`,
        Math.abs(g) < 1 && Math.abs(cents(pm.f, 220)) < 3 && crest(y) < crest(y0) - 0.4 && y.every(Number.isFinite),
        `${g.toFixed(1)} dB, fator de crista ${crest(y).toFixed(2)} (sem: ${crest(y0).toFixed(2)})`);
    }
    const z = run(createAutotune(sr, { retune: 0, allowed: ALL, dist: 100, distStyle: 2 }).proc, new Float32Array(sr));
    check('distorção em silêncio fica em silêncio', z.every((v) => Math.abs(v) < 1e-6));
  }

  // 10) Desempenho: segundos de CPU por segundo de áudio
  {
    const x = synthVoice(sr, 10, (t) => 150 + 60 * Math.sin(t));
    const { proc } = createAutotune(sr, { retune: 0, formant: 2, transpose: 3, allowed: ALL });
    const t0 = process.hrtime.bigint();
    run(proc, x);
    const secs = Number(process.hrtime.bigint() - t0) / 1e9;
    check('desempenho em tempo real', secs / 10 < 0.15, `${(100 * secs / 10).toFixed(1)}% de um núcleo`);
  }
}

console.log(`\n${passes} ok, ${failures} falhas`);
process.exit(failures ? 1 : 0);
