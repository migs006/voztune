// Testes do DSP do autotune: node tests/dsp.test.js
'use strict';
const { loadProcessors, createAutotune, createAutotuneHQ, run, synthVoice, measurePitch, rms, cents, midiToHz } = require('./harness.cjs');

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

  // 15) Harmonizador: cópias da voz nas notas do acorde da escala, sem notas erradas
  {
    const N = 32768;
    const dft = (y, st, f) => {
      let re = 0, im = 0;
      for (let j = 0; j < N; j++) {
        const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / N), a = 2 * Math.PI * f * j / sr;
        re += y[st + j] * w * Math.cos(a); im -= y[st + j] * w * Math.sin(a);
      }
      return 20 * Math.log10(Math.hypot(re, im) + 1e-12);
    };
    const x = synthVoice(sr, 1.6, () => 220 * Math.pow(2, 20 / 1200), { noise: 0.001 });
    const st = Math.round(0.5 * sr);
    const base = { retune: 0, humanize: 0, allowed: C_MAJOR };
    const y0 = run(createAutotune(sr, base).proc, x);
    const rel = (y, m) => dft(y, st, midiToHz(m)) - dft(y, st, midiToHz(57)); // em relação ao Lá cantado
    // Lá3 em Dó maior: terça = Dó4, quinta = Mi4; coral também Mi3 (quinta abaixo) e Lá2 (oitava abaixo)
    const y1 = run(createAutotune(sr, { ...base, harm: 100, harmMode: 0 }).proc, x);
    check('harmonizador terça: Dó acima do Lá, sem Dó#', rel(y1, 60) > -8 && rel(y1, 61) < -40 && rel(y0, 60) < -40,
      `Dó ${rel(y1, 60).toFixed(0)} dB, Dó# ${rel(y1, 61).toFixed(0)} dB`);
    const y2 = run(createAutotune(sr, { ...base, harm: 100, harmMode: 2 }).proc, x);
    const notes = [[45, 'Lá2'], [52, 'Mi3'], [60, 'Dó4'], [64, 'Mi4']];
    const got = notes.map(([m]) => rel(y2, m));
    const wrong = [53, 56, 61, 63].map((m) => rel(y2, m));
    check('harmonizador coral: quatro vozes nas notas do acorde, nenhuma fora da escala',
      got.every((d) => d > -25) && wrong.every((d) => d < -40),
      notes.map(([, n], k) => `${n} ${got[k].toFixed(0)}`).join(', ') + ` dB; pior nota errada ${Math.max(...wrong).toFixed(0)} dB`);
    const g = 20 * Math.log10(rms(y2, st, N) / rms(y0, st, N));
    let pk = 0;
    for (const v of y2) pk = Math.max(pk, Math.abs(v));
    check('harmonizador mantém o volume e não estoura', Math.abs(g) < 3 && pk <= 1 && y2.every(Number.isFinite), `${g.toFixed(1)} dB, pico ${pk.toFixed(2)}`);
    const sil = run(createAutotune(sr, { retune: 0, allowed: ALL, harm: 100 }).proc, new Float32Array(sr));
    check('harmonizador em silêncio fica em silêncio', sil.every((v) => Math.abs(v) < 1e-6));
    // modo Teclado: as vozes vão para as notas tocadas, não para o acorde da escala
    const keysRun = (notes) => {
      const { proc } = createAutotune(sr, { ...base, harm: 100, harmMode: 3 });
      proc.port.onmessage({ data: { type: 'hkeys', notes } });
      return run(proc, x);
    };
    const yk = keysRun([53, 60, 64]); // Fá3, Dó4, Mi4 com o Lá cantado: Fá maior com sétima
    const kGot = [53, 60, 64].map((m) => rel(yk, m)), kWrong = [52, 55, 61, 62].map((m) => rel(yk, m));
    check('coro pelo teclado: vozes exatamente nas teclas tocadas',
      kGot.every((d) => d > -25) && kWrong.every((d) => d < -40),
      `Fá3 ${kGot[0].toFixed(0)}, Dó4 ${kGot[1].toFixed(0)}, Mi4 ${kGot[2].toFixed(0)} dB; pior nota errada ${Math.max(...kWrong).toFixed(0)} dB`);
    const yk2 = keysRun([50, 62, 65]); // mesma nota cantada, outro acorde (Ré menor)
    check('coro pelo teclado: mesma nota cantada, acorde muda com as teclas',
      [50, 62, 65].every((m) => rel(yk2, m) > -25) && rel(yk2, 60) < -40 && rel(yk2, 64) < -40);
    const yk0 = keysRun([]);
    check('coro pelo teclado sem tecla: só a voz principal', [53, 60, 64].every((m) => rel(yk0, m) < -40));
    let pkk = 0;
    for (const v of keysRun([45, 52, 60, 64])) pkk = Math.max(pkk, Math.abs(v));
    check('coro pelo teclado com 4 vozes não estoura', pkk <= 1, `pico ${pkk.toFixed(2)}`);
    {
      // Instant Crush (tom Si♭ menor): cada nota da melodia leva às notas medidas no arranjo
      const BB_MINOR = Array.from({ length: 12 }, (_, i) => [0, 1, 3, 5, 6, 8, 10].includes(i));
      const icRun = (sung, extra = {}) => {
        const xs = synthVoice(sr, 1.6, () => midiToHz(sung) * Math.pow(2, 15 / 1200), { noise: 0.001 });
        return run(createAutotune(sr, { retune: 0, humanize: 0, allowed: BB_MINOR, harm: 100, harmMode: 4, harmKey: 10, ...extra }).proc, xs);
      };
      const relTo = (y, m, sung) => dft(y, st, midiToHz(m)) - dft(y, st, midiToHz(sung));
      const cases = [
        // [melodia, notas que devem soar, notas que não podem soar, nome]
        [54, [51, 58, 63], [52, 53, 56, 61, 65], 'Fá#3 (Mi♭m): Mi♭3 grave e terça, Si♭3 pedal, Mi♭4 em cima'],
        [60, [51, 56, 58, 65], [53, 54, 61], 'Dó4 (Lá♭): Mi♭3 grave, Lá♭3 terça, Si♭3 pedal, Fá4 em cima'],
        [61, [53, 58, 63], [51, 54, 56], 'Ré♭4 (Si♭m): Fá3 grave, Si♭3 terça e pedal, Mi♭4 em cima'],
        [58, [54, 65], [51, 53, 56, 63], 'Si♭3 (Sol♭): Sol♭3 grave e terça, Fá4 em cima'],
      ];
      for (const [sung, want, bad, name] of cases) {
        const y = icRun(sung);
        const g = want.map((m) => relTo(y, m, sung)), b = bad.map((m) => relTo(y, m, sung));
        check(`Instant Crush: ${name}`, g.every((d) => d > -25) && b.every((d) => d < -40),
          `certas ${g.map((d) => d.toFixed(0)).join('/')} dB; pior errada ${Math.max(...b).toFixed(0)} dB`);
      }
      // Lá menor (harmKey 9): tudo desce 1 semitom junto com o tom
      const ya = icRun(53, { allowed: C_MAJOR, harmKey: 9 });
      check('Instant Crush em outro tom: vozes vão junto', [50, 57, 62].every((m) => relTo(ya, m, 53) > -25) && [51, 58, 63].every((m) => relTo(ya, m, 53) < -40));
      let pki = 0;
      for (const v of icRun(60)) pki = Math.max(pki, Math.abs(v));
      check('Instant Crush com 4 vozes não estoura', pki <= 1, `pico ${pki.toFixed(2)}`);
      // troca de acorde: Fá#3 (Mi♭m, grave Mi♭3) e depois Ré♭4 (Si♭m, grave Fá3)
      const f2 = (t) => midiToHz(t < 0.8 ? 54 : 61);
      const y2 = run(createAutotune(sr, { retune: 0, humanize: 0, allowed: BB_MINOR, harm: 100, harmMode: 4, harmKey: 10 }).proc, synthVoice(sr, 1.6, f2, { noise: 0.001 }));
      const at = (t, m) => {
        const s0 = Math.round(t * sr), L = 16384, f = midiToHz(m);
        let re = 0, im = 0;
        for (let j = 0; j < L; j++) {
          const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / L), a = 2 * Math.PI * f * j / sr;
          re += y2[s0 + j] * w * Math.cos(a); im -= y2[s0 + j] * w * Math.sin(a);
        }
        return 20 * Math.log10(Math.hypot(re, im) + 1e-12);
      };
      check('Instant Crush: o grave troca com o acorde', at(0.4, 51) - at(0.4, 53) > 15 && at(1.15, 53) - at(1.15, 51) > 15,
        `0,4 s: Mi♭3−Fá3 ${(at(0.4, 51) - at(0.4, 53)).toFixed(0)} dB; 1,15 s: Fá3−Mi♭3 ${(at(1.15, 53) - at(1.15, 51)).toFixed(0)} dB`);
    }
    {
      // faixa de acordes gravada: Dó4 até 0,8 s, depois Mi4
      const { registry } = loadProcessors(sr);
      const proc = new registry['autotune-processor']({ processorOptions: { hseq: { notes: [{ t: 0, d: 0.8, n: 60 }, { t: 0.8, d: 0.8, n: 64 }], start: 0, pos0: 0 } } });
      proc.port.onmessage({ data: { type: 'params', ...base, harm: 100, harmMode: 3 } });
      const y = run(proc, x);
      const L = 8192, lat = 0.04;
      const d2 = (t, m) => {
        const s0 = Math.round((t + lat) * sr);
        let re = 0, im = 0, re0 = 0, im0 = 0;
        for (let j = 0; j < L; j++) {
          const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / L), v = y[s0 + j] * w;
          const a = 2 * Math.PI * midiToHz(m) * j / sr, a0 = 2 * Math.PI * midiToHz(57) * j / sr;
          re += v * Math.cos(a); im -= v * Math.sin(a); re0 += v * Math.cos(a0); im0 -= v * Math.sin(a0);
        }
        return 20 * Math.log10(Math.hypot(re, im) / Math.hypot(re0, im0));
      };
      check('faixa de acordes troca o coro no tempo gravado',
        d2(0.4, 60) > -20 && d2(0.4, 64) < -35 && d2(1.1, 64) > -20 && d2(1.1, 60) < -35,
        `0,4 s: Dó ${d2(0.4, 60).toFixed(0)} / Mi ${d2(0.4, 64).toFixed(0)} dB; 1,1 s: Dó ${d2(1.1, 60).toFixed(0)} / Mi ${d2(1.1, 64).toFixed(0)} dB`);
    }
    const t0 = process.hrtime.bigint();
    run(createAutotune(sr, { retune: 0, allowed: C_MAJOR, harm: 100, harmMode: 2 }).proc, synthVoice(sr, 5, (t) => 150 + 60 * Math.sin(t)));
    const secs = Number(process.hrtime.bigint() - t0) / 1e9;
    check('harmonizador roda em tempo real', secs / 5 < 0.25, `${(100 * secs / 5).toFixed(1)}% de um núcleo`);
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

  // 17) Synth estilo Moog: afinação de cada forma de onda, oitavas, filtro, envelopes,
  //     glide, faixa gravada e o synth que segue a voz
  {
    const { registry } = loadProcessors(sr);
    const Moog = registry['moog-processor'];
    const B = 128;
    const play = (patch, events, secs, opts) => {
      const P = new Moog(opts ? { processorOptions: opts } : undefined);
      P.port.onmessage({ data: { type: 'patch', patch } });
      const N = Math.floor(secs * sr / B) * B, y = new Float32Array(N), o = new Float32Array(B);
      let k = 0;
      for (let i = 0; i < N; i += B) {
        while (k < events.length && events[k][0] * sr <= i) P.port.onmessage({ data: events[k++][1] });
        P.process([], [[o]]);
        y.set(o, i);
      }
      return y;
    };
    const rr = (y, a, b) => { a = Math.round(a); b = Math.min(y.length, Math.round(b)); let e = 0; for (let k = a; k < b; k++) e += y[k] * y[k]; return Math.sqrt(e / (b - a)); };
    const on = (t, n) => [t, { type: 'on', n }], off = (t, n) => [t, { type: 'off', n }];
    const pk = (y) => y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const names = ['triângulo', 'tri-serra', 'serra', 'quadrada', 'pulso largo', 'pulso estreito'];
    for (let w = 0; w < 6; w++) {
      const y = play({ w1: w, lv1: 100, lv2: 0, lv3: 0, cut: 6000, res: 0, env: 0 }, [on(0.02, 57)], 0.6);
      const m = measurePitch(y, sr, Math.round(0.3 * sr), 2400, 220);
      check(`synth ${names[w]} afinado em Lá 220 Hz`, Math.abs(cents(m.f, 220)) < 3 && m.clarity > 0.9 && pk(y) < 1 && y.every(Number.isFinite),
        `${cents(m.f, 220).toFixed(1)} c, pico ${pk(y).toFixed(2)}`);
    }
    {
      const y = play({ w1: 2, oc1: -1, st1: 7, fn1: 0, lv1: 100, lv2: 0, lv3: 0, cut: 6000, env: 0 }, [on(0.02, 57)], 0.6);
      const f = midiToHz(57 - 12 + 7);
      const m = measurePitch(y, sr, Math.round(0.3 * sr), 2400, f);
      check("synth: oitava 16' + 7 semitons", Math.abs(cents(m.f, f)) < 3, `${m.f.toFixed(1)} Hz (esperado ${f.toFixed(1)})`);
    }
    {
      // filtro: corte baixo tira os agudos (menos energia na diferença entre amostras)
      const hi = (y) => { let a = 0, b = 0; for (let i = sr * 0.2 + 1; i < sr * 0.5; i++) { a += (y[i] - y[i - 1]) ** 2; b += y[i] ** 2; } return a / b; };
      const open = play({ w1: 2, lv1: 100, lv2: 0, lv3: 0, cut: 8000, res: 0, env: 0, kbd: 0 }, [on(0.02, 45)], 0.6);
      const shut = play({ w1: 2, lv1: 100, lv2: 0, lv3: 0, cut: 300, res: 0, env: 0, kbd: 0 }, [on(0.02, 45)], 0.6);
      check('synth: filtro fechado escurece o som', hi(shut) < hi(open) * 0.1, `brilho ${hi(shut).toExponential(1)} vs ${hi(open).toExponential(1)}`);
      // ressonância no máximo: o filtro assobia sozinho no corte, sem estourar
      const self = play({ lv1: 0, lv2: 0, lv3: 0, cut: 1000, res: 100, env: 0, kbd: 0, as: 100 }, [on(0.02, 60)], 1.0);
      const ms = measurePitch(self, sr, Math.round(0.6 * sr), 4096, 1000);
      check('synth: ressonância no máximo auto-oscila perto do corte, sem estourar', rr(self, 0.6 * sr, 0.9 * sr) > 0.05 && pk(self) < 1.2 && Math.abs(cents(ms.f, 1000)) < 300,
        `${ms.f.toFixed(0)} Hz, rms ${rr(self, 0.6 * sr, 0.9 * sr).toFixed(3)}, pico ${pk(self).toFixed(2)}`);
    }
    {
      // envelope: ataque, sustentação e soltura nos tempos pedidos; depois silêncio
      const y = play({ w1: 0, lv1: 100, lv2: 0, lv3: 0, cut: 8000, env: 0, aa: 50, ad: 10, as: 50, ar: 200 }, [on(0.1, 57), off(0.6, 57)], 1.2);
      const r1 = rr(y, 0.1 * sr, 0.108 * sr), r2 = rr(y, 0.4 * sr, 0.55 * sr), r3 = rr(y, 0.95 * sr, 1.2 * sr), r0 = rr(y, 0, 0.09 * sr);
      check('synth: ataque, sustentação e soltura', r0 === 0 && r1 < r2 && r3 < r2 * 0.01, `antes ${r0}, ataque ${r1.toFixed(3)}, sustentação ${r2.toFixed(3)}, depois ${r3.toExponential(1)}`);
    }
    {
      // glide: com legato a nota desliza (no meio do caminho fica entre as duas)
      const y = play({ w1: 2, lv1: 100, lv2: 0, lv3: 0, cut: 6000, env: 0, glide: 200 }, [on(0.02, 57), on(0.4, 69)], 1.2);
      const mid = measurePitch(y, sr, Math.round(0.42 * sr), 1200, 300).f, end = measurePitch(y, sr, Math.round(0.9 * sr), 2400, 440).f;
      check('synth: glide desliza entre as notas', mid > 235 && mid < 420 && Math.abs(cents(end, 440)) < 5, `${mid.toFixed(0)} Hz no meio, ${end.toFixed(1)} Hz no fim`);
    }
    {
      // faixa gravada: a nota começa no quadro certo e para no fim
      const start = Math.round(0.2 * sr);
      const y = play({ w1: 2, lv1: 100, lv2: 0, lv3: 0, cut: 6000, env: 0, aa: 1, ar: 5 }, [], 1.2,
        { seq: { notes: [{ t: 0.3, d: 0.4, n: 60 }], start, pos0: 0 } });
      let first = -1; for (let i = 0; i < y.length; i++) if (Math.abs(y[i]) > 0.01) { first = i; break; }
      const exp = start + 0.3 * sr;
      const m = measurePitch(y, sr, Math.round(0.7 * sr), 2400, midiToHz(60));
      check('faixa do synth toca no tempo certo', Math.abs(first - exp) <= B + 64 && Math.abs(cents(m.f, midiToHz(60))) < 3 && rr(y, 1.05 * sr, 1.2 * sr) < 1e-4,
        `começou ${((first - exp) / sr * 1000).toFixed(1)} ms do previsto, ${cents(m.f, midiToHz(60)).toFixed(1)} c, cauda ${rr(y, 1.05 * sr, 1.2 * sr).toExponential(1)}`);
      // começando no meio de uma nota, ela já entra tocando
      const y2 = play({ lv1: 100 }, [], 0.3, { seq: { notes: [{ t: 0.0, d: 1.0, n: 60 }], start: 0, pos0: 0.5 } });
      check('faixa do synth começando no meio de uma nota', rr(y2, 0.1 * sr, 0.25 * sr) > 0.02);
    }
    {
      // synth na voz: nota corrigida, mesmo volume da voz, no tempo da voz, mudo em silêncio e no bypass
      const fA = midiToHz(57.35), fC = midiToHz(60.2);
      const segs = [[0.3, 0], [1.0, fA], [0.4, 0], [0.8, fC], [0.5, 0]];
      const tot = segs.reduce((a, s) => a + s[0], 0);
      const raw = synthVoice(sr, tot, (t) => { let a = 0; for (const [d, f] of segs) { if (t < a + d) return f || 220; a += d; } return 220; });
      const x = new Float32Array(raw.length);
      { let a = 0; for (const [d, f] of segs) { const i0 = Math.round(a * sr), i1 = Math.round((a + d) * sr); if (f) for (let i = i0; i < i1; i++) x[i] = raw[i] * 0.3; a += d; } }
      const y0 = run(createAutotune(sr, { retune: 0, allowed: ALL, synth: 0 }).proc, x);
      const y1 = run(createAutotune(sr, { retune: 0, allowed: ALL, synth: 100, synthPatch: { lv2: 0, lv3: 0 } }).proc, x);
      const d = y1.map((v, i) => v - y0[i]);
      const p1 = measurePitch(d, sr, Math.round(0.8 * sr), 2400, 220).f, p2 = measurePitch(d, sr, Math.round(2.0 * sr), 2400, midiToHz(60)).f;
      const lv = 20 * Math.log10(rr(d, 0.6 * sr, 1.2 * sr) / rr(y0, 0.6 * sr, 1.2 * sr));
      const onset = (y, from, thr) => { for (let i = Math.round(from * sr); i < y.length; i += 32) if (rr(y, i, i + 256) > thr) return i / sr; return -1; };
      const dt = onset(d, 0.2, rr(d, 0.6 * sr, 1.2 * sr) * 0.3) - onset(y0, 0.2, rr(y0, 0.6 * sr, 1.2 * sr) * 0.3);
      check('synth na voz toca a nota corrigida', Math.abs(cents(p1, 220)) < 3 && Math.abs(cents(p2, midiToHz(60))) < 3, `${p1.toFixed(1)} Hz e ${p2.toFixed(1)} Hz`);
      check('synth na voz em 100% tem o volume da voz e entra junto com ela', Math.abs(lv) < 3 && Math.abs(dt) < 0.02, `${lv.toFixed(1)} dB, ${(dt * 1000).toFixed(0)} ms`);
      check('synth na voz some no silêncio', rr(d, 2.9 * sr, 3.0 * sr) < 1e-3);
      const yb = run(createAutotune(sr, { retune: 0, allowed: ALL, synth: 100, bypass: true }).proc, x);
      const yb0 = run(createAutotune(sr, { retune: 0, allowed: ALL, synth: 0, bypass: true }).proc, x);
      check('synth na voz desliga junto com o Auto-Tune', yb.every((v, i) => Math.abs(v - yb0[i]) < 1e-7));
    }
    {
      // recursos novos: unison, PWM, envelope de afinação, polifonia, arpejador e efeitos (estéreo)
      const play2 = (patch, events, secs, opts) => {
        const P = new Moog(opts ? { processorOptions: opts } : undefined);
        P.port.onmessage({ data: { type: 'patch', patch } });
        const N = Math.floor(secs * sr / B) * B, L = new Float32Array(N), R = new Float32Array(N), oL = new Float32Array(B), oR = new Float32Array(B);
        let k = 0;
        for (let i = 0; i < N; i += B) {
          while (k < events.length && events[k][0] * sr <= i) P.port.onmessage({ data: events[k++][1] });
          P.process([], [[oL, oR]]);
          L.set(oL, i); R.set(oR, i);
        }
        return { L, R, P };
      };
      // energia numa frequência (Goertzel), relativa à energia total do trecho
      const tone = (y, a, n, f) => {
        const w = 2 * Math.PI * f / sr, c = 2 * Math.cos(w); let s1 = 0, s2 = 0, e = 0;
        for (let i = a; i < a + n; i++) { const hw = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i - a) / n); const s0 = y[i] * hw + c * s1 - s2; s2 = s1; s1 = s0; e += (y[i] * hw) ** 2; }
        return (s1 * s1 + s2 * s2 - c * s1 * s2) / (e * n / 4 + 1e-12);
      };
      const fin = (o) => o.L.every(Number.isFinite) && o.R.every(Number.isFinite);
      const base = { w1: 2, lv1: 100, lv2: 0, lv3: 0, cut: 6000, res: 0, env: 0, as: 100 };
      {
        const one = play(base, [on(0.02, 57)], 0.8);
        const uni = play({ ...base, uni: 5, uds: 20 }, [on(0.02, 57)], 0.8);
        const m = measurePitch(uni, sr, Math.round(0.4 * sr), 4096, 220);
        // várias vozes desafinadas: o tom continua em Lá, mas o nível oscila (batimento) e o pico não estoura
        const W = 5 / 220; // janelas de períodos inteiros
        const env = []; for (let t = 0.2; t < 0.75; t += W) env.push(rr(uni, t * sr, (t + W) * sr));
        const spread = Math.max(...env) / Math.min(...env);
        const env1 = []; for (let t = 0.2; t < 0.75; t += W) env1.push(rr(one, t * sr, (t + W) * sr));
        check('synth: unison continua afinado e "bate" como várias vozes', Math.abs(cents(m.f, 220)) < 5 && spread > 1.15 && Math.max(...env1) / Math.min(...env1) < 1.05 && pk(uni) < 1.2,
          `${cents(m.f, 220).toFixed(1)} c, variação ${spread.toFixed(2)}x (uma voz: ${(Math.max(...env1) / Math.min(...env1)).toFixed(3)}x), pico ${pk(uni).toFixed(2)}`);
      }
      {
        // PWM: com o LFO no pulso, o 2º harmônico (que some na quadrada perfeita) aparece e some
        const pw = play({ ...base, w1: 3, lpw: 100, lfr: 2, lfw: 0 }, [on(0.02, 57)], 1.2);
        const sq = play({ ...base, w1: 3 }, [on(0.02, 57)], 1.2);
        const h2 = (y, t) => tone(y, Math.round(t * sr), 2048, 440);
        const vals = []; for (let t = 0.1; t < 1.1; t += 0.05) vals.push(h2(pw, t));
        check('synth: PWM mexe na largura do pulso', Math.max(...vals) > 20 * h2(sq, 0.5) && Math.max(...vals) > 0.02 && Math.min(...vals) < Math.max(...vals) * 0.2,
          `2º harmônico de ${Math.min(...vals).toExponential(1)} a ${Math.max(...vals).toExponential(1)} (quadrada: ${h2(sq, 0.5).toExponential(1)})`);
      }
      {
        // envelope de afinação: começa uma oitava acima e cai até a nota
        const y = play({ ...base, pe: 12, pd: 150 }, [on(0.02, 57)], 0.8);
        const a = measurePitch(y, sr, Math.round(0.022 * sr), 600, 440).f, z = measurePitch(y, sr, Math.round(0.5 * sr), 2400, 220).f;
        check('synth: envelope de afinação cai da oitava até a nota', a > 330 && Math.abs(cents(z, 220)) < 3, `${a.toFixed(0)} Hz no ataque, ${z.toFixed(1)} Hz depois`);
      }
      {
        // afinação ao soltar: a nota cai uma oitava depois de soltar a tecla
        const y = play({ ...base, ar: 400, pr: -12, prd: 30 }, [on(0.02, 57), off(0.5, 57)], 0.9);
        const a = measurePitch(y, sr, Math.round(0.3 * sr), 2400, 220).f, z = measurePitch(y, sr, Math.round(0.6 * sr), 2400, 110).f;
        check('synth: afinação ao soltar cai uma oitava', Math.abs(cents(a, 220)) < 3 && Math.abs(cents(z, 110)) < 15, `${a.toFixed(1)} Hz tocando, ${z.toFixed(1)} Hz depois de soltar`);
      }
      {
        // pitch bend: −1 com alcance de 2 st desce um tom; 0 volta; o alcance vem do som
        const y = play({ ...base, pbr: 2 }, [on(0.02, 57), [0.3, { type: 'bend', v: -1 }], [0.6, { type: 'bend', v: 0 }]], 0.9);
        const y12 = play({ ...base, pbr: 12 }, [on(0.02, 57), [0.3, { type: 'bend', v: 1 }]], 0.6);
        const b = measurePitch(y, sr, Math.round(0.45 * sr), 2400, 196).f, c = measurePitch(y, sr, Math.round(0.75 * sr), 2400, 220).f;
        const u = measurePitch(y12, sr, Math.round(0.45 * sr), 2400, 440).f;
        const stuck = play({ ...base, pbr: 2 }, [[0.0, { type: 'bend', v: -1 }], [0.05, { type: 'allOff' }], on(0.1, 57)], 0.5);
        const s1 = measurePitch(stuck, sr, Math.round(0.3 * sr), 2400, 220).f;
        check('synth: pitch bend desce, volta e respeita o alcance', Math.abs(cents(b, 196)) < 5 && Math.abs(cents(c, 220)) < 3 && Math.abs(cents(u, 440)) < 5 && Math.abs(cents(s1, 220)) < 3,
          `${b.toFixed(1)} / ${c.toFixed(1)} / ${u.toFixed(1)} Hz, depois de soltar tudo ${s1.toFixed(1)} Hz`);
      }
      {
        // pitch bend gravado na faixa: toca no instante certo, inclusive começando no meio do bend
        const seq = { type: 'seq', notes: [{ t: 0, d: 1, n: 57 }], bends: [{ t: 0.3, v: -1 }, { t: 0.6, v: 0 }], start: 0, pos0: 0 };
        const y = play({ ...base, pbr: 2 }, [[0, seq]], 0.9);
        const y2 = play({ ...base, pbr: 2 }, [[0, { ...seq, pos0: 0.35 }]], 0.3);
        const a = measurePitch(y, sr, Math.round(0.15 * sr), 2400, 220).f, b = measurePitch(y, sr, Math.round(0.45 * sr), 2400, 196).f;
        const c = measurePitch(y, sr, Math.round(0.75 * sr), 2400, 220).f, m = measurePitch(y2, sr, Math.round(0.12 * sr), 2400, 196).f;
        check('synth: pitch bend da faixa toca no tempo certo', Math.abs(cents(a, 220)) < 3 && Math.abs(cents(b, 196)) < 5 && Math.abs(cents(c, 220)) < 3 && Math.abs(cents(m, 196)) < 5,
          `${a.toFixed(1)} → ${b.toFixed(1)} → ${c.toFixed(1)} Hz; começando no meio: ${m.toFixed(1)} Hz`);
      }
      {
        // filtro de 12 dB: cai metade do de 24 dB por oitava acima do corte e não estoura com ressonância
        const open = play({ ...base, cut: 20000 }, [on(0.02, 45)], 0.7);
        const at = (y, f) => { const t = Math.round(0.3 * sr); return 10 * Math.log10(tone(y, t, 8192, f) / tone(y, t, 8192, 220) / (tone(open, t, 8192, f) / tone(open, t, 8192, 220))); };
        const l24 = play({ ...base, cut: 1000 }, [on(0.02, 45)], 0.7), l12 = play({ ...base, cut: 1000, fsl: 1 }, [on(0.02, 45)], 0.7);
        const r12 = play({ ...base, cut: 1000, fsl: 1, res: 100, drv: 100 }, [on(0.02, 45)], 0.7);
        const s24 = at(l24, 3960) - at(l24, 1980), s12 = at(l12, 3960) - at(l12, 1980);
        check('synth: filtro de 12 dB é mais suave que o de 24 dB', s12 < -9 && s12 > -15 && s24 < -18 && pk(r12) < 1.5 && r12.every(Number.isFinite),
          `${s12.toFixed(1)} dB/oitava (24 dB: ${s24.toFixed(1)}), pico com ressonância ${pk(r12).toFixed(2)}`);
      }
      {
        // EQ: grave e agudo mexem nas pontas do espectro e quase nada no meio
        const flat = play(base, [on(0.02, 45)], 0.8), eq = play({ ...base, eqg: -12, eqa: 12 }, [on(0.02, 45)], 0.8);
        // tone() é energia relativa ao total: compara cada harmônico com o de 880 Hz (o meio, que o EQ não mexe)
        const t = Math.round(0.3 * sr), rel = (y, f) => tone(y, t, 8192, f) / tone(y, t, 8192, 880);
        const db = (f) => 10 * Math.log10(rel(eq, f) / rel(flat, f));
        const lo = db(110), mid = db(660), hi = db(110 * 80);
        check('synth: EQ de grave e agudo', lo < -8 && hi > 9 && Math.abs(mid) < 1.5 && eq.every(Number.isFinite), `grave ${lo.toFixed(1)} dB, meio ${mid.toFixed(1)} dB, agudo ${hi.toFixed(1)} dB`);
      }
      {
        // Analógico: cada nota sai um pouco desafinada (diferente a cada uma), no máximo ±15 cents
        const ev = []; for (let i = 0; i < 6; i++) ev.push(on(0.02 + i * 0.25, 57), off(0.22 + i * 0.25, 57));
        const y = play({ ...base, ana: 100 }, ev, 1.55), y0 = play(base, ev, 1.55);
        const cs = [], c0 = [];
        for (let i = 0; i < 6; i++) { const t = Math.round((0.08 + i * 0.25) * sr); cs.push(cents(measurePitch(y, sr, t, 4096, 220).f, 220)); c0.push(cents(measurePitch(y0, sr, t, 4096, 220).f, 220)); }
        const spread = Math.max(...cs) - Math.min(...cs);
        check('synth: Analógico desafina cada nota um pouco', spread > 4 && cs.every((c) => Math.abs(c) < 16) && c0.every((c) => Math.abs(c) < 1),
          cs.map((c) => c.toFixed(1)).join(' ') + ' cents');
      }
      {
        // dobra da onda: muda o timbre sem mudar a nota nem estourar
        const d = play({ ...base, bn1: -100 }, [on(0.02, 57)], 0.6), r = play(base, [on(0.02, 57)], 0.6);
        const m = measurePitch(d, sr, Math.round(0.3 * sr), 4096, 220);
        const t = Math.round(0.3 * sr), h = (y, k) => tone(y, t, 8192, 220 * k);
        const diff = Math.abs(20 * Math.log10((h(d, 3) / h(d, 1)) / (h(r, 3) / h(r, 1))));
        check('synth: dobra muda o timbre e mantém a nota', Math.abs(cents(m.f, 220)) < 3 && diff > 1 && pk(d) < 1.2 && d.every(Number.isFinite),
          `${cents(m.f, 220).toFixed(1)} c, 3º harmônico mudou ${diff.toFixed(1)} dB`);
      }
      {
        // polifonia: as duas notas soam juntas; no mono só a última
        const ev = [on(0.02, 57), on(0.05, 64)];
        const poly = play({ ...base, poly: 1 }, ev, 0.6), mono = play(base, ev, 0.6);
        const a = Math.round(0.3 * sr);
        const fA = midiToHz(57), fE = midiToHz(64);
        check('synth: modo poli toca acordes (mono toca só a última nota)', tone(poly, a, 8192, fA) > 0.05 && tone(poly, a, 8192, fE) > 0.05 && tone(mono, a, 8192, fA) < 0.005 && tone(mono, a, 8192, fE) > 0.05,
          `poli ${tone(poly, a, 8192, fA).toFixed(2)}/${tone(poly, a, 8192, fE).toFixed(2)}, mono ${tone(mono, a, 8192, fA).toExponential(1)}/${tone(mono, a, 8192, fE).toFixed(2)}`);
        // 7 notas seguradas em 6 vozes: rouba a mais antiga, nada trava depois de soltar tudo
        const many = [57, 59, 60, 62, 64, 65, 67];
        const st = play({ ...base, poly: 1, ar: 5 }, [...many.map((n, i) => on(0.02 + i * 0.01, n)), ...many.map((n) => off(0.5, n))], 0.9);
        check('synth: poli com mais notas que vozes não trava', rr(st, 0.3 * sr, 0.45 * sr) > 0.05 && rr(st, 0.7 * sr, 0.9 * sr) < 1e-4 && st.every(Number.isFinite));
        // trocar de modo com notas seguradas não deixa nota presa
        const sw = new Moog(); sw.port.onmessage({ data: { type: 'patch', patch: { ...base, poly: 1, ar: 5 } } });
        sw.port.onmessage({ data: { type: 'on', n: 57 } }); sw.port.onmessage({ data: { type: 'on', n: 64 } });
        sw.port.onmessage({ data: { type: 'patch', patch: { poly: 0 } } });
        sw.port.onmessage({ data: { type: 'off', n: 57 } }); sw.port.onmessage({ data: { type: 'off', n: 64 } });
        const o = new Float32Array(B); let e = 0;
        for (let i = 0; i < sr * 0.4 / B; i++) { sw.process([], [[o]]); if (i > sr * 0.2 / B) for (const v of o) e = Math.max(e, Math.abs(v)); }
        check('synth: trocar mono/poli com teclas seguradas não deixa nota presa', e < 1e-4, e.toExponential(1));
      }
      {
        // arpejador: Dó, Mi e Sol segurados, sobe em semicolcheias a 120 BPM (125 ms por nota)
        const y = play({ ...base, arp: 1, arb: 0.25, aro: 1, bpm: 120, ar: 5 }, [on(0.0, 60), on(0.0, 64), on(0.0, 67), off(1.0, 60), off(1.0, 64), off(1.0, 67)], 1.4);
        const st = 0.125 * sr, seq = [];
        for (let k = 0; k < 6; k++) {
          const a = Math.round(k * st + 0.01 * sr);
          const sc = [60, 64, 67].map((n) => tone(y, a, 2048, midiToHz(n)));
          seq.push([60, 64, 67][sc.indexOf(Math.max(...sc))]);
        }
        // a nota dura metade do passo: no fim de cada passo está quase em silêncio
        const gap = rr(y, 0.115 * sr, 0.124 * sr) < 0.2 * rr(y, 0.02 * sr, 0.05 * sr);
        check('synth: arpejador toca as notas seguradas em ordem, no tempo', seq.join() === '60,64,67,60,64,67' && gap && rr(y, 1.2 * sr, 1.4 * sr) < 1e-4, seq.join(' '));
        // sobe e desce com 2 oitavas
        const y2 = play({ ...base, arp: 3, arb: 0.25, aro: 2, bpm: 120, ar: 5 }, [on(0.0, 60), on(0.0, 67)], 1.2);
        const cand = [60, 67, 72, 79], got = [];
        for (let k = 0; k < 7; k++) { const a = Math.round(k * st + 0.01 * sr); const sc = cand.map((n) => tone(y2, a, 2048, midiToHz(n))); got.push(cand[sc.indexOf(Math.max(...sc))]); }
        check('synth: arpejador sobe e desce por 2 oitavas', got.join() === '60,67,72,79,72,67,60', got.join(' '));
        // na faixa gravada também (e sai igual em duas renderizações: a exportação é previsível)
        const tr = { seq: { notes: [{ t: 0.1, d: 0.6, n: 60 }, { t: 0.1, d: 0.6, n: 64 }], start: 0, pos0: 0 } };
        const t1 = play({ ...base, arp: 1, arb: 0.25, bpm: 120 }, [], 1.0, tr), t2 = play({ ...base, arp: 1, arb: 0.25, bpm: 120 }, [], 1.0, tr);
        check('synth: arpejador na faixa gravada, igual a cada vez', rr(t1, 0.15 * sr, 0.6 * sr) > 0.05 && t1.every((v, i) => v === t2[i]));
      }
      {
        // chorus: abre o estéreo (esquerda ≠ direita) sem mudar a nota
        const c = play2({ ...base, chm: 1, cho: 60 }, [on(0.02, 57)], 1.0), d = play2(base, [on(0.02, 57)], 1.0);
        const diff = rr(c.L.map((v, i) => v - c.R[i]), 0.3 * sr, 0.9 * sr);
        const mc = measurePitch(c.L, sr, Math.round(0.5 * sr), 2400, 220).f;
        check('synth: chorus abre o estéreo', diff > 0.05 && d.L.every((v, i) => v === d.R[i]) && Math.abs(cents(mc, 220)) < 5 && fin(c), `lado ${diff.toFixed(3)}, ${cents(mc, 220).toFixed(1)} c`);
        // eco de 1/8 a 120 BPM = 250 ms; pingue-pongue: a 1ª repetição na direita, a 2ª na esquerda
        const pp = play2({ ...base, aa: 0, ad: 30, as: 0, ar: 1, dly: 100, dlb: 0.5, dlf: 60, dlp: 1, bpm: 120 }, [on(0.1, 57), off(0.15, 57)], 1.2);
        const at = (y, t) => rr(y, t * sr, (t + 0.04) * sr);
        check('synth: eco no tempo, em pingue-pongue', at(pp.R, 0.35) > 0.05 && at(pp.L, 0.35) < 0.01 && at(pp.L, 0.6) > 0.02 && at(pp.R, 0.6) < 0.01 && at(pp.R, 0.25) < 0.01,
          `dir. ${at(pp.R, 0.35).toFixed(3)} em 250 ms, esq. ${at(pp.L, 0.6).toFixed(3)} em 500 ms`);
        // reverb: deixa cauda depois da nota e ela some; tudo finito
        const rv = play2({ ...base, ar: 5, rvb: 60, rvs: 60 }, [on(0.05, 57), off(0.3, 57)], 4.0), dry = play2({ ...base, ar: 5 }, [on(0.05, 57), off(0.3, 57)], 4.0);
        check('synth: reverb deixa cauda e depois some', at(rv.L, 0.6) > 0.01 && at(dry.L, 0.6) < 1e-4 && at(rv.L, 3.9) < at(rv.L, 0.6) * 0.05 && fin(rv),
          `cauda ${at(rv.L, 0.6).toFixed(3)} em 0,6 s, ${at(rv.L, 3.9).toExponential(1)} em 3,9 s`);
      }
      {
        // pior caso: 6 notas, unison de 5 nos 3 osciladores, chorus, eco e reverb
        const t0 = process.hrtime.bigint();
        const P = { ...base, lv2: 100, lv3: 100, poly: 1, uni: 5, chm: 2, cho: 50, dly: 30, dlf: 50, rvb: 30 };
        play2(P, [57, 60, 64, 67, 71, 74].map((n) => on(0, n)), 5);
        const secs = Number(process.hrtime.bigint() - t0) / 1e9;
        check('synth no pior caso em tempo real', secs / 5 < 0.5, `${(100 * secs / 5).toFixed(1)}% de um núcleo`);
      }
    }
    {
      // desempenho: voz completa (3 osciladores, ruído, ressonância e LFO)
      const t0 = process.hrtime.bigint();
      play({ lv3: 100, nz: 20, res: 70, lfp: 20, lff: 30 }, [on(0, 57)], 10);
      const secs = Number(process.hrtime.bigint() - t0) / 1e9;
      check('synth em tempo real', secs / 10 < 0.05, `${(100 * secs / 10).toFixed(1)}% de um núcleo`);
    }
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

// 11) Alta qualidade (modo arquivo e exportação): coro e Formant pelo Signalsmith Stretch
async function hqTests() {
  // amplitude de uma senoide de frequência f em y[st .. st+N) (janela de Hann)
  const tone = (y, sr, f, st, N = 16384) => {
    let re = 0, im = 0;
    for (let i = 0; i < N; i++) {
      const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N), v = y[st + i] * w, a = 2 * Math.PI * f * (st + i) / sr;
      re += v * Math.cos(a); im += v * Math.sin(a);
    }
    return Math.hypot(re, im);
  };
  // centro do espectro (Hz) medido nos harmônicos de f0
  const centroid = (y, sr, f0, st) => {
    let a = 0, b = 0;
    for (let k = 1; k * f0 < 4000; k++) { const m = tone(y, sr, k * f0, st, 8192); a += k * f0 * m; b += m; }
    return a / b;
  };
  for (const sr of [44100, 48000]) {
    console.log(`\n=== alta qualidade, sampleRate ${sr} ===`);
    const st = Math.round(1.2 * sr);
    {
      const { proc, messages } = await createAutotuneHQ(sr, { allowed: ALL, mix: 0 });
      const rd = messages.find((m) => m.type === 'ready'), ok = messages.find((m) => m.type === 'hqready');
      const Tmax = Math.ceil(sr / 70), expect = Math.ceil(1.5 * Tmax + 4 + Tmax) + 2 + 2 * Math.round(0.06 * sr);
      check('alta qualidade carrega o Signalsmith', ok && ok.ok === true);
      check('atraso = PSOLA + 0,12 s (igual ao tunerLatency do app)', rd.latency === expect && rd.alat === expect - 2 * Math.round(0.06 * sr), `${rd.latency} amostras, ${(rd.latency / sr * 1000).toFixed(1)} ms`);
      const x = synthVoice(sr, 1.5, () => 220);
      const y = run(proc, x);
      let e = 0;
      for (let i = rd.latency; i < x.length - 128; i++) e = Math.max(e, Math.abs(y[i] - x[i - rd.latency]));
      check('alta qualidade: mix 0 = seco atrasado exatamente', e === 0);
    }
    {
      // corrige igual ao modo normal, no mesmo atraso e no mesmo volume
      const fin = 220 * Math.pow(2, 38 / 1200);
      const x = synthVoice(sr, 2, () => fin, { noise: 0.002 });
      const { proc } = await createAutotuneHQ(sr, { allowed: ALL, retune: 0, humanize: 0 });
      const y = run(proc, x);
      const r = pitchSpread(y, sr, 220, 0.6, 1.8);
      check('alta qualidade corrige a nota', Math.abs(r.lo) < 6 && Math.abs(r.hi) < 6, `${r.lo.toFixed(1)}..${r.hi.toFixed(1)} cents`);
      const g = rms(y, st, 8000) / rms(x, st, 8000);
      check('alta qualidade mantém o volume', g > 0.85 && g < 1.15, g.toFixed(3));
    }
    {
      // Formant: o pitch fica, o espectro sobe (+) ou desce (-)
      const x = synthVoice(sr, 2, () => 220);
      const c = {};
      for (const f of [-3, 0, 3]) {
        const { proc } = await createAutotuneHQ(sr, { allowed: ALL, retune: 1000, humanize: 100, formant: f });
        const y = run(proc, x);
        c[f] = centroid(y, sr, 220, st);
        const p = measurePitch(y, sr, st, 4096, 220);
        check(`alta qualidade: Formant ${f > 0 ? '+' : ''}${f} não muda a nota`, Math.abs(cents(p.f, 220)) < 5, `${cents(p.f, 220).toFixed(1)} cents`);
      }
      check('alta qualidade: Formant + sobe e - desce o timbre', c[3] > c[0] * 1.08 && c[-3] < c[0] / 1.08, `${c[-3].toFixed(0)} / ${c[0].toFixed(0)} / ${c[3].toFixed(0)} Hz`);
    }
    {
      // coro: terça (+4 st na escala cromática) e coral (inclui a oitava abaixo)
      const x = synthVoice(sr, 2, () => 220);
      let { proc } = await createAutotuneHQ(sr, { allowed: ALL, retune: 0, harm: 100, harmMode: 0 });
      let y = run(proc, x);
      const f3 = 220 * Math.pow(2, 4 / 12);
      const a0 = tone(y, sr, 220, st), a3 = tone(y, sr, f3, st), gap = tone(y, sr, 247, st);
      check('alta qualidade: coro canta a terça', a3 > 0.4 * a0 && gap < 0.02 * a0, `fund ${a0.toFixed(0)} terça ${a3.toFixed(0)} entre ${gap.toFixed(1)}`);
      let pk = 0; for (const v of y) pk = Math.max(pk, Math.abs(v));
      check('alta qualidade: coro sem estourar', pk < 0.95, pk.toFixed(3));
      ({ proc } = await createAutotuneHQ(sr, { allowed: ALL, retune: 0, harm: 100, harmMode: 2 }));
      y = run(proc, x);
      const b0 = tone(y, sr, 220, st), b12 = tone(y, sr, 110, st);
      check('alta qualidade: coral tem a oitava abaixo', b12 > 0.15 * b0, `110 Hz ${b12.toFixed(0)} / 220 Hz ${b0.toFixed(0)}`);
    }
    {
      // teclado: a voz do coro vai para a nota da faixa de acordes (Mi, 64 = 329,6 Hz)
      const x = synthVoice(sr, 2, () => 220);
      const { proc } = await createAutotuneHQ(sr, { allowed: ALL, retune: 0, harm: 100, harmMode: 3 });
      proc.onMessage({ type: 'hseq', notes: [{ t: 0, d: 10, n: 64 }], start: 0, pos0: 0 });
      const y = run(proc, x);
      const a = tone(y, sr, midiToHz(64), st), b = tone(y, sr, midiToHz(65), st);
      check('alta qualidade: coro no teclado toca a nota', a > 20 * b && a > 50, `Mi ${a.toFixed(0)} Fá ${b.toFixed(1)}`);
    }
    {
      // Instant Crush: Fá#3 cantado em Si♭ menor -> Mi♭3 (grave e terça), Si♭3 (pedal), Mi♭4 (em cima)
      const x = synthVoice(sr, 2, () => midiToHz(54));
      const { proc } = await createAutotuneHQ(sr, { allowed: ALL, retune: 0, harm: 100, harmMode: 4, harmKey: 10 });
      const y = run(proc, x);
      const f0 = tone(y, sr, midiToHz(54), st);
      const good = [51, 58, 63].map((m) => tone(y, sr, midiToHz(m), st)), bad = [52, 53, 56, 61].map((m) => tone(y, sr, midiToHz(m), st));
      check('alta qualidade: Instant Crush nas notas certas', good.every((v) => v > 0.05 * f0) && bad.every((v) => v < 0.02 * f0),
        `certas ${good.map((v) => (v / f0).toFixed(2)).join('/')}, pior errada ${(Math.max(...bad) / f0).toFixed(3)}`);
    }
    {
      // ligar e desligar o Formant e o coro no meio não faz estalo nem silêncio
      const x = synthVoice(sr, 3, () => 200);
      const { proc } = await createAutotuneHQ(sr, { allowed: ALL, retune: 0 });
      const B = 128, y = new Float32Array(x.length), out = new Float32Array(B);
      for (let i = 0; i + B <= x.length; i += B) {
        if (i === sr * 0.8 - (sr * 0.8) % B) proc.onMessage({ type: 'params', formant: 3, harm: 80 });
        if (i === sr * 1.6 - (sr * 1.6) % B) proc.onMessage({ type: 'params', formant: 0, harm: 0 });
        proc.process([[x.subarray(i, i + B)]], [[out]]);
        y.set(out, i);
      }
      // (depois do começo: lá a voz de teste começa de repente)
      let jump = 0, lo = Infinity, hi = 0, bad = false;
      for (let i = 1; i < y.length; i++) if (!isFinite(y[i])) bad = true;
      for (let i = Math.round(0.4 * sr); i < Math.round(2.9 * sr); i++) jump = Math.max(jump, Math.abs(y[i] - y[i - 1]));
      for (let t = 0.4; t < 2.85; t += 0.05) { const v = rms(y, Math.round(t * sr), Math.round(0.05 * sr)); lo = Math.min(lo, v); hi = Math.max(hi, v); }
      let jx = 0; for (let i = 1; i < x.length; i++) jx = Math.max(jx, Math.abs(x[i] - x[i - 1]));
      check('alta qualidade: trocar Formant/coro no meio sem estalo', !bad && jump < 2 * jx && lo > 0.7 * hi, `salto ${jump.toFixed(3)} (entrada ${jx.toFixed(3)}), nível ${lo.toFixed(3)}..${hi.toFixed(3)}`);
    }
    {
      // antes do WASM carregar: PSOLA pela linha de atraso, no mesmo atraso total
      const x = synthVoice(sr, 1.5, () => 220);
      const { proc, messages } = createAutotune(sr, { allowed: ALL, retune: 1000, humanize: 100, harm: 100, harmMode: 0 }, undefined, { hq: true });
      const lat = messages.find((m) => m.type === 'ready').latency;
      const y = run(proc, x);
      const hasHq = messages.some((m) => m.type === 'hqready' && m.ok);
      let best = 0, bv = -1;
      for (let d = lat - 40; d <= lat + 40; d++) {
        let a = 0, c = 0; for (let i = st - sr / 2; i < st; i++) { a += y[i] * x[i - d]; c += y[i] * y[i]; }
        if (a / Math.sqrt(c) > bv) { bv = a / Math.sqrt(c); best = d - lat; }
      }
      const a0 = tone(y, sr, 220, Math.round(0.6 * sr), 8192), a3 = tone(y, sr, 220 * Math.pow(2, 4 / 12), Math.round(0.6 * sr), 8192);
      check('alta qualidade antes de carregar: PSOLA com o mesmo atraso', !hasHq && Math.abs(best) <= 24 && a3 > 0.3 * a0, `desvio ${best} amostras, terça ${(a3 / a0).toFixed(2)}`);
    }
    {
      // desempenho: coral de 4 vozes + Formant + oitava
      const x = synthVoice(sr, 5, (t) => 160 + 50 * Math.sin(t * 2));
      const { proc } = await createAutotuneHQ(sr, { allowed: ALL, harm: 100, harmMode: 2, formant: 3, octave: 50 });
      const t0 = process.hrtime.bigint();
      run(proc, x);
      const secs = Number(process.hrtime.bigint() - t0) / 1e9;
      check('alta qualidade em tempo real (pior caso)', secs / 5 < 0.4, `${(100 * secs / 5).toFixed(1)}% de um núcleo`);
    }
  }
}

// 12) Reverb algorítmico da cadeia de efeitos (substituiu a convolução com ruído)
function reverbTests() {
  // resposta do reverb a um impulso (ou a `sig`), em estéreo
  const rv = (sr, size, damp, secs, sig) => {
    const { registry } = loadProcessors(sr);
    const P = new registry['reverb-processor']();
    const N = Math.ceil(secs * sr / 128) * 128, L = new Float32Array(N), R = new Float32Array(N);
    const oL = new Float32Array(128), oR = new Float32Array(128), x = new Float32Array(128);
    for (let i = 0; i < N; i += 128) {
      x.fill(0);
      if (sig) { for (let k = 0; k < 128; k++) x[k] = i + k < sig.length ? sig[i + k] : 0; } else if (i === 0) x[0] = 1;
      const pr = typeof size === 'function' ? size(i / sr) : { size: [size], damp: [damp] };
      P.process([[x, x]], [[oL, oR]], pr);
      L.set(oL, i); R.set(oR, i);
    }
    return { L, R, P };
  };
  // tempo de queda pela integral de Schroeder (de -5 a -25 dB, extrapolado para 60 dB)
  const rt = (h, sr) => {
    const e = new Float64Array(h.length); let acc = 0;
    for (let i = h.length - 1; i >= 0; i--) { acc += h[i] * h[i]; e[i] = acc; }
    let a = -1;
    for (let i = 0; i < h.length; i++) { const d = 10 * Math.log10(e[i] / e[0]); if (a < 0 && d <= -5) a = i; if (d <= -25) return 3 * (i - a) / sr; }
    return NaN;
  };
  const lowp = (h, sr, f) => { const a = Math.exp(-2 * Math.PI * f / sr); let z = 0; return h.map((v) => (z = (1 - a) * v + a * z)); };
  const highp = (h, sr, f) => { const lo = lowp(h, sr, f); return h.map((v, i) => v - lo[i]); };
  const energy = (h) => { let e = 0; for (const v of h) e += v * v; return e; };
  for (const sr of [44100, 48000]) {
    console.log(`\n=== reverb, sampleRate ${sr} ===`);
    for (const [T, d] of [[0.5, 50], [1.2, 50], [3.5, 70], [6, 30]]) {
      const { L, R } = rv(sr, T, d, T * 2.2 + 0.5);
      const tl = rt(lowp(L, sr, 500), sr);
      check(`reverb ${T} s: os graves caem 60 dB em ~${T} s`, Math.abs(tl / T - 1) < 0.15, `${tl.toFixed(2)} s`);
      // mesma energia da convolução antiga (normalizada como no Chrome: 2·(0,00125·44100)²/sr por segundo)
      const ratio = (energy(L) + energy(R)) / (2 * Math.pow(0.00125 * 44100, 2) / sr * T);
      const dB = 10 * Math.log10(ratio);
      check(`reverb ${T} s: volume parecido com o da convolução antiga`, dB > -4.5 && dB < 0.5, `${dB.toFixed(2)} dB (com voz é corrigido para ~0 dB)`);
      let c = 0, a = 0, b = 0; const s0 = Math.round(0.1 * sr);
      for (let i = s0; i < s0 + sr * 0.5; i++) { c += L[i] * R[i]; a += L[i] * L[i]; b += R[i] * R[i]; }
      check(`reverb ${T} s: esquerda e direita diferentes (estéreo)`, Math.abs(c / Math.sqrt(a * b)) < 0.3, (c / Math.sqrt(a * b)).toFixed(3));
    }
    {
      // escurecer: com 100% os agudos morrem bem antes; com 0% quase junto com os graves
      const d0 = rv(sr, 2, 0, 5).L, d1 = rv(sr, 2, 100, 5).L;
      const h0 = rt(highp(d0, sr, 4000), sr), h1 = rt(highp(d1, sr, 4000), sr);
      check('reverb: escurecer encurta a cauda dos agudos', h1 < 0.75 * h0 && h0 > 1.5, `agudos ${h0.toFixed(2)} s -> ${h1.toFixed(2)} s`);
    }
    {
      // a cauda some e depois o processador para de gastar (saída zerada)
      const x = synthVoice(sr, 0.5, () => 220);
      const { L, P } = rv(sr, 1, 50, 3, x);
      let fin = true; for (const v of L) if (!isFinite(v)) fin = false;
      const tail = rms(L, Math.round(2.6 * sr), Math.round(0.2 * sr)), body = rms(L, Math.round(0.3 * sr), Math.round(0.2 * sr));
      check('reverb: cauda some e o processador descansa', fin && body > 0.005 && tail === 0 && P.quiet > 0, `meio ${body.toFixed(4)}, fim ${tail}`);
    }
    {
      // mexer no tamanho e no escurecer com som passando: sem NaN nem estouro
      const x = synthVoice(sr, 3, () => 180);
      const { L, R } = rv(sr, (t) => ({ size: [0.3 + 7 * (0.5 + 0.5 * Math.sin(t * 5))], damp: [50 + 50 * Math.sin(t * 3)] }), 0, 3, x);
      let ok = true, pk = 0;
      for (let i = 0; i < L.length; i++) { if (!isFinite(L[i]) || !isFinite(R[i])) ok = false; pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); }
      check('reverb: mexer nos controles com som passando', ok && pk < 1, `pico ${pk.toFixed(3)}`);
    }
    {
      const x = synthVoice(sr, 10, (t) => 150 + 60 * Math.sin(t));
      const t0 = process.hrtime.bigint();
      rv(sr, 8, 50, 10, x);
      const secs = Number(process.hrtime.bigint() - t0) / 1e9;
      check('reverb em tempo real', secs / 10 < 0.08, `${(100 * secs / 10).toFixed(1)}% de um núcleo`);
    }
  }
}

function cleanTests() {
  // noise gate e de-esser (clean-processor), em estéreo
  const run2 = (sr, x, gate, deess) => {
    const { registry } = loadProcessors(sr);
    const P = new registry['clean-processor']();
    const N = Math.floor(x.length / 128) * 128, L = new Float32Array(N), R = new Float32Array(N);
    const oL = new Float32Array(128), oR = new Float32Array(128);
    for (let i = 0; i < N; i += 128) {
      const a = x.subarray(i, i + 128), b = Float32Array.from(a);
      const pr = { gate: [typeof gate === 'function' ? gate(i / sr) : gate], deess: [typeof deess === 'function' ? deess(i / sr) : deess] };
      P.process([[a, b]], [[oL, oR]], pr);
      L.set(oL, i); R.set(oR, i);
    }
    return { L, R, P };
  };
  let seed = 99;
  const noise = (n, amp) => { const y = new Float32Array(n); for (let i = 0; i < n; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; y[i] = amp * (seed / 0x7fffffff * 2 - 1); } return y; };
  // "S": ruído acima de ~5 kHz (passa-altas de 4ª ordem feito com diferenças)
  const hiss = (n, amp) => { let y = noise(n, 1); for (let k = 0; k < 4; k++) { const z = new Float32Array(n); for (let i = 1; i < n; i++) z[i] = (y[i] - y[i - 1]) * 0.5; y = z; } const r = rms(y, 0, n); return y.map((v) => v * amp / r); };
  const db = (a, b) => 20 * Math.log10(a / b);
  for (const sr of [44100, 48000]) {
    console.log(`\n=== noise gate e de-esser, sampleRate ${sr} ===`);
    const n = 3 * sr, voice = synthVoice(sr, 3, () => 200);
    const vr = rms(voice, 0, n);
    const bg = noise(n, 0.002);                     // ruído de fundo ~ −57 dBFS RMS
    const x = new Float32Array(n);
    const fade = Math.round(0.02 * sr);
    for (let i = 0; i < n; i++) x[i] = bg[i] + (i >= sr && i < 2 * sr ? voice[i] * 0.25 / vr * Math.min(1, (2 * sr - i) / fade) : 0);
    {
      const { L, R } = run2(sr, x, -80, 0);
      let same = true; for (let i = 0; i < L.length; i++) if (L[i] !== x[i] || R[i] !== x[i]) { same = false; break; }
      check('gate e de-esser desligados: a voz passa intacta', same);
    }
    {
      const { L } = run2(sr, x, -40, 0);
      const quiet = db(rms(L, Math.round(0.3 * sr), Math.round(0.6 * sr)), rms(x, Math.round(0.3 * sr), Math.round(0.6 * sr)));
      const after = db(rms(L, Math.round(2.4 * sr), Math.round(0.5 * sr)), rms(x, Math.round(2.4 * sr), Math.round(0.5 * sr)));
      const sing = db(rms(L, Math.round(1.05 * sr), Math.round(0.9 * sr)), rms(x, Math.round(1.05 * sr), Math.round(0.9 * sr)));
      check('gate: corta o ruído antes e depois da frase', quiet < -50 && after < -50, `${quiet.toFixed(1)} dB / ${after.toFixed(1)} dB`);
      check('gate: a voz passa com o mesmo volume', Math.abs(sing) < 0.2, `${sing.toFixed(2)} dB`);
      // o começo da frase não pode sumir: abre em ~1 ms
      const on = rms(L, sr + Math.round(0.002 * sr), Math.round(0.01 * sr)) / rms(x, sr + Math.round(0.002 * sr), Math.round(0.01 * sr));
      check('gate: abre rápido no começo da frase', on > 0.9, `${(100 * on).toFixed(0)}% nos primeiros 10 ms`);
      // fecha sem estalo: o maior salto de uma amostra para a outra no fim da frase é pequeno
      let jump = 0, jx = 0;
      for (let i = 2 * sr - fade; i < 2.3 * sr; i++) { jump = Math.max(jump, Math.abs(L[i] - L[i - 1])); jx = Math.max(jx, Math.abs(x[i] - x[i - 1])); }
      check('gate: fecha sem estalo', jump <= jx * 1.001, `${jump.toFixed(4)} (sem gate ${jx.toFixed(4)})`);
    }
    {
      // de-esser: "S" alto entre vogais
      const s = hiss(n, 0.15), v = voice.map((a) => a * 0.15 / vr);
      const y = new Float32Array(n);
      for (let i = 0; i < n; i++) y[i] = i >= sr && i < 1.4 * sr ? s[i] : v[i];
      const res = (amt) => run2(sr, y, -80, amt).L;
      const sOf = (o) => db(rms(o, Math.round(1.05 * sr), Math.round(0.3 * sr)), rms(y, Math.round(1.05 * sr), Math.round(0.3 * sr)));
      const vOf = (o) => db(rms(o, Math.round(2 * sr), Math.round(0.8 * sr)), rms(y, Math.round(2 * sr), Math.round(0.8 * sr)));
      const a50 = res(50), a100 = res(100);
      check('de-esser: abaixa o "S"', sOf(a50) < -4 && sOf(a100) < -9, `50%: ${sOf(a50).toFixed(1)} dB, 100%: ${sOf(a100).toFixed(1)} dB`);
      check('de-esser: não mexe nas vogais', Math.abs(vOf(a100)) < 0.1, `${vOf(a100).toFixed(3)} dB`);
      let ok = true; for (const v2 of a100) if (!isFinite(v2)) ok = false;
      check('de-esser: sem NaN', ok);
    }
    {
      // mexer nos controles com som passando
      const { L } = run2(sr, x, (t) => -80 + 60 * (0.5 + 0.5 * Math.sin(t * 7)), (t) => 50 + 50 * Math.sin(t * 5));
      let ok = true, pk = 0; for (const v of L) { if (!isFinite(v)) ok = false; pk = Math.max(pk, Math.abs(v)); }
      check('gate/de-esser: mexer nos controles com som passando', ok && pk < 1, pk.toFixed(3));
    }
    {
      const big = synthVoice(sr, 10, (t) => 150 + 60 * Math.sin(t));
      const t0 = process.hrtime.bigint();
      run2(sr, big, -40, 60);
      const secs = Number(process.hrtime.bigint() - t0) / 1e9;
      check('gate e de-esser em tempo real', secs / 10 < 0.03, `${(100 * secs / 10).toFixed(1)}% de um núcleo`);
    }
  }
}

function vibratoTests() {
  for (const sr of [44100, 48000]) {
    console.log(`\n=== vibrato criado, sampleRate ${sr} ===`);
    const f = midiToHz(57);
    const x = synthVoice(sr, 2.2, () => f * Math.pow(2, 20 / 1200), { noise: 0.002 });   // A3 cantado 20 cents acima, reto
    const curve = (params) => {
      const { proc, messages } = createAutotune(sr, Object.assign({ retune: 0, humanize: 0, mix: 100, allowed: ALL }, params));
      const y = run(proc, x);
      const lat = messages.find((m) => m.type === 'ready').latency / sr;
      const out = [];
      for (let t = 0.06; t < 2.1 - lat; t += 0.01) out.push([t, cents(measurePitch(y, sr, Math.round((t + lat) * sr), Math.round(0.02 * sr), f).f, f)]);
      return out;
    };
    {
      const c = curve({ vibDepth: 50, vibRate: 5, vibDelay: 300 });
      const early = c.filter(([t]) => t < 0.25).map(([, v]) => Math.abs(v));
      check('vibrato: espera o atraso antes de começar', Math.max(...early) < 6, `${Math.max(...early).toFixed(1)} cents antes de 0,25 s`);
      const late = c.filter(([t]) => t > 0.8 && t < 1.9).map(([, v]) => v);
      const hi = Math.max(...late), lo = Math.min(...late);
      check('vibrato: profundidade de ±50 cents', hi > 40 && hi < 60 && lo < -40 && lo > -60, `${lo.toFixed(1)} .. +${hi.toFixed(1)} cents`);
      let zc = 0; for (let i = 1; i < late.length; i++) if ((late[i - 1] < 0) !== (late[i] < 0)) zc++;
      const hz = zc / 2 / 1.1;
      check('vibrato: velocidade de 5 Hz', Math.abs(hz - 5) < 0.6, `${hz.toFixed(2)} Hz`);
      const mean = late.reduce((a, b) => a + b, 0) / late.length;
      check('vibrato: oscila em volta da nota certa', Math.abs(mean) < 5, `média ${mean.toFixed(1)} cents`);
    }
    {
      const c = curve({ vibDepth: 0, vibRate: 5, vibDelay: 0 });
      const all = c.filter(([t]) => t > 0.3).map(([, v]) => Math.abs(v));
      check('vibrato desligado: nota reta', Math.max(...all) < 6, `${Math.max(...all).toFixed(1)} cents`);
    }
    {
      // nota nova: o vibrato some sem salto e volta depois do atraso
      const y2 = synthVoice(sr, 2, (t) => (t < 1 ? f : midiToHz(60)), { noise: 0.002 });
      const { proc, messages } = createAutotune(sr, { retune: 0, humanize: 0, mix: 100, allowed: ALL, vibDepth: 60, vibRate: 6, vibDelay: 200 });
      const z = run(proc, y2);
      const lat = messages.find((m) => m.type === 'ready').latency / sr;
      const ref = midiToHz(60);
      let mx = 0;
      for (let t = 1.12; t < 1.18; t += 0.01) mx = Math.max(mx, Math.abs(cents(measurePitch(z, sr, Math.round((t + lat) * sr), Math.round(0.02 * sr), ref).f, ref)));
      let ok = true; for (const v of z) if (!isFinite(v)) ok = false;
      check('vibrato: recomeça em cada nota nova', ok && mx < 15, `${mx.toFixed(1)} cents logo depois da troca`);
    }
  }
}

function editTests() {
  for (const sr of [44100, 48000]) {
    console.log(`\n=== notas editadas no gráfico, sampleRate ${sr} ===`);
    const fA = midiToHz(57), fC = midiToHz(60);
    const x = synthVoice(sr, 1.8, () => fA * Math.pow(2, 15 / 1200), { noise: 0.002 });   // A3 15 cents acima
    for (const flex of [0, 100]) {
      const { proc, messages } = createAutotune(sr, { retune: 0, humanize: 0, mix: 100, flex, allowed: ALL }, undefined,
        { eseq: { edits: [{ t0: 0.6, t1: 1.1, to: 60 }], start: 0, pos0: 0 } });
      const y = run(proc, x);
      const lat = messages.find((m) => m.type === 'ready').latency;
      const at = (t, f) => cents(measurePitch(y, sr, Math.round(t * sr) + lat, Math.round(0.03 * sr), f).f, f);
      const before = at(0.4, fA), during = at(0.85, fC), after = at(1.45, fA);
      check(`nota arrastada vai para a nota nova só no trecho editado${flex ? ' (com Flex-Tune)' : ''}`,
        // com Flex-Tune 100% a nota cantada (15 cents acima) fica como foi, mas a editada vai para C4
        Math.abs(before - (flex ? 15 : 0)) < 6 && Math.abs(during) < 6 && Math.abs(after - (flex ? 15 : 0)) < 6,
        `antes ${before.toFixed(1)}c (A3), no trecho ${during.toFixed(1)}c (C4), depois ${after.toFixed(1)}c (A3)`);
      const pm = messages.filter((m) => m.type === 'pitch' && m.voiced);
      const autoOk = pm.every((m) => m.auto === 57);
      const ed = pm.filter((m) => m.c / sr > 0.65 && m.c / sr < 1.05);
      check(`relata a nota da escala e a editada${flex ? ' (com Flex-Tune)' : ''}`, autoOk && ed.length > 5 && ed.every((m) => m.target === 60));
    }
    {
      // o trecho editado acompanha a posição do arquivo (tocar a partir do meio)
      const { proc, messages } = createAutotune(sr, { retune: 0, humanize: 0, mix: 100, allowed: ALL }, undefined,
        { eseq: { edits: [{ t0: 10.6, t1: 11.1, to: 60 }], start: 0, pos0: 10 } });
      const y = run(proc, x);
      const lat = messages.find((m) => m.type === 'ready').latency;
      const during = cents(measurePitch(y, sr, Math.round(0.85 * sr) + lat, Math.round(0.03 * sr), fC).f, fC);
      check('edição segue a posição de onde o arquivo começou a tocar', Math.abs(during) < 6, `${during.toFixed(1)} cents`);
    }
  }
}

// ------------------------------------------------------------------ tom automático
function keyTests() {
  console.log('\n== tom automático');
  const M = require('../js/music.js');
  const hop = 512 / 44100;
  // melodia que usa as 7 notas, com repouso na tônica; cada nota desafinada e com escorregão
  const tune = [0, 2, 4, 5, 4, 2, 0, 7, 9, 7, 5, 4, 11, 12, 7, 4, 2, 0];
  const curve = (root) => {
    const out = [];
    tune.forEach((n, k) => {
      const len = k % 5 === 0 ? 60 : 25, det = ((k * 7) % 5 - 2) * 0.12;
      for (let i = 0; i < len; i++) out.push(root + n + det - 1.5 * Math.exp(-i * hop / 0.05) + 0.3 * Math.sin(i * 0.38));
      for (let i = 0; i < 4; i++) out.push(NaN);
    });
    return out;
  };
  let ok = 0;
  for (let k = 0; k < 12; k++) {
    const r = M.rankKeys(M.voiceHist(curve(48 + k), hop).hist)[0];
    if (M.sameNotes(r.key, r.mode, k, 'major')) ok++;
  }
  check('voz desafinada: acha as notas certas nos 12 tons', ok === 12, `${ok}/12`);
  check('relativos usam as mesmas notas', M.sameNotes(9, 'minor', 0, 'major') && !M.sameNotes(9, 'minor', 7, 'major'));
  check('a lista tem 12 opções, todas diferentes', (() => { const r = M.rankKeys(M.voiceHist(curve(50), hop).hist); return r.length === 12 && new Set(r.map((q) => M.scaleNotes(q.key, q.mode).join())).size === 12; })());
  check('sem voz não inventa tom', M.rankKeys(M.voiceHist([NaN, NaN], hop).hist).length === 0);
  const sr = 44100, n = sr * 8;
  let seed = 3;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  const drums = (x) => { for (let k = 0; k < 32; k++) { const o = Math.round(k * 0.25 * sr); for (let j = 0; j < sr * 0.2 && o + j < n; j++) { const t = j / sr; x[o + j] += (k % 4 === 2 ? 0.35 * Math.exp(-t * 22) : 0.08 * Math.exp(-t * 90)) * rnd(); } } return x; };
  ok = 0;
  for (let k = 0; k < 12; k++) {
    // I, IV, V, vi com baixo e bateria
    const x = drums(new Float32Array(n));
    [[0, 4, 7], [5, 9, 12], [7, 11, 14], [9, 12, 16]].forEach((ch, q) => ch.concat(ch[0] - 12).forEach((m) => {
      const f = 440 * Math.pow(2, (48 + k + m - 69) / 12);
      for (let i = 0; i < sr * 2; i++) { const t = i / sr; for (let h = 1; h < 6; h++) x[q * sr * 2 + i] += 0.08 * Math.sin(2 * Math.PI * f * h * t) / h; }
    }));
    const r = M.detectBeatKey(x, sr);
    if (r && M.sameNotes(r[0].key, r[0].mode, k, 'major')) ok++;
  }
  check('beat com acordes e bateria: acha o tom nos 12 tons', ok === 12, `${ok}/12`);
  check('só bateria: não diz tom nenhum', M.detectBeatKey(drums(new Float32Array(n)), sr) === null);
  {
    const x = drums(new Float32Array(n));
    for (let k = 0; k < 16; k++) { const o = k * 0.5 * sr; for (let j = 0; j < sr * 0.45; j++) { const t = j / sr; x[o + j] += 0.7 * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-t * 30)) * t) * Math.exp(-t * 5); } }
    check('bateria com bumbo de nota definida: não diz tom nenhum', M.detectBeatKey(x, sr) === null);
  }
  check('silêncio: não diz tom nenhum', M.detectBeatKey(new Float32Array(n), sr) === null);
}

keyTests();
reverbTests();
editTests();
vibratoTests();
cleanTests();
hqTests().then(() => {
  console.log(`\n${passes} ok, ${failures} falhas`);
  process.exit(failures ? 1 : 0);
}, (e) => { console.error(e); process.exit(1); });
