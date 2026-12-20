/*
 * Código DSP que roda dentro do AudioWorklet (thread de áudio).
 *
 * Tudo fica dentro de uma única função para que o app.js consiga transformar
 * o código em texto (fn.toString()) e carregá-lo como Blob. Assim o app funciona
 * até abrindo o index.html direto do disco (file://), sem servidor.
 *
 * Processadores registrados:
 *   - 'autotune-processor': detecção de pitch (YIN) + correção/pitch shift (PSOLA)
 *   - 'recorder-processor': captura a saída final para exportar WAV
 *   - 'clean-processor': noise gate e de-esser da cadeia de efeitos
 *   - 'moog-processor': synth estilo Minimoog tocado pelo teclado (e a faixa gravada)
 *   - 'music-processor' e 'music-master': efeitos da seção Música (música inteira, estéreo)
 */
function autotuneWorkletSource() {
  'use strict';

  // Com o coro, o total fica com a mesma potência da voz sozinha (as vozes somam
  // ~0,64·harm² da potência da principal) e um limitador suave segura os picos
  // de quando os pulsos de várias vozes coincidem.
  function harmLimit(wet, harm, hNorm) {
    if (harm <= 0) return wet;
    wet *= hNorm;
    const aw = Math.abs(wet);
    if (aw > 0.8) wet = (wet < 0 ? -1 : 1) * (0.8 + 0.2 * Math.tanh((aw - 0.8) / 0.2));
    return wet;
  }

  // graus da escala de cada modo do coro (terça; acorde; coral)
  // (o modo 4, Instant Crush, não usa graus fixos: as 4 vozes saem de icNote)
  const HARM_MODES = [[2], [2, 4], [-7, -3, 2, 4], [], [0, 0, 0, 0]];
  // Instant Crush: acorde do refrão para cada nota da melodia, em semitons acima da
  // tônica menor (Si♭ na música): Sol♭, Lá♭, Si♭m e Mi♭m. Medido num arranjo a cappella
  // do refrão (melodia F#3 -> Mi♭m, Dó4 -> Lá♭, Ré♭4 -> Si♭m, Si♭3 -> Sol♭).
  const IC_CHORD = [8, 8, 10, 0, 0, 5, 5, 0, 5, 5, 10, 10];
  const IC_MINOR = [0, 2, 3, 5, 7, 8, 10];
  const IC_HOLD = 0.1; // s que a nova nota precisa durar para o acorde trocar
  const YIN_THRESHOLD = 0.3;   // limiar do YIN (0.3: aceita voz rouca/soprosa de verdade)
  const NOTE_HYSTERESIS = 0.1; // semitons: evita a nota-alvo ficar pulando na fronteira
  const GATE_DB = -55;         // abaixo disso consideramos silêncio
  const HANG_BLOCKS = 5;       // blocos que seguramos o "vozeado" após perder o pitch
  const ONSET_GAP = 0.04;      // s de silêncio/consoante para considerar uma nova frase

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function makeBiquad(type, fs, fc, Q) {
    const w0 = 2 * Math.PI * fc / fs;
    const cs = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * Q);
    let b0, b1, b2;
    if (type === 'lowpass') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; }
    else { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; }
    const a0 = 1 + alpha;
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cs) / a0, a2: (1 - alpha) / a0, z1: 0, z2: 0 };
  }

  function runBiquad(f, x) {
    const y = f.b0 * x + f.z1;
    f.z1 = f.b1 * x - f.a1 * y + f.z2;
    f.z2 = f.b2 * x - f.a2 * y;
    return y;
  }

  function median(arr) {
    const n = arr.length;
    if (n === 0) return 0;
    if (n < 3) return arr[n - 1];
    const a = arr[n - 3], b = arr[n - 2], c = arr[n - 1];
    return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  }

  // ================================================================ synth (estilo Minimoog)
  // Uma voz monofônica: 3 osciladores + ruído -> mixer (com saturação) -> filtro
  // ladder de 4 polos (24 dB/oitava, com ressonância que chega a auto-oscilar)
  // -> amplificador. Dois envelopes ADSR (filtro e volume), LFO e glide.
  // A mesma voz é usada pelo synth que segue a voz cantada (dentro do autotune)
  // e pelo synth tocado no teclado (moog-processor).
  const SY_WAVES = 6; // 0 triângulo, 1 tri-serra, 2 serra, 3 quadrada, 4 pulso largo, 5 pulso estreito
  const SY_CTRL = 16; // amostras entre atualizações de filtro/LFO/afinação
  const SY_REF_RMS = 0.15; // nível médio típico da voz do synth (som padrão, nota sustentada)

  function polyBlep(t, dt) {
    if (t < dt) { t /= dt; return t + t - t * t - 1; }
    if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
    return 0;
  }

  // largura do pulso de cada forma (quadrada, pulso largo, pulso estreito)
  const SY_PW = [0.5, 0.5, 0.5, 0.5, 0.3, 0.1];
  const SY_UNI = 5;   // vozes de unison por oscilador (no máximo)
  const SY_POLY = 6;  // vozes do modo polifônico

  // Dobra da onda (como o "Bend +/-" do Serum): entorta a fase sem mudar a nota.
  // Cada metade do ciclo vira uma curva de potência com expoente p = 3^b (b = −1..1):
  // b > 0 espreme o começo e o fim do ciclo e estica o meio, b < 0 faz o contrário.
  // Os saltos da serra continuam no mesmo lugar (t = 0), então o polyBLEP usa a fase reta;
  // nos pulsos, entortar a fase só muda onde cai a borda do meio (a largura).
  function bendPh(t, p) { return t < 0.5 ? 0.5 * Math.pow(2 * t, p) : 1 - 0.5 * Math.pow(2 - 2 * t, p); }
  function oscBent(w, t, dt, pw, b) {
    const p = Math.pow(3, b);
    if (w >= 3) return oscSample(w, t, dt, bendPh(pw, 1 / p));
    const tb = bendPh(t, p);
    const tri = 1 - 4 * Math.abs(tb - 0.5);
    if (w === 0) return tri;
    const saw = 2 * tb - 1 - polyBlep(t, dt);
    return w === 2 ? saw : 0.5 * (tri + saw);
  }

  // pw: largura do pulso (só para as formas 3..5, que podem ter PWM)
  function oscSample(w, t, dt, pw) {
    switch (w) {
      case 0: return 1 - 4 * Math.abs(t - 0.5);
      case 1: { const tri = 1 - 4 * Math.abs(t - 0.5); const saw = 2 * t - 1 - polyBlep(t, dt); return 0.5 * (tri + saw); }
      case 2: return 2 * t - 1 - polyBlep(t, dt);
      default: {
        let t2 = t + 1 - pw; if (t2 >= 1) t2 -= 1;
        return (t < pw ? 1 : -1) + polyBlep(t, dt) - polyBlep(t2, dt) - (2 * pw - 1);
      }
    }
  }

  // Prateleira (shelf) RBJ com inclinação S = 1: `high` = agudo, senão grave. Devolve b0,b1,b2,a1,a2 (a0 = 1).
  function shelfCoefs(high, f0, dB, sr) {
    const A = Math.pow(10, dB / 40), w = 2 * Math.PI * f0 / sr, cs = Math.cos(w);
    const al = Math.sin(w) / 2 * Math.SQRT2, sq = 2 * Math.sqrt(A) * al;
    const sg = high ? 1 : -1;
    const b0 = A * ((A + 1) + sg * (A - 1) * cs + sq);
    const b1 = -2 * sg * A * ((A - 1) + sg * (A + 1) * cs);
    const b2 = A * ((A + 1) + sg * (A - 1) * cs - sq);
    const a0 = (A + 1) - sg * (A - 1) * cs + sq;
    const a1 = 2 * sg * ((A - 1) - sg * (A + 1) * cs);
    const a2 = (A + 1) - sg * (A - 1) * cs - sq;
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  }

  // coeficiente de um passo exponencial que cobre ~95% do caminho em `ms`
  function envCoef(ms, sr) { return 1 - Math.exp(-3 / (Math.max(1, ms) * 0.001 * sr)); }

  class MoogVoice {
    constructor(sr) {
      this.sr = sr;
      this.ph = new Float64Array(3 * SY_UNI);   // fase de cada oscilador x voz de unison
      this.s = new Float64Array(4);       // estados do ladder
      this.ic1 = 0; this.ic2 = 0;         // estados do filtro de 12 dB (SVF)
      this.sa1 = 1; this.sa2 = 0; this.sa3 = 0; // coeficientes do SVF
      this.midi = 60; this.target = 60;
      this.gate = false;
      this.aEnv = 0; this.aStage = 0;     // 0 parado, 1 ataque, 2 queda/sustentação, 3 soltura
      this.fEnv = 0; this.fStage = 0;
      this.lfoPh = 0; this.lfoVal = 0; this.shVal = 0;
      this.seed = 22222;
      this.pk = [0, 0, 0];
      this.ctr = 0;
      this.G = 0.5; this.g1 = 1.5; this.k = 0; this.comp = 1;
      this.dt = new Float64Array(3 * SY_UNI);
      this.pw = new Float64Array(3);
      this.pEnv = 0;                      // envelope de afinação (1 no ataque, cai até 0)
      this.pRel = 0;                      // queda no fim da nota (0 tocando, vai a 1 depois de soltar)
      this.bend = 0; this.bendT = 0;      // pitch bend em semitons (atual e pedido)
      this.anaR = new Float64Array(3 * SY_UNI); // sorteio do "Analógico" por oscilador e voz (−1..1)
      this.note = -1;                     // nota pedida (para o modo polifônico)
      this.age = 0;
      this.setPatch({});
      // unison: fases espalhadas (todas juntas soariam como uma só no começo)
      for (let i = 0; i < this.ph.length; i++) this.ph[i] = (i % SY_UNI) === 0 ? 0 : ((i * 0.618034) % 1);
    }

    setPatch(q) {
      const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
      const P = this.P || {};
      const g = (k, d, lo, hi) => clamp(num(q[k], num(P[k], d)), lo, hi);
      const n = {};
      for (let i = 1; i <= 3; i++) {
        n['w' + i] = Math.round(g('w' + i, 2, 0, SY_WAVES - 1));
        n['oc' + i] = Math.round(g('oc' + i, i === 3 ? -1 : 0, -2, 2));
        n['st' + i] = g('st' + i, 0, -12, 12);
        n['fn' + i] = g('fn' + i, i === 2 ? 7 : 0, -50, 50);
        n['lv' + i] = g('lv' + i, i === 3 ? 0 : 80, 0, 100);
        n['bn' + i] = g('bn' + i, 0, -100, 100);
      }
      n.nz = g('nz', 0, 0, 100); n.nzc = Math.round(g('nzc', 0, 0, 1));
      n.cut = g('cut', 1200, 20, 20000); n.res = g('res', 30, 0, 100);
      n.fsl = Math.round(g('fsl', 0, 0, 1)); // inclinação: 0 = 24 dB (ladder), 1 = 12 dB (SVF)
      n.env = g('env', 50, 0, 100); n.kbd = g('kbd', 50, 0, 100); n.drv = g('drv', 20, 0, 100);
      n.fa = g('fa', 5, 0, 5000); n.fd = g('fd', 400, 0, 5000); n.fs = g('fs', 30, 0, 100); n.fr = g('fr', 300, 0, 5000);
      n.aa = g('aa', 5, 0, 5000); n.ad = g('ad', 300, 0, 5000); n.as = g('as', 80, 0, 100); n.ar = g('ar', 250, 0, 5000);
      n.lfr = g('lfr', 5, 0.1, 20); n.lfw = Math.round(g('lfw', 0, 0, 2));
      n.lfp = g('lfp', 0, 0, 100); n.lff = g('lff', 0, 0, 100);
      n.glide = g('glide', 0, 0, 2000);
      n.uni = Math.round(g('uni', 1, 1, SY_UNI)); n.uds = g('uds', 15, 0, 50);
      n.pe = g('pe', 0, -24, 24); n.pd = g('pd', 60, 1, 5000);
      n.lpw = g('lpw', 0, 0, 100);
      n.pr = g('pr', 0, -24, 24); n.prd = g('prd', 76, 1, 5000);
      n.ana = g('ana', 0, 0, 100);
      this.P = n;
      const sr = this.sr;
      this.cFA = envCoef(n.fa, sr) * 1.6 / 3; // ataque mira 1,25 (como no analógico): ~ln5 constantes de tempo
      this.cAA = envCoef(n.aa, sr) * 1.6 / 3;
      this.cFD = envCoef(n.fd, sr); this.cFR = envCoef(n.fr, sr);
      this.cAD = envCoef(n.ad, sr); this.cAR = envCoef(n.ar, sr);
      this.cGl = n.glide > 0 ? envCoef(n.glide, sr / SY_CTRL) : 1;
      this.cPE = envCoef(n.pd, sr / SY_CTRL);
      this.cPR = envCoef(n.prd, sr / SY_CTRL);
      this.cBd = envCoef(25, sr / SY_CTRL); // o bend segue o controle em ~25 ms (sem degraus)
      this.uGain = 1 / Math.sqrt(n.uni);
      this.ctr = 0;
    }

    /** Liga uma nota. retrig = false faz legato (envelopes continuam, só muda a nota). */
    noteOn(note, retrig) {
      const sounding = this.gate || this.aEnv > 1e-3;
      this.target = note;
      if (!sounding || this.P.glide <= 0) this.midi = note;
      if (!this.gate || retrig) {
        this.aStage = 1; this.fStage = 1; this.pEnv = 1;
        // "Analógico": cada oscilador (e cada voz do unison) sai um pouco desafinado, diferente a cada nota
        for (let i = 0; i < this.anaR.length; i++) this.anaR[i] = this.rnd();
      }
      this.pRel = 0;
      this.gate = true;
      this.note = note;
      this.ctr = 0;
    }

    noteOff() {
      if (!this.gate) return;
      this.gate = false;
      this.aStage = 3; this.fStage = 3;
    }

    get active() { return this.gate || this.aEnv > 1e-5; }

    rnd() { this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff; return this.seed / 0x3fffffff - 1; }

    control() {
      const P = this.P, sr = this.sr;
      this.midi += this.cGl * (this.target - this.midi);
      // LFO
      const lfoInc = P.lfr * SY_CTRL / sr;
      this.lfoPh += lfoInc;
      if (this.lfoPh >= 1) { this.lfoPh -= 1; this.shVal = this.rnd(); }
      const lp = this.lfoPh;
      this.lfoVal = P.lfw === 0 ? 1 - 4 * Math.abs(lp - 0.5) : P.lfw === 1 ? (lp < 0.5 ? 1 : -1) : this.shVal;
      const vib = this.lfoVal * P.lfp * 0.02; // até ±2 semitons
      this.bend += this.cBd * (this.bendT - this.bend);
      if (!this.gate) this.pRel += this.cPR * (1 - this.pRel);
      const m = this.midi + vib + P.pe * this.pEnv + P.pr * this.pRel + this.bend;
      this.pEnv -= this.cPE * this.pEnv;
      const ana = P.ana * 0.15; // até ±15 cents
      const U = P.uni;
      for (let i = 0; i < 3; i++) {
        const o = i + 1;
        const f = 440 * Math.pow(2, (m + 12 * P['oc' + o] + P['st' + o] + P['fn' + o] / 100 - 69) / 12);
        // unison: vozes espalhadas por igual entre −uds e +uds cents
        for (let u = 0; u < U; u++) {
          const c = (U > 1 ? P.uds * (2 * u / (U - 1) - 1) : 0) + ana * this.anaR[i * SY_UNI + u];
          this.dt[i * SY_UNI + u] = Math.min(0.45, f * Math.pow(2, c / 1200) / sr);
        }
        // PWM: o LFO abre e fecha o pulso (só nas formas de pulso)
        const w = P['w' + o];
        this.pw[i] = w >= 3 ? clamp(SY_PW[w] + this.lfoVal * P.lpw * 0.004, 0.05, 0.95) : 0.5;
      }
      // filtro: corte * envelope (até +5 oitavas) * teclado * LFO (até ±2 oitavas)
      const oct = this.fEnv * P.env * 0.05 + (P.kbd / 100) * (this.midi - 60) / 12 + this.lfoVal * P.lff * 0.02;
      const fc = clamp(P.cut * Math.pow(2, oct), 20, 0.45 * sr);
      const g = Math.tan(Math.PI * fc / sr);
      this.G = g / (1 + g);
      this.g1 = 1 + g;
      this.k = 4.15 * P.res / 100;
      this.comp = 1 + 0.6 * this.k; // compensa a perda de grave do ladder com ressonância
      if (P.fsl === 1) {
        // SVF de 2 polos (Cytomic, TPT): amortecimento de √2 (sem ressonância) até ~0,03 (Q ≈ 30)
        const kd = Math.SQRT2 * (1 - 0.978 * P.res / 100);
        this.sa1 = 1 / (1 + g * (g + kd)); this.sa2 = g * this.sa1; this.sa3 = g * this.sa2;
      }
    }

    /** Soma a voz em out[off..off+len) com ganho `gain`. */
    render(out, len, gain, off) {
      const P = this.P, ph = this.ph, dt = this.dt, s = this.s, pwv = this.pw;
      const U = P.uni, ug = this.uGain;
      const lv1 = P.lv1 / 100 * ug, lv2 = P.lv2 / 100 * ug, lv3 = P.lv3 / 100 * ug, nz = P.nz / 100;
      const w1 = P.w1, w2 = P.w2, w3 = P.w3, pink = P.nzc === 1;
      const bw1 = P.bn1 / 100, bw2 = P.bn2 / 100, bw3 = P.bn3 / 100;
      const pre = 0.45 * (1 + 3 * P.drv / 100);
      const post = 1 / Math.tanh(Math.min(3, pre)) * 0.9;
      const fS = P.fs / 100, aS = P.as / 100;
      let aEnv = this.aEnv, fEnv = this.fEnv;
      let b0 = this.pk[0], b1 = this.pk[1], b2 = this.pk[2];
      const i0 = off || 0, end = i0 + len;
      for (let i = i0; i < end; i++) {
        if (this.ctr-- <= 0) { this.aEnv = aEnv; this.fEnv = fEnv; this.control(); this.ctr = SY_CTRL - 1; }
        // envelopes
        if (this.fStage === 1) { fEnv += this.cFA * (1.25 - fEnv); if (fEnv >= 1) { fEnv = 1; this.fStage = 2; } }
        else if (this.fStage === 2) fEnv += this.cFD * (fS - fEnv);
        else if (this.fStage === 3) fEnv += this.cFR * (0 - fEnv);
        if (this.aStage === 1) { aEnv += this.cAA * (1.25 - aEnv); if (aEnv >= 1) { aEnv = 1; this.aStage = 2; } }
        else if (this.aStage === 2) aEnv += this.cAD * (aS - aEnv);
        else if (this.aStage === 3) { aEnv += this.cAR * (0 - aEnv); if (aEnv < 1e-6) { aEnv = 0; this.aStage = 0; } }
        if (aEnv === 0 && this.aStage === 0) { continue; }
        // osciladores
        let x = 0;
        for (let u = 0; u < U; u++) {
          const a = u, b = SY_UNI + u, c = 2 * SY_UNI + u;
          if (lv1 > 0) x += lv1 * (bw1 === 0 ? oscSample(w1, ph[a], dt[a], pwv[0]) : oscBent(w1, ph[a], dt[a], pwv[0], bw1));
          if (lv2 > 0) x += lv2 * (bw2 === 0 ? oscSample(w2, ph[b], dt[b], pwv[1]) : oscBent(w2, ph[b], dt[b], pwv[1], bw2));
          if (lv3 > 0) x += lv3 * (bw3 === 0 ? oscSample(w3, ph[c], dt[c], pwv[2]) : oscBent(w3, ph[c], dt[c], pwv[2], bw3));
          ph[a] += dt[a]; if (ph[a] >= 1) ph[a] -= 1;
          ph[b] += dt[b]; if (ph[b] >= 1) ph[b] -= 1;
          ph[c] += dt[c]; if (ph[c] >= 1) ph[c] -= 1;
        }
        const wn = this.rnd();
        if (nz > 0) {
          if (pink) {
            b0 = 0.99765 * b0 + wn * 0.0990460; b1 = 0.96300 * b1 + wn * 0.2965164; b2 = 0.57000 * b2 + wn * 1.0526913;
            x += nz * (b0 + b1 + b2 + wn * 0.1848) * 0.25;
          } else x += nz * wn * 0.6;
        }
        if (P.fsl === 1) {
          // 12 dB/oitava: saturação na entrada e SVF passa-baixa (ressonância sem perder grave)
          const v0 = Math.tanh(x * pre + wn * 1e-5);
          const v3 = v0 - this.ic2;
          const v1 = this.sa1 * this.ic1 + this.sa2 * v3;
          const v2 = this.ic2 + this.sa2 * this.ic1 + this.sa3 * v3;
          this.ic1 = 2 * v1 - this.ic1; this.ic2 = 2 * v2 - this.ic2;
          out[i] += gain * v2 * post * aEnv * 0.5;
          continue;
        }
        // ladder (TPT, atraso zero) com saturação na entrada da realimentação
        const G = this.G, g1 = this.g1, k = this.k;
        const S = G * G * G * s[0] / g1 + G * G * s[1] / g1 + G * s[2] / g1 + s[3] / g1;
        const G4 = G * G * G * G;
        const xin = x * pre + wn * 1e-5;
        const y4 = (G4 * xin + S) / (1 + k * G4);
        let u = Math.tanh(xin - k * y4);
        for (let j = 0; j < 4; j++) {
          const v = (u - s[j]) * G;
          const y = v + s[j];
          s[j] = y + v;
          u = y;
        }
        out[i] += gain * u * post * this.comp * aEnv * 0.5;
      }
      // denormais
      for (let j = 0; j < 4; j++) if (Math.abs(s[j]) < 1e-20) s[j] = 0;
      if (Math.abs(this.ic1) < 1e-20) this.ic1 = 0;
      if (Math.abs(this.ic2) < 1e-20) this.ic2 = 0;
      this.aEnv = aEnv; this.fEnv = fEnv;
      this.pk[0] = b0; this.pk[1] = b1; this.pk[2] = b2;
    }
  }

  // Synth tocado pelo teclado (computador ou piano da tela) e faixa gravada.
  // Mensagens: patch, on/off (ao vivo), seq (toca a faixa a partir de um quadro), seqStop.
  // Modos: mono (como o Minimoog: a última tecla manda, com legato) ou polifônico
  // (até 6 notas), arpejador opcional e efeitos próprios (chorus, eco e reverb) em estéreo.
  const SY_COMB = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]; // Freeverb (a 44,1 kHz)
  const SY_ALLP = [556, 441, 341, 225];

  class MoogProcessor extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const sr = sampleRate;
      this.sr = sr;
      this.voices = [];
      for (let i = 0; i < SY_POLY; i++) this.voices.push(new MoogVoice(sr));
      this.vol = 0.8;
      this.bpm = 120;
      this.poly = 0; this.arp = 0; this.aro = 1; this.arb = 0.25;
      this.fx = { chm: 0, cho: 0, dly: 0, dlb: 0.5, dlf: 0, dlp: 0, rvb: 0, rvs: 50, eqg: 0, eqa: 0 };
      this.pbr = 2; this.bendV = 0;   // pitch bend: alcance (semitons) e posição (−1..1)
      // EQ: prateleira de grave (250 Hz) e de agudo (3 kHz), biquads RBJ
      this.eq = [{ c: null, z1: 0, z2: 0 }, { c: null, z1: 0, z2: 0 }];
      this.held = [];        // teclas ao vivo seguradas (na ordem em que foram apertadas)
      this.seq = null;
      this.frame = 0;
      this.ageC = 0;
      this.mono = new Float32Array(128);
      // arpejador
      this.ar = { run: false, pos: 0, idx: 0, note: -1, step: 1, seed: 12345 };
      // chorus (linha de atraso curta modulada)
      this.chBuf = new Float32Array(Math.ceil(0.03 * sr) + 4); this.chW = 0; this.chPh = 0;
      // eco (estéreo, até 2,5 s)
      this.dN = Math.ceil(2.5 * sr) + 2;
      this.dL = new Float32Array(this.dN); this.dR = new Float32Array(this.dN); this.dW = 0;
      this.dLpL = 0; this.dLpR = 0;
      // reverb (Freeverb: 8 filtros pente + 4 passa-tudo por lado)
      const sc = sr / 44100, mk = (n) => ({ b: new Float32Array(Math.max(8, Math.round(n * sc))), i: 0, f: 0 });
      this.rv = { cl: SY_COMB.map(mk), cr: SY_COMB.map((n) => mk(n + 23)), al: SY_ALLP.map(mk), ar: SY_ALLP.map((n) => mk(n + 23)) };
      this.quiet = 0;
      this.port.onmessage = (e) => this.onMessage(e.data);
      // renderização offline: o som e a faixa vêm no construtor
      const o = options && options.processorOptions;
      if (o && o.patch) this.onMessage({ type: 'patch', patch: o.patch });
      if (o && o.seq) this.onMessage(Object.assign({ type: 'seq' }, o.seq));
    }

    onMessage(d) {
      if (!d) return;
      if (d.type === 'patch' && d.patch) {
        const q = d.patch, num = (v, dflt, lo, hi) => (typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : dflt);
        for (const v of this.voices) v.setPatch(q);
        this.vol = num(q.keys, this.vol * 100, 0, 100) / 100;
        this.bpm = num(q.bpm, this.bpm, 30, 300);
        const poly = Math.round(num(q.poly, this.poly, 0, 1)), arp = Math.round(num(q.arp, this.arp, 0, 4));
        this.aro = Math.round(num(q.aro, this.aro, 1, 3));
        this.arb = num(q.arb, this.arb, 1 / 8, 4);
        const f = this.fx;
        f.chm = Math.round(num(q.chm, f.chm, 0, 2)); f.cho = num(q.cho, f.cho, 0, 100);
        f.dly = num(q.dly, f.dly, 0, 100); f.dlb = num(q.dlb, f.dlb, 1 / 8, 4);
        f.dlf = num(q.dlf, f.dlf, 0, 90); f.dlp = Math.round(num(q.dlp, f.dlp, 0, 1));
        f.rvb = num(q.rvb, f.rvb, 0, 100); f.rvs = num(q.rvs, f.rvs, 0, 100);
        f.eqg = num(q.eqg, f.eqg, -12, 12); f.eqa = num(q.eqa, f.eqa, -12, 12);
        this.eq[0].c = f.eqg ? shelfCoefs(false, 250, f.eqg, this.sr) : null;
        this.eq[1].c = f.eqa ? shelfCoefs(true, 3000, f.eqa, this.sr) : null;
        this.pbr = num(q.pbr, this.pbr, 0, 12);
        this.setBend(this.bendV);
        if (poly !== this.poly || arp !== this.arp) {
          // trocou o modo: solta tudo e toca de novo o que estiver segurado no modo novo
          for (const v of this.voices) v.noteOff();
          this.ar.run = false; this.ar.note = -1; this.ar.idx = 0;
          this.poly = poly; this.arp = arp;
        }
        this.refresh();
      } else if (d.type === 'on' && typeof d.n === 'number') {
        const i = this.held.indexOf(d.n);
        if (i >= 0) this.held.splice(i, 1);
        this.held.push(d.n);
        this.refresh(d.n);
      } else if (d.type === 'off' && typeof d.n === 'number') {
        const i = this.held.indexOf(d.n);
        if (i >= 0) this.held.splice(i, 1);
        this.refresh();
      } else if (d.type === 'allOff') {
        this.held.length = 0;
        this.setBend(0);
        this.refresh();
      } else if (d.type === 'bend' && typeof d.v === 'number' && isFinite(d.v)) {
        this.setBend(d.v);
      } else if (d.type === 'seq' && Array.isArray(d.notes)) {
        const ev = [];
        for (const nt of d.notes) {
          if (!nt || !(nt.d > 0) || !isFinite(nt.t) || !isFinite(nt.n)) continue;
          ev.push({ t: nt.t, n: nt.n, on: true }, { t: nt.t + nt.d, n: nt.n, on: false });
        }
        ev.sort((a, b) => a.t - b.t || (a.on === b.on ? 0 : a.on ? 1 : -1));
        // pitch bend gravado na faixa: posições (−1..1) em instantes da linha do tempo
        const bv = [];
        if (Array.isArray(d.bends)) for (const b of d.bends) if (b && isFinite(b.t) && isFinite(b.v)) bv.push({ t: b.t, v: clamp(b.v, -1, 1) });
        bv.sort((a, b) => a.t - b.t);
        if (this.seq && this.seq.bv.length) this.setBend(0);
        this.seq = { ev, idx: 0, bv, bi: 0, start: d.start, pos0: d.pos0 || 0, loop: d.loop > 0 ? d.loop : 0, last: -1, held: [] };
        this.refresh();
      } else if (d.type === 'seqStop') {
        if (this.seq && this.seq.bv.length) this.setBend(0);
        this.seq = null;
        this.refresh();
      }
    }

    setBend(v) {
      this.bendV = clamp(v, -1, 1);
      for (const x of this.voices) x.bendT = this.bendV * this.pbr;
    }

    /** Notas pedidas agora (teclado ao vivo + faixa), sem repetir. */
    wanted() {
      const s = this.seq ? this.seq.held : [];
      const out = s.slice();
      for (const n of this.held) { const k = out.indexOf(n); if (k >= 0) out.splice(k, 1); out.push(n); }
      return out;
    }

    /** Liga numa voz livre (modo polifônico). Reaproveita a que já tocou essa nota. */
    polyOn(n) {
      const V = this.voices;
      let best = null;
      for (const v of V) if (v.note === n && !v.gate) { best = v; break; }
      if (!best) for (const v of V) if (!v.active) { best = v; break; }
      if (!best) for (const v of V) if (!v.gate && (!best || v.age < best.age)) best = v;
      if (!best) for (const v of V) if (!best || v.age < best.age) best = v;
      best.noteOn(n, true);
      best.age = ++this.ageC;
    }
    polyOff(n) { for (const v of this.voices) if (v.gate && v.note === n) v.noteOff(); }

    /** Faz as vozes tocarem o que está pedido. `fresh`: tecla recém-apertada (redispara). */
    refresh(fresh) {
      if (this.arp > 0) return; // o arpejador lê as notas pedidas a cada passo
      const want = this.wanted();
      if (this.poly) {
        for (const v of this.voices) if (v.gate && want.indexOf(v.note) < 0) v.noteOff();
        for (const n of want) {
          let on = false;
          for (const v of this.voices) if (v.gate && v.note === n) { on = true; break; }
          if (!on) this.polyOn(n);
        }
        return;
      }
      // mono: a última tecla manda; legato enquanto já houver nota soando (como no Minimoog)
      const v = this.voices[0];
      const top = this.held.length ? this.held[this.held.length - 1] : want.length ? want[want.length - 1] : null;
      if (top === null) { v.noteOff(); return; }
      if (!v.gate) v.noteOn(top, true);
      else if (top !== v.note || fresh === top) v.noteOn(top, false);
    }

    // avança a faixa até a posição `p1` (s na linha do tempo do projeto)
    runSeq(p0, p1) {
      const q = this.seq;
      if (p1 < q.last) { // deu a volta (loop)
        q.idx = 0; q.held.length = 0;
        q.bi = 0; if (q.bv.length) this.setBend(0);
        this.refresh();
      }
      if (q.last < 0) {
        // começou no meio da faixa: pula o que já passou e liga a nota que estiver soando
        let idx = 0;
        while (idx < q.ev.length && q.ev[idx].t < p0) {
          const e = q.ev[idx++];
          const k = q.held.indexOf(e.n);
          if (e.on) { if (k < 0) q.held.push(e.n); } else if (k >= 0) q.held.splice(k, 1);
        }
        q.idx = idx;
        // o bend fica na última posição gravada antes do ponto de partida
        let bi = 0, bv = null;
        while (bi < q.bv.length && q.bv[bi].t < p0) bv = q.bv[bi++].v;
        q.bi = bi;
        if (q.bv.length) this.setBend(bv === null ? 0 : bv);
        this.refresh();
      }
      q.last = p1;
      while (q.bi < q.bv.length && q.bv[q.bi].t < p1) this.setBend(q.bv[q.bi++].v);
      while (q.idx < q.ev.length && q.ev[q.idx].t < p1) {
        const e = q.ev[q.idx++];
        const k = q.held.indexOf(e.n);
        if (k >= 0) q.held.splice(k, 1);
        if (e.on) q.held.push(e.n);
        // nota repetida na faixa: redispara (no mono, o legato não redisparia)
        if (e.on && !this.poly && !this.held.length && this.voices[0].gate && this.voices[0].note === e.n) this.voices[0].noteOff();
        this.refresh(e.on ? e.n : undefined);
      }
    }

    // ------------------------------------------------------------ arpejador
    arpList() {
      const base = this.wanted().slice().sort((a, b) => a - b);
      const up = [];
      for (let o = 0; o < this.aro; o++) for (const n of base) up.push(n + 12 * o);
      if (this.arp === 2) return up.reverse();
      if (this.arp === 3 && up.length > 2) return up.concat(up.slice(1, -1).reverse());
      return up;
    }
    arpOn(n) { if (this.poly) this.polyOn(n); else this.voices[0].noteOn(n, true); this.ar.note = n; }
    arpOff() { const a = this.ar; if (a.note < 0) return; if (this.poly) this.polyOff(a.note); else this.voices[0].noteOff(); a.note = -1; }

    /** Toca as vozes em mono[0..len), com os passos do arpejador na amostra certa. */
    renderVoices(m, len) {
      const g = this.vol * (this.poly ? 0.6 : 1);
      const a = this.ar;
      if (this.arp > 0) {
        const want = this.wanted().length > 0;
        if (!want && a.run) { this.arpOff(); a.run = false; a.idx = 0; }
        else if (want && !a.run) { a.run = true; a.pos = 0; }
        a.step = Math.max(16, Math.round(this.arb * 60 / this.bpm * this.sr));
      }
      let i = 0;
      while (i < len) {
        let n = len - i;
        if (this.arp > 0 && a.run) {
          if (a.pos === 0) {
            const L = this.arpList();
            if (L.length) {
              let k;
              if (this.arp === 4) { a.seed = (a.seed * 1103515245 + 12345) & 0x7fffffff; k = a.seed % L.length; }
              else k = a.idx % L.length;
              a.idx++;
              this.arpOff();
              this.arpOn(L[k]);
            }
          }
          const gate = a.step >> 1;
          const nextEv = a.pos < gate ? gate - a.pos : a.step - a.pos;
          n = Math.min(n, nextEv);
        }
        for (const v of this.voices) if (v.active) v.render(m, n, g, i);
        i += n;
        if (this.arp > 0 && a.run) {
          a.pos += n;
          if (a.pos === (a.step >> 1)) this.arpOff();
          if (a.pos >= a.step) a.pos = 0;
        }
      }
    }

    // ------------------------------------------------------------ efeitos
    effects(m, L, R, len) {
      const f = this.fx, sr = this.sr;
      // chorus estilo Juno: dois atrasos de ~1,7 a 5,3 ms que oscilam em sentidos opostos
      if (f.chm > 0 && f.cho > 0) {
        const B = this.chBuf, N = B.length, wet = f.cho / 100, norm = 1 / (1 + 0.5 * wet);
        const inc = (f.chm === 1 ? 0.5 : 0.83) / sr;
        const c = 3.5e-3 * sr, dep = 1.85e-3 * sr;
        let w = this.chW, ph = this.chPh;
        for (let i = 0; i < len; i++) {
          B[w] = m[i];
          ph += inc; if (ph >= 1) ph -= 1;
          const tri = 1 - 4 * Math.abs(ph - 0.5);
          let r = w - (c + dep * tri); if (r < 0) r += N;
          let ri = r | 0, fr = r - ri; let a = B[ri], b = B[ri + 1 < N ? ri + 1 : 0];
          const tl = a + (b - a) * fr;
          r = w - (c - dep * tri); if (r < 0) r += N;
          ri = r | 0; fr = r - ri; a = B[ri]; b = B[ri + 1 < N ? ri + 1 : 0];
          const tr = a + (b - a) * fr;
          L[i] = (m[i] + wet * tl) * norm; R[i] = (m[i] + wet * tr) * norm;
          if (++w >= N) w = 0;
        }
        this.chW = w; this.chPh = ph;
      } else { L.set(m.subarray(0, len)); R.set(m.subarray(0, len)); }
      // eco no tempo da música (pingue-pongue: a primeira repetição sai na direita)
      if (f.dly > 0) {
        const dL = this.dL, dR = this.dR, N = this.dN;
        const D = clamp(Math.round(f.dlb * 60 / this.bpm * sr), 1, N - 2);
        const fb = f.dlf / 100, mix = f.dly / 100, lpA = 1 - Math.exp(-2 * Math.PI * 4500 / sr);
        let w = this.dW, lpL = this.dLpL, lpR = this.dLpR;
        for (let i = 0; i < len; i++) {
          let r = w - D; if (r < 0) r += N;
          const oL = dL[r], oR = dR[r];
          lpL += lpA * (oL - lpL); lpR += lpA * (oR - lpR);
          if (f.dlp) { dR[w] = 0.5 * (L[i] + R[i]) + fb * lpL; dL[w] = fb * lpR; }
          else { dL[w] = L[i] + fb * lpL; dR[w] = R[i] + fb * lpR; }
          L[i] += mix * oL; R[i] += mix * oR;
          if (++w >= N) w = 0;
        }
        if (Math.abs(lpL) < 1e-20) lpL = 0; if (Math.abs(lpR) < 1e-20) lpR = 0;
        this.dW = w; this.dLpL = lpL; this.dLpR = lpR;
      }
      // reverb (Freeverb)
      if (f.rvb > 0) {
        const rv = this.rv, fb = 0.7 + 0.28 * f.rvs / 100, damp = 0.3, wet = f.rvb / 100 * 0.9;
        for (let i = 0; i < len; i++) {
          const x = (L[i] + R[i]) * 0.015;
          let yl = 0, yr = 0;
          for (let j = 0; j < 8; j++) {
            let c = rv.cl[j], o = c.b[c.i]; c.f = o * (1 - damp) + c.f * damp; c.b[c.i] = x + c.f * fb; if (++c.i >= c.b.length) c.i = 0; yl += o;
            c = rv.cr[j]; o = c.b[c.i]; c.f = o * (1 - damp) + c.f * damp; c.b[c.i] = x + c.f * fb; if (++c.i >= c.b.length) c.i = 0; yr += o;
          }
          for (let j = 0; j < 4; j++) {
            let a = rv.al[j], o = a.b[a.i]; a.b[a.i] = yl + o * 0.5; yl = o - yl; if (++a.i >= a.b.length) a.i = 0;
            a = rv.ar[j]; o = a.b[a.i]; a.b[a.i] = yr + o * 0.5; yr = o - yr; if (++a.i >= a.b.length) a.i = 0;
          }
          L[i] += wet * yl; R[i] += wet * yr;
        }
        for (const c of rv.cl.concat(rv.cr)) if (Math.abs(c.f) < 1e-20) c.f = 0;
      }
    }

    process(inputs, outputs) {
      const output = outputs[0];
      if (!output || !output.length) return true;
      const L = output[0], R = output.length > 1 ? output[1] : null;
      const len = L.length;
      const frame = typeof currentFrame === 'number' ? currentFrame : this.frame;
      this.frame = frame + len;
      const q = this.seq;
      if (q && frame + len > q.start) {
        let p0 = q.pos0 + (frame - q.start) / this.sr;
        if (q.loop > 0) p0 %= q.loop;
        this.runSeq(p0, p0 + len / this.sr);
      }
      if (this.mono.length < len) this.mono = new Float32Array(len);
      const m = this.mono;
      m.fill(0, 0, len);
      let any = false;
      for (const v of this.voices) if (v.active) { any = true; break; }
      if (any || (this.arp > 0 && this.wanted().length)) { this.renderVoices(m, len); this.quiet = 0; }
      // EQ (grave e agudo), antes dos efeitos
      for (const e of this.eq) {
        const c = e.c; if (!c) continue;
        const b0 = c[0], b1 = c[1], b2 = c[2], a1 = c[3], a2 = c[4];
        let z1 = e.z1, z2 = e.z2;
        for (let i = 0; i < len; i++) { const x = m[i], y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; m[i] = y; }
        e.z1 = Math.abs(z1) < 1e-20 ? 0 : z1; e.z2 = Math.abs(z2) < 1e-20 ? 0 : z2;
      }
      const f = this.fx;
      const hasFx = (f.chm > 0 && f.cho > 0) || f.dly > 0 || f.rvb > 0;
      // sem notas e com o rabo dos efeitos já apagado: não gasta processamento
      if (!any && this.quiet > 6 * this.sr) { L.fill(0); if (R) R.fill(0); for (let ch = 2; ch < output.length; ch++) output[ch].fill(0); return true; }
      if (!any) this.quiet += len;
      if (!hasFx) { L.set(m.subarray(0, len)); if (R) R.set(m.subarray(0, len)); }
      else {
        const RR = R || (this.tmpR && this.tmpR.length >= len ? this.tmpR : (this.tmpR = new Float32Array(len)));
        this.effects(m, L, RR, len);
        if (!R) for (let i = 0; i < len; i++) L[i] = 0.5 * (L[i] + RR[i]);
      }
      for (let ch = 2; ch < output.length; ch++) output[ch].set(L);
      return true;
    }
  }


  // ---------------------------------------------------------------- reverb
  // Reverb algorítmico da cadeia de efeitos da voz (substitui a convolução com ruído):
  // reflexões iniciais (8 ecos que dependem do tamanho da sala) + difusão (4 passa-tudo,
  // como no plate de Dattorro) + cauda numa rede de 8 linhas de atraso realimentadas
  // por uma matriz de Hadamard (FDN), com as linhas oscilando devagar (cauda viva, sem
  // som metálico) e filtro em cada linha: os agudos morrem antes dos graves.
  const RV_MS = [31.3, 37.1, 41.9, 47.3, 53.9, 59.1, 66.7, 73.3];   // linhas (sala média)
  const RV_RATE = [0.13, 0.21, 0.29, 0.37, 0.17, 0.25, 0.33, 0.41]; // Hz da oscilação
  const RV_AP_MS = [4.77, 3.59, 12.73, 9.31];
  const RV_AP_G = [0.75, 0.75, 0.625, 0.625];
  // reflexões iniciais: tempo (ms, sala média), ganho, lado (0 = esquerda, 1 = direita)
  const RV_ER = [[7.1, 0.62, 0], [11.3, 0.55, 1], [16.9, 0.47, 0], [23.3, 0.42, 1], [29.9, 0.36, 0], [37.7, 0.3, 1], [43.1, 0.26, 0], [53.7, 0.2, 1]];
  const RV_SCALE_MAX = 1.4;
  // Energia da resposta ao impulso com ganho 1 (medida a 44,1 kHz, escurecer 50%):
  // cauda, por segundo de queda, em cada tamanho de RV_TAIL_T; reflexões iniciais.
  // Servem para o reverb ter a mesma energia da convolução que ele substitui.
  const RV_TAIL_T = [0.1, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12];
  const RV_TAIL_E = [14.8231, 8.3389, 6.4247, 4.9843, 4.0807, 3.6018, 2.9751, 2.4843, 1.9567, 1.6261, 1.4735, 1.4321, 1.3885];
  const RV_ER_E = 1.0286;
  // Com voz (medido no Chromium com fala gravada) a energia igual ainda soava mais alta
  // que a convolução, porque a cauda guarda mais energia nos médios: correção em dB por
  // tamanho (com escurecer 0%) mais um ajuste pelo escurecer (em 0, 35, 70 e 100%).
  const RV_CORR_T = [0.3, 0.6, 1.2, 2.4, 4.8, 8];
  const RV_CORR_DB = [-0.58, 0.03, 0.38, 0.67, 0.99, 1.23];
  const RV_CORR_DD = [0, 0.35, 0.7, 1];
  const RV_CORR_DDB = [0, -0.07, -0.2, -0.51];
  /** Interpola y(T) numa tabela com T em escala logarítmica; `geo`: y também em log. */
  function rvTable(X, Y, T, geo) {
    if (T <= X[0]) return Y[0];
    for (let i = 1; i < X.length; i++) {
      if (T <= X[i]) {
        const f = Math.log(T / X[i - 1]) / Math.log(X[i] / X[i - 1]);
        return geo ? Y[i - 1] * Math.pow(Y[i] / Y[i - 1], f) : Y[i - 1] + (Y[i] - Y[i - 1]) * f;
      }
    }
    return Y[Y.length - 1];
  }

  class ReverbProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        // tempo para a cauda cair 60 dB (s) e escurecimento (%)
        { name: 'size', defaultValue: 1.2, minValue: 0.1, maxValue: 12, automationRate: 'k-rate' },
        { name: 'damp', defaultValue: 50, minValue: 0, maxValue: 100, automationRate: 'k-rate' },
      ];
    }

    constructor() {
      super();
      const sr = sampleRate;
      this.sr = sr;
      this.dep = 0.0004 * sr; // oscilação das linhas: ±0,2 ms (cerca de 1 cent)
      this.lines = RV_MS.map((ms) => {
        let n = 1;
        while (n < ms * RV_SCALE_MAX * sr / 1000 + this.dep + 8) n <<= 1;
        return new Float32Array(n);
      });
      this.w = 0;
      this.d = new Float64Array(8);     // atraso atual de cada linha (amostras)
      this.f = new Float64Array(8);     // estado do filtro de cada linha
      this.apz = new Float64Array(8);   // estado do passa-tudo de leitura de cada linha
      this.fa = new Float64Array(8);
      this.fb = new Float64Array(8);
      this.ph = RV_RATE.map((_, k) => k * 0.77);
      this.mod0 = new Float64Array(8);
      this.mod1 = new Float64Array(8);
      this.modD = new Float64Array(8);
      this.v = new Float64Array(8);
      this.ap = RV_AP_MS.map((ms) => ({ b: new Float32Array(Math.max(1, Math.round(ms * sr / 1000))), i: 0 }));
      let n = 1;
      while (n < 60 * RV_SCALE_MAX * sr / 1000 + 4) n <<= 1;
      this.er = new Float32Array(n);
      this.erT = new Int32Array(RV_ER.length);
      this.inA = Math.exp(-2 * Math.PI * Math.min(13000, 0.45 * sr) / sr);
      this.inLp = 0;
      this.size = -1; this.damp = -1;
      this.quiet = 0;
      this.gT = 0; this.gE = 0;
    }

    /** Atrasos, reflexões e filtros para o tempo de queda T (s) e escurecimento d (0..1). */
    coefs(T, d) {
      const sr = this.sr;
      // sala pequena: ecos mais próximos e mais densos; grande: mais espaçados
      const sc = clamp(0.55 + 0.2 * T, 0.6, RV_SCALE_MAX);
      for (let k = 0; k < 8; k++) this.d[k] = RV_MS[k] * sc * sr / 1000;
      for (let k = 0; k < RV_ER.length; k++) this.erT[k] = Math.round(RV_ER[k][0] * sc * sr / 1000);
      // os agudos (perto de Nyquist) caem 60 dB em Tn; os graves, em T
      const Tn = Math.max(0.06, T * (1 - 0.6 * d));
      for (let k = 0; k < 8; k++) {
        const L = this.d[k];
        const g0 = Math.pow(10, -3 * L / (T * sr)), g1 = Math.pow(10, -3 * L / (Tn * sr));
        const a = (g0 - g1) / (g0 + g1);
        this.fa[k] = a; this.fb[k] = g0 * (1 - a);
      }
      // Volume: a convolução antiga (normalizada como no Chrome) tinha energia
      // 2·(0,00125·44100)²/sr por segundo de queda. A cauda fica com a maior parte e as
      // reflexões iniciais com uma fração que diminui em salas maiores.
      const cOld = 2 * Math.pow(0.00125 * 44100, 2) / sr;
      const frac = clamp(0.3 - 0.04 * T, 0.08, 0.28);
      let cd = 0;
      for (let i = 1; i < 4; i++) {
        if (d <= RV_CORR_DD[i]) { const f = (d - RV_CORR_DD[i - 1]) / (RV_CORR_DD[i] - RV_CORR_DD[i - 1]); cd = RV_CORR_DDB[i - 1] + f * (RV_CORR_DDB[i] - RV_CORR_DDB[i - 1]); break; }
      }
      const corr = Math.pow(10, -(rvTable(RV_CORR_T, RV_CORR_DB, T, false) + cd) / 20);
      this.gT = corr * Math.sqrt((1 - frac) * cOld / rvTable(RV_TAIL_T, RV_TAIL_E, T, true));
      this.gE = corr * Math.sqrt(frac * cOld * T / RV_ER_E);
      this.size = T; this.damp = d;
    }

    process(inputs, outputs, parameters) {
      const out = outputs[0];
      if (!out || !out.length) return true;
      const L = out[0], R = out.length > 1 ? out[1] : null, len = L.length;
      const inp = inputs[0];
      const iL = inp && inp.length ? inp[0] : null, iR = inp && inp.length > 1 ? inp[1] : iL;
      const T = clamp(parameters.size[0], 0.1, 12), d = clamp(parameters.damp[0], 0, 100) / 100;
      if (T !== this.size || d !== this.damp) this.coefs(T, d);
      // sem entrada e com a cauda já apagada: não gasta processamento
      let any = false;
      if (iL) for (let i = 0; i < len; i++) if (iL[i] !== 0 || iR[i] !== 0) { any = true; break; }
      if (any) this.quiet = 0; else this.quiet += len;
      if (this.quiet > (T + 0.3) * this.sr) {
        L.fill(0); if (R) R.fill(0);
        for (let ch = 2; ch < out.length; ch++) out[ch].fill(0);
        return true;
      }
      const sr = this.sr, dep = this.dep, lines = this.lines, D = this.d, F = this.f, FA = this.fa, FB = this.fb, AP = this.apz;
      const v = this.v, er = this.er, erM = er.length - 1, erT = this.erT, ap = this.ap;
      // oscilação das linhas: calculada no começo e no fim do bloco e interpolada
      const m0 = this.mod0, m1 = this.mod1, dm = this.modD;
      for (let k = 0; k < 8; k++) {
        this.ph[k] += 2 * Math.PI * RV_RATE[k] * len / sr;
        if (this.ph[k] > 2 * Math.PI) this.ph[k] -= 2 * Math.PI;
        m1[k] = dep * (0.5 + 0.5 * Math.sin(this.ph[k]));
        dm[k] = (m1[k] - m0[k]) / len;
      }
      const ia = this.inA, gT = this.gT * Math.SQRT1_2, gE = this.gE;
      let w = this.w, lp = this.inLp;
      for (let i = 0; i < len; i++) {
        const x0 = iL ? 0.5 * (iL[i] + iR[i]) : 0;
        lp = x0 + ia * (lp - x0);
        // reflexões iniciais
        er[w & erM] = lp;
        let eL = 0, eR = 0;
        for (let k = 0; k < RV_ER.length; k++) {
          const e = RV_ER[k], val = er[(w - erT[k]) & erM] * e[1];
          if (e[2]) eR += val; else eL += val;
        }
        // difusão
        let x = lp;
        for (let k = 0; k < 4; k++) {
          const a = ap[k], bo = a.b[a.i], gk = RV_AP_G[k];
          const y = bo - gk * x;
          a.b[a.i] = x + gk * y;
          if (++a.i >= a.b.length) a.i = 0;
          x = y;
        }
        // cauda (FDN 8x8)
        for (let k = 0; k < 8; k++) {
          const buf = lines[k], M = buf.length - 1;
          // atraso fracionário por passa-tudo de 1ª ordem (Thiran): não tira agudos
          // (interpolação linear ou cúbica escureceria a cauda a cada volta)
          const dl = D[k] - m0[k] - dm[k] * i;
          const Mi = Math.floor(dl - 0.5), del = dl - Mi; // del em [0,5; 1,5)
          const eta = (1 - del) / (1 + del);
          const o = eta * (buf[(w - Mi) & M] - AP[k]) + buf[(w - Mi - 1) & M];
          AP[k] = o;
          v[k] = o;
          F[k] = FB[k] * o + FA[k] * F[k];
        }
        const oL = v[0] - v[1] + v[2] - v[3] + v[4] - v[5] + v[6] - v[7];
        const oR = v[0] + v[1] - v[2] - v[3] + v[4] + v[5] - v[6] - v[7];
        // Hadamard 8x8 (3 estágios de borboletas)
        let a0 = F[0] + F[1], a1 = F[0] - F[1], a2 = F[2] + F[3], a3 = F[2] - F[3];
        let a4 = F[4] + F[5], a5 = F[4] - F[5], a6 = F[6] + F[7], a7 = F[6] - F[7];
        let b0 = a0 + a2, b1 = a1 + a3, b2 = a0 - a2, b3 = a1 - a3;
        let b4 = a4 + a6, b5 = a5 + a7, b6 = a4 - a6, b7 = a5 - a7;
        const xi = x * 0.5, s8 = 0.35355339059327373;
        lines[0][w & (lines[0].length - 1)] = (b0 + b4) * s8 + xi;
        lines[1][w & (lines[1].length - 1)] = (b1 + b5) * s8 - xi;
        lines[2][w & (lines[2].length - 1)] = (b2 + b6) * s8 + xi;
        lines[3][w & (lines[3].length - 1)] = (b3 + b7) * s8 - xi;
        lines[4][w & (lines[4].length - 1)] = (b0 - b4) * s8 + xi;
        lines[5][w & (lines[5].length - 1)] = (b1 - b5) * s8 - xi;
        lines[6][w & (lines[6].length - 1)] = (b2 - b6) * s8 + xi;
        lines[7][w & (lines[7].length - 1)] = (b3 - b7) * s8 - xi;
        L[i] = gT * oL + gE * eL;
        if (R) R[i] = gT * oR + gE * eR;
        w = (w + 1) | 0;
        if (w > 0x3fffffff) w = 0;
      }
      for (let k = 0; k < 8; k++) { m0[k] = m1[k]; if (Math.abs(F[k]) < 1e-20) F[k] = 0; if (Math.abs(AP[k]) < 1e-20) AP[k] = 0; }
      this.w = w;
      this.inLp = Math.abs(lp) < 1e-20 ? 0 : lp;
      for (let ch = 2; ch < out.length; ch++) out[ch].set(L);
      return true;
    }
  }

  /*
   * Limpeza da voz (painel de efeitos, antes da saturação):
   *   - noise gate: fecha entre as frases e corta o ruído de fundo. Abre em 1 ms quando o
   *     nível passa do limiar, fica aberto 60 ms depois de cair 6 dB abaixo dele e fecha
   *     descendo 60 dB em 150 ms. Sem atraso (nada desalinha com o beat ou o synth).
   *   - de-esser: compara a energia acima de 5 kHz com a do som inteiro. Nos "S", "X" e "CH"
   *     quase toda a energia está lá em cima; aí os agudos (passa-altas de 1ª ordem em 4 kHz)
   *     são abaixados. Como o graves + agudos de 1ª ordem somam exatamente o sinal, sem
   *     redução a voz passa intacta, e as vogais (energia nos graves) não são tocadas.
   */
  const GATE_OFF = -79.5;
  class CleanProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        { name: 'gate', defaultValue: -80, minValue: -80, maxValue: 0, automationRate: 'k-rate' },
        { name: 'deess', defaultValue: 0, minValue: 0, maxValue: 100, automationRate: 'k-rate' },
      ];
    }

    constructor() {
      super();
      const sr = sampleRate;
      this.sr = sr;
      // gate
      this.gEnv = 0;
      this.gGain = 1;
      this.gHold = 0;
      this.gOpen = true;
      this.gRel = Math.exp(-1 / (0.01 * sr));            // detector de pico: cai em ~10 ms
      this.gUp = 1 / (0.001 * sr);                        // abre em 1 ms
      this.gDown = Math.pow(10, -60 / 20 / (0.15 * sr));  // fecha: −60 dB em 150 ms
      this.gFloor = Math.pow(10, -60 / 20);
      this.gHoldN = Math.round(0.06 * sr);
      // de-esser: detector (passa-altas de 2ª ordem em 5 kHz) e divisão de 1ª ordem em 4 kHz
      const w = 2 * Math.PI * Math.min(5000, 0.4 * sr) / sr, al = Math.sin(w) / (2 * Math.SQRT1_2), cw = Math.cos(w), a0 = 1 + al;
      this.dc = [(1 + cw) / 2 / a0, -(1 + cw) / a0, (1 + cw) / 2 / a0, -2 * cw / a0, (1 - al) / a0];
      this.dz = [0, 0];
      this.p1 = Math.exp(-2 * Math.PI * Math.min(4000, 0.4 * sr) / sr);
      this.lp = new Float64Array(64);  // passa-baixas de 1ª ordem: canal c (1º estágio) e c + 32 (2º)
      this.eH = 0; this.eF = 0;
      this.eAtt = 1 - Math.exp(-1 / (0.002 * sr));
      this.eRel = 1 - Math.exp(-1 / (0.04 * sr));
      this.dGain = 1;
      this.dAtt = 1 - Math.exp(-1 / (0.001 * sr));
      this.dRelC = 1 - Math.exp(-1 / (0.03 * sr));
      this.red = 0;                     // redução atual do de-esser (dB), para os testes
    }

    process(inputs, outputs, params) {
      const input = inputs[0], output = outputs[0];
      if (!input || input.length === 0) {
        for (const ch of output) ch.fill(0);
        return true;
      }
      const len = output[0].length, nch = Math.min(input.length, output.length);
      const thr = params.gate[0], amt = Math.min(1, Math.max(0, params.deess[0] / 100));
      for (let c = 0; c < nch; c++) if (output[c] !== input[c]) output[c].set(input[c]);
      for (let c = nch; c < output.length; c++) output[c].set(output[0]);
      const x0 = input[0];

      // ---------- noise gate
      if (thr > GATE_OFF || this.gGain < 1) {
        const on = thr > GATE_OFF;
        const tOpen = Math.pow(10, thr / 20), tClose = tOpen * 0.5;
        let env = this.gEnv, g = this.gGain, hold = this.gHold, open = this.gOpen;
        for (let i = 0; i < len; i++) {
          const a = Math.abs(x0[i]);
          env = a > env ? a : env * this.gRel;
          if (!on || env >= tOpen) { open = true; hold = this.gHoldN; }
          else if (env < tClose) { if (hold > 0) hold--; else open = false; }
          else if (open) hold = this.gHoldN;
          if (open) g = Math.min(1, g + this.gUp);
          else g = Math.max(this.gFloor, g * this.gDown);
          for (let c = 0; c < output.length; c++) output[c][i] *= g;
        }
        this.gEnv = env; this.gGain = g; this.gHold = hold; this.gOpen = open;
      } else { this.gEnv = 0; this.gOpen = true; this.gHold = 0; }

      // ---------- de-esser
      if (amt > 0 || this.dGain < 0.99999) {
        const [b0, b1, b2, a1, a2] = this.dc, p1 = this.p1, lp = this.lp;
        const T = -2 - 10 * amt, maxRed = amt > 0 ? 6 + 10 * amt : 0;
        let z1 = this.dz[0], z2 = this.dz[1], eH = this.eH, eF = this.eF, gd = this.dGain, red = 0;
        const o0 = output[0];
        for (let i = 0; i < len; i++) {
          const v = o0[i];
          // detector: energia acima de 5 kHz contra a energia total
          const h = b0 * v + z1; z1 = b1 * v - a1 * h + z2; z2 = b2 * v - a2 * h;
          const ph = h * h, pf = v * v;
          eH += (ph > eH ? this.eAtt : this.eRel) * (ph - eH);
          eF += (pf > eF ? this.eAtt : this.eRel) * (pf - eF);
          red = 0;
          if (maxRed > 0 && eF > 1e-8) {
            const rel = 10 * Math.log10((eH + 1e-20) / eF);
            if (rel > T) red = Math.min(maxRed, (rel - T) * 1.5);
          }
          const gt = Math.pow(10, -red / 20);
          gd += (gt < gd ? this.dAtt : this.dRelC) * (gt - gd);
          // graves + agudos·g (divisão de 1ª ordem: com g = 1 devolve o sinal exato)
          // (dois estágios em série: a redução chega a ~14 dB em 8 kHz)
          for (let c = 0; c < output.length; c++) {
            let y = output[c][i];
            lp[c] = (1 - p1) * y + p1 * lp[c];
            y = lp[c] + gd * (y - lp[c]);
            lp[c + 32] = (1 - p1) * y + p1 * lp[c + 32];
            output[c][i] = lp[c + 32] + gd * (y - lp[c + 32]);
          }
        }
        this.dz[0] = Math.abs(z1) < 1e-25 ? 0 : z1; this.dz[1] = Math.abs(z2) < 1e-25 ? 0 : z2;
        this.eH = eH; this.eF = eF; this.dGain = gd; this.red = red;
      } else {
        // continua acompanhando o passa-baixas para ligar sem estalo
        const p1 = this.p1, lp = this.lp;
        for (let c = 0; c < output.length; c++) {
          const o = output[c]; let z = lp[c];
          for (let i = 0; i < len; i++) z = (1 - p1) * o[i] + p1 * z;
          lp[c] = lp[c + 32] = Math.abs(z) < 1e-25 ? 0 : z;
        }
        this.eH = 0; this.eF = 0;
      }
      return true;
    }
  }

  class AutotuneProcessor extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const sr = sampleRate;
      this.sr = sr;

      // Faixa de voz detectável. A nota mais grave define o atraso do autotune
      // (o PSOLA precisa de ~2,5 períodos dela), por isso pode ser escolhida:
      // 70 Hz (voz grave), 100 Hz (média) ou 150 Hz (aguda).
      const po = (options && options.processorOptions) || {};
      this.fmin = typeof po.fmin === 'number' && isFinite(po.fmin) ? Math.min(200, Math.max(60, po.fmin)) : 70;
      this.fmax = 1100;
      this.Tmax = Math.ceil(sr / this.fmin);   // maior período (amostras)
      this.Tmin = Math.floor(sr / this.fmax);  // menor período

      // Formant: ±5 semitons
      this.phiMin = Math.pow(2, -5 / 12);

      // Um grão só é sintetizado quando todo o trecho de entrada que ele usa já
      // chegou (lead) e a saída tem atraso fixo grande o bastante para que nenhum
      // grão escreva numa amostra que já foi enviada ao alto-falante. A meia-largura
      // dos grãos é limitada a Tmax (ver grainHalf), então basta lead + Tmax.
      this.lead = 1.5 * this.Tmax + 4;
      this.pLat = Math.ceil(this.lead + this.Tmax) + 2;

      // Alta qualidade (modo arquivo e exportação): o coro e o Formant passam pelo
      // Signalsmith Stretch (deslocamento de pitch no domínio da frequência), que
      // atrasa mais 0,12 s. Ao vivo fica só o PSOLA, que atrasa pouco.
      this.hq = !!po.hq;
      this.hqLat = this.hq ? 2 * Math.round(0.06 * sr) : 0;
      this.latency = this.pLat + this.hqLat;

      // Período usado em trechos sem pitch (consoantes, respiração): 6 ms
      this.Tuv = Math.max(32, Math.round(sr * 0.006));

      let size = 1;
      while (size < 8 * (this.pLat + 2 * this.Tmax) + 2 * this.hqLat) size <<= 1;
      this.SIZE = size;
      this.MASK = size - 1;
      this.inBuf = new Float32Array(size);
      this.outBuf = new Float32Array(size);
      this.outBuf2 = new Float32Array(size); // camada uma oitava abaixo
      // a camada grave passa por um passa-baixas suave (800 Hz): sem ele ela fica
      // mais brilhante que uma voz grave de verdade
      this.octA = Math.exp(-2 * Math.PI * 800 / sr);
      this.octZ = 0;
      this.octMakeup = 1;
      this.n = 0; // total de amostras recebidas

      // Harmonizador (como a DigiTech Vocalist de "Hide and Seek"): cópias da própria
      // voz, cada uma afinada numa nota do acorde da escala. Cada voz é um fluxo de
      // grãos PSOLA próprio, centrados nos pulsos da voz (como a camada de oitava).
      this.outBufH = new Float32Array(size);
      this.hOm = [0, 0, 0, 0];
      // leve desafinação fixa por voz (cents): soa como pessoas diferentes, sem batimento
      this.hDet = [-6, 5, -4, 7];
      // cada voz com o "tamanho de garganta" um pouco diferente (semitons de formant)
      // e uma afinação que oscila devagar (±4 cents), como cantores diferentes
      this.hForm = [-0.4, 0.35, -0.25, 0.45];
      this.hRate = [0.23, 0.31, 0.17, 0.27];

      // Distorção da voz (3 estilos), com 2x de sobreamostragem no estágio não linear
      this.dsStyle = -1;
      this.dsPrev = 0;
      this.dsAgc = 1;
      this.dsPin = 0;
      this.dsPout = 0;
      this.dsAmt = 0;   // quantidade suavizada entre blocos

      // Envelope (nível de entrada) ~20 ms
      this.env = 0;
      this.envA = 1 - Math.exp(-1 / (0.02 * sr));

      // Cadeia de análise: passa-altas 60 Hz + passa-baixas Butterworth de 4ª ordem
      // e decimação para ~11-12 kHz (deixa o YIN barato).
      this.D = Math.max(1, Math.round(sr / 11025));
      this.fsd = sr / this.D;
      const fc = Math.min(1800, 0.4 * this.fsd);
      this.hpf = makeBiquad('highpass', sr, 60, Math.SQRT1_2);
      this.lpf1 = makeBiquad('lowpass', sr, fc, 0.5412);
      this.lpf2 = makeBiquad('lowpass', sr, fc, 1.3066);
      this.decPhase = 0;

      this.tauMax = Math.ceil(this.fsd / this.fmin) + 1;
      this.tauMin = Math.max(2, Math.floor(this.fsd / this.fmax));
      this.W = Math.round(this.fsd * 0.016); // janela do YIN (16 ms): acompanha voz que muda rápido
      let ds = 1;
      while (ds < 4 * (this.W + this.tauMax + 2)) ds <<= 1;
      this.dBuf = new Float32Array(ds);
      this.dMask = ds - 1;
      this.nd = 0;
      this.frame = new Float64Array(this.W + this.tauMax + 4);
      this.diff = new Float64Array(this.tauMax + 2);
      this.cmnd = new Float64Array(this.tauMax + 2);
      const kHiMax = (this.tauMax + 1) * this.D + this.D + 1;
      this.frameF = new Float64Array(this.W * this.D + kHiMax + 8);
      this.diffF = new Float64Array(2 * this.D + 8);
      // atraso de grupo do passa-baixas de análise (Butterworth 4ª ordem)
      this.gdFull = Math.round(2.6131 / (2 * Math.PI * fc) * sr);
      // O instante analisado em cada bloco fica 1 bloco À FRENTE dos grãos que serão
      // sintetizados; com a mediana de 3, a estimativa usada fica centrada nos grãos.
      // Limitado para que a janela inteira já tenha chegado.
      const needDec = ((this.W - (this.W >> 1)) + (this.tauMax - (this.tauMax >> 1)) + 2) * this.D + this.gdFull + this.D;
      const needFull = (this.W * this.D - ((this.W * this.D) >> 1)) + (kHiMax - (kHiMax >> 1)) + 3;
      this.analysisAhead = Math.max(needDec, needFull);

      // Estado do pitch
      this.voiced = false;
      this.hang = 0;
      this.unvoicedTime = 1;
      this.hist = [];
      this.midiIn = 0;
      this.midiOut = 0;
      this.T0 = this.Tuv;
      this.target = -1;
      this.autoT = -1;  // nota que a escala escolheria (antes das notas editadas no gráfico)
      this.aCenter = 0; // amostra de entrada analisada por último
      this.eSeq = null; // notas editadas no gráfico: { edits: [{t0, t1, to}], start, pos0, loop }
      this.hold = 0;
      this.cS = 0;      // correção suavizada (semitons)
      this.shift = 0;   // deslocamento total aplicado (semitons)
      this.conf = 1;

      // Estado da síntese (PSOLA)
      this.om = 0;          // próxima marca de saída
      this.om2 = 0;         // marcas da camada de oitava
      this.im2Prev = 0;
      this.im2Next = this.Tuv;
      this.imPrev = 0;      // marcas de análise na entrada
      this.imNext = this.Tuv;

      this.mix = 1;
      this.reportCounter = 0;

      // Compensação de nível: mantém o sinal processado com a mesma potência
      // média do sinal seco (formant/oitava mudam um pouco o volume do PSOLA).
      this.pDry = 0;
      this.pWet = 0;
      this.agc = 1;

      // Parâmetros
      this.p = {
        retune: 40,       // ms
        humanize: 0,      // 0..1
        mix: 1,           // 0..1
        transpose: 0,     // semitons
        formant: 0,       // semitons
        bypass: false,
        octave: 0,        // 0..1 nível da camada uma oitava abaixo
        flex: 0,          // 0..1 Flex-Tune (0 = corrige sempre)
        harm: 0,          // 0..1 volume das vozes do harmonizador
        harmMode: 2,      // 0 = terça, 1 = acorde, 2 = coral, 3 = teclado (acordes tocados, como a Imogen Heap), 4 = Instant Crush
        harmKey: 10,      // tônica menor usada pelo modo Instant Crush (0 = Dó; 10 = Si♭, o tom da música)
        dist: 0,          // 0..1 distorção
        distStyle: 2,     // 0 = leve (válvula), 1 = rádio, 2 = fuzz (guitarra)
        synth: 0,         // 0..1 synth tocando a nota corrigida junto com a voz
        vibDepth: 0,      // cents (de pico) do vibrato criado; 0 = desligado
        vibRate: 5.5,     // Hz
        vibDelay: 0.3,    // s depois do início da nota até o vibrato começar
      };
      this.vibPh = 0;     // fase do vibrato
      this.vibDr = 0;     // fase da oscilação lenta da velocidade (vibrato menos mecânico)
      this.vibEnv = 0;    // quanto do vibrato está entrando (0..1)
      this.allowed = new Array(12).fill(true);

      // Synth que segue a voz: a nota sai da análise, que olha ~Tmax amostras à frente
      // da saída; uma fila de blocos atrasa a nota para cair junto com a voz que sai.
      this.sy = new MoogVoice(sr);
      this.syBuf = new Float32Array(128);
      this.syQ = [];
      this.syDelay = Math.max(0, Math.round((this.Tmax + 130 + this.hqLat) / 128));
      this.syNote = -1;
      this.syG = 0;

      // Coro tocado pelo teclado: notas seguradas ao vivo e a faixa de acordes gravada
      this.hLive = [];
      this.hSeq = null;
      this.hChord = [];
      this.hFrame = 0;
      // Instant Crush: acorde atual (semitons acima da tônica) e a nota que pede troca
      this.icRoot = -1;
      this.icPend = -1;
      this.icPendT = 0;
      this.icFresh = true;
      const hs = options && options.processorOptions && options.processorOptions.hseq;
      if (hs) this.onMessage(Object.assign({ type: 'hseq' }, hs));
      const es = options && options.processorOptions && options.processorOptions.eseq;
      if (es) this.onMessage(Object.assign({ type: 'eseq' }, es));

      // Parâmetros iniciais podem vir no construtor (renderização offline começa
      // antes de qualquer mensagem chegar pela porta).
      const init = options && options.processorOptions && options.processorOptions.params;
      if (init) this.onMessage(Object.assign({}, init, { type: 'params' }));

      this.port.onmessage = (e) => this.onMessage(e.data);
      this.port.postMessage({ type: 'ready', latency: this.latency, alat: this.pLat, sampleRate: sr, hq: this.hq });
      if (this.hq) this.hqSetup();
    }

    // ------------------------------------------------------- alta qualidade
    /**
     * Prepara o caminho de alta qualidade. Até as 5 instâncias do Signalsmith ficarem
     * prontas (o WASM carrega em segundo plano), tudo sai do PSOLA pela linha de
     * atraso, com o mesmo atraso total. Avisa com 'hqready' (ok: false se não deu).
     */
    hqSetup() {
      const sr = this.sr, L = this.hqLat;
      let n = 1;
      while (n < L + 256) n <<= 1;
      this.hqD = new Float32Array(n); this.hqDM = n - 1; this.hqW = 0;
      this.hqPre = new Float32Array(128); this.hqIn = new Float32Array(128);
      this.hqX = new Float32Array(128); this.hqY = new Float32Array(128); this.hqAcc = new Float32Array(128);
      this.hqOn = false;
      this.fz = 0;
      // fila que leva os intervalos do coro da análise até a saída do PSOLA
      const qd = Math.max(0, Math.round((this.pLat - this.lead) / 128));
      this.hqQ = [];
      for (let i = 0; i <= qd; i++) this.hqQ.push({ v: false, c: 0, s: new Float64Array(4) });
      this.hqQi = 0;
      // volume do coro de hqLat atrás (o coro do Signalsmith sai com esse atraso)
      this.hqHarm = new Float32Array(Math.max(1, Math.round(L / 128)) + 1);
      this.hqHi = 0;
      this.hqN = 1;
      const fail = () => { if (!this.hqOn) this.port.postMessage({ type: 'hqready', ok: false }); };
      if (typeof SignalsmithStretch !== 'function') { fail(); return; }
      const one = () => SignalsmithStretch().then((m) => {
        m._main();
        m._configure(1, L, Math.floor(L / 4), false);
        m._reset();
        const ptr = m._setBuffers(1, 128);
        return { m, inP: ptr >> 2, outP: (ptr >> 2) + 128, lat: m._inputLatency() + m._outputLatency(),
          h: null, idle: true, g: 0, quiet: 0, semis: NaN, form: NaN, warm: 0 };
      });
      Promise.all([one(), one(), one(), one(), one()]).then((all) => {
        if (all.some((x) => x.lat !== L)) { fail(); return; }
        this.ssF = all[0];
        this.ssH = all.slice(1);
        this.hqOn = true;
        this.port.postMessage({ type: 'hqready', ok: true });
      }, fail);
    }

    /** Passa len amostras de x pela instância s e escreve em y. */
    ssRun(s, x, y, len) {
      const m = s.m;
      let h = s.h;
      if (!h || h.buffer !== m.HEAP8.buffer) h = s.h = new Float32Array(m.HEAP8.buffer);
      // os buffers da instância têm 128 amostras
      for (let o = 0; o < len; o += 128) {
        const n = Math.min(128, len - o);
        for (let i = 0; i < n; i++) h[s.inP + i] = x[o + i];
        m._process(n, n);
        if (h.buffer !== m.HEAP8.buffer) h = s.h = new Float32Array(m.HEAP8.buffer);
        for (let i = 0; i < n; i++) y[o + i] = h[s.outP + i];
      }
    }

    /** Intervalos do coro (em relação à voz já afinada) para o bloco analisado agora. */
    hqSnap() {
      const Q = this.hqQ, e = Q[this.hqQi];
      this.hqQi = (this.hqQi + 1) % Q.length;
      // a entrada que sai agora da fila é a mais antiga (a próxima a ser sobrescrita)
      const p = this.p, keys = p.harmMode === 3;
      const steps = keys ? this.hChord : (HARM_MODES[p.harmMode] || HARM_MODES[2]);
      e.v = this.voiced && p.harm > 0 && steps.length > 0;
      e.c = e.v ? Math.min(4, steps.length) : 0;
      const outMidi = this.midiOut;
      for (let k = 0; k < e.c; k++) {
        let semis;
        if (keys) {
          let h = steps[k];
          while (h - outMidi > 15) h -= 12;
          while (h - outMidi < -21) h += 12;
          semis = h - outMidi;
        } else if (p.harmMode === 4) semis = this.icNote(k, Math.round(outMidi)) - Math.round(outMidi);
        else semis = this.harmStep(Math.round(outMidi), steps[k]);
        e.s[k] = semis + this.hDrift(k, this.n);
      }
      return Q[this.hqQi];
    }

    /**
     * Saída de alta qualidade: `pre` (voz principal + oitava, já com o ganho) passa pela
     * linha de atraso ou pelo Signalsmith com o Formant; `hin` (voz principal) alimenta
     * as vozes do coro. Escreve em `wet` a soma, alinhada com o atraso total.
     */
    hqProcess(pre, hin, wet, len, snap) {
      const Dl = this.hqD, DM = this.hqDM, L = this.hqLat;
      let w = this.hqW;
      for (let i = 0; i < len; i++) { Dl[w] = pre[i]; wet[i] = Dl[(w - L) & DM]; w = (w + 1) & DM; }
      this.hqW = w;
      if (!this.hqOn) return;
      const p = this.p, Y = this.hqY;
      // Formant: troca suave entre a linha de atraso e o Signalsmith
      const F = this.ssF, form = p.formant;
      if (form !== 0 || this.fz > 0) {
        if (F.idle) { F.m._reset(); F.idle = false; F.warm = 0; F.form = NaN; }
        if (form !== 0 && form !== F.form) { F.m._setFormantSemitones(form, 0); F.m._setFormantBase(0); F.form = form; }
        this.ssRun(F, pre, Y, len);
        F.warm += len;
        // só entra depois de encher: a saída dele começa L amostras depois e a janela
        // de análise (L de largura) ainda precisa cobrir som de verdade
        const tgt = form !== 0 && F.warm >= 2 * L ? 1 : 0;
        // transição de 20 ms (as duas versões não têm a mesma fase)
        const dz = 1 / (0.02 * this.sr);
        let z = this.fz;
        for (let i = 0; i < len; i++) {
          z = tgt > z ? Math.min(tgt, z + dz) : Math.max(tgt, z - dz);
          wet[i] += z * (Y[i] - wet[i]);
        }
        this.fz = z;
        if (z === 0 && form === 0) F.idle = true;
      }
      // coro: cada voz é uma instância transpondo a voz principal
      const acc = this.hqAcc, X = this.hqX;
      acc.fill(0, 0, len);
      // o volume do coro entra aqui, na entrada: o rabo de cada voz some sozinho
      const g0 = snap.c > 0 ? p.harm * 0.8 / Math.sqrt(snap.c) : 0;
      let any = false;
      for (let k = 0; k < 4; k++) {
        const s = this.ssH[k];
        const gT = k < snap.c ? g0 : 0;
        if (gT === 0 && s.g === 0) {
          if (s.idle) continue;
          s.quiet += len;
          if (s.quiet > L + 256) { s.idle = true; continue; } // o rabo já saiu
        } else s.quiet = 0;
        if (s.idle) { s.m._reset(); s.idle = false; s.semis = NaN; s.form = NaN; }
        if (k < snap.c && Math.abs(snap.s[k] - s.semis) > 0.003 || s.semis !== s.semis) {
          s.semis = k < snap.c ? snap.s[k] : 0;
          s.m._setTransposeSemitones(s.semis, 8000 / this.sr);
        }
        const fk = form + this.hForm[k];
        if (fk !== s.form) { s.form = fk; s.m._setFormantSemitones(fk, 1); s.m._setFormantBase(0); }
        const g1 = s.g, dg = (gT - g1) / len;
        let g = g1;
        for (let i = 0; i < len; i++) { g += dg; X[i] = hin[i] * g; }
        s.g = gT;
        this.ssRun(s, X, Y, len);
        for (let i = 0; i < len; i++) acc[i] += Y[i];
        any = true;
      }
      if (any) for (let i = 0; i < len; i++) wet[i] += acc[i];
    }

    onMessage(d) {
      if (d && d.type === 'hkeys' && Array.isArray(d.notes)) {
        // teclas do coro seguradas agora (ao vivo)
        this.hLive = d.notes.filter((n) => typeof n === 'number' && isFinite(n));
        return;
      }
      if (d && d.type === 'hseq' && Array.isArray(d.notes)) {
        // faixa de acordes: notas {t, d, n} na linha do tempo; `start` é o quadro em que
        // a posição `pos0` do áudio entra no autotune
        const notes = d.notes.filter((x) => x && isFinite(x.t) && x.d > 0 && isFinite(x.n)).slice().sort((a, b) => a.t - b.t);
        this.hSeq = { notes, start: d.start || 0, pos0: d.pos0 || 0, loop: d.loop > 0 ? d.loop : 0 };
        return;
      }
      if (d && d.type === 'hseqStop') { this.hSeq = null; return; }
      if (d && d.type === 'eseq' && Array.isArray(d.edits)) {
        // notas arrastadas no gráfico: no trecho [t0, t1) do arquivo a voz vai para a nota `to`
        const edits = d.edits.filter((x) => x && isFinite(x.t0) && isFinite(x.t1) && x.t1 > x.t0 && isFinite(x.to))
          .map((x) => ({ t0: x.t0, t1: x.t1, to: Math.round(x.to) })).sort((a, b) => a.t0 - b.t0);
        this.eSeq = edits.length ? { edits, start: d.start || 0, pos0: d.pos0 || 0, loop: d.loop > 0 ? d.loop : 0 } : null;
        return;
      }
      if (d && d.type === 'eseqStop') { this.eSeq = null; return; }
      if (!d || d.type !== 'params') return;
      const p = this.p;
      const num = (v) => typeof v === 'number' && isFinite(v);
      if (num(d.retune)) p.retune = clamp(d.retune, 0, 1000);
      if (num(d.humanize)) p.humanize = clamp(d.humanize, 0, 100) / 100;
      if (num(d.mix)) p.mix = clamp(d.mix, 0, 100) / 100;
      if (num(d.transpose)) p.transpose = clamp(d.transpose, -12, 12);
      if (num(d.formant)) p.formant = clamp(d.formant, -5, 5);
      if (num(d.octave)) p.octave = clamp(d.octave, 0, 100) / 100;
      if (num(d.flex)) p.flex = clamp(d.flex, 0, 100) / 100;
      if (num(d.harm)) p.harm = clamp(d.harm, 0, 100) / 100;
      if (num(d.harmMode)) p.harmMode = clamp(Math.round(d.harmMode), 0, 4);
      if (num(d.harmKey)) p.harmKey = ((Math.round(d.harmKey) % 12) + 12) % 12;
      if (num(d.dist)) p.dist = clamp(d.dist, 0, 100) / 100;
      if (num(d.distStyle)) p.distStyle = clamp(Math.round(d.distStyle), 0, 2);
      if (num(d.synth)) p.synth = clamp(d.synth, 0, 100) / 100;
      if (num(d.vibDepth)) p.vibDepth = clamp(d.vibDepth, 0, 200);
      if (num(d.vibRate)) p.vibRate = clamp(d.vibRate, 1, 12);
      if (num(d.vibDelay)) p.vibDelay = clamp(d.vibDelay, 0, 3000) / 1000;
      if (d.synthPatch && typeof d.synthPatch === 'object') this.sy.setPatch(d.synthPatch);
      if (typeof d.bypass === 'boolean') p.bypass = d.bypass;
      if (Array.isArray(d.allowed) && d.allowed.length === 12) {
        this.allowed = d.allowed.map(Boolean);
        this.target = -1;
        this.autoT = -1;
      }
    }

    // ---------------------------------------------------------------- análise
    // O pitch é medido CENTRADO num instante (centerFull, em amostras de taxa
    // cheia). Usamos uma diferença simétrica: d(tau) = soma (x[c+j-tau/2] - x[c+j+tau/2])^2,
    // assim a estimativa vale exatamente para o instante c, qualquer que seja tau.
    // Isso importa para voz falada/rap, cujo pitch muda dezenas de semitons por segundo.
    detect(centerFull) {
      const D = this.D, W = this.W, tmax = this.tauMax;
      // a amostra decimada k foi gravada no instante k*D+(D-1) e, por causa do filtro,
      // representa a entrada de gdFull amostras antes
      const cd = Math.round((centerFull + this.gdFull - (D - 1)) / D);
      const halfW = W >> 1;
      const lo = cd - halfW - (tmax >> 1) - 1;
      const hi = cd + (W - halfW) + (tmax - (tmax >> 1)) + 1;
      if (lo < 0 || hi > this.nd || lo <= this.nd - this.dBuf.length) return 0;
      const fr = this.frame, db = this.dBuf, dm = this.dMask;
      const len = hi - lo;
      for (let i = 0; i < len; i++) fr[i] = db[(lo + i) & dm];
      const c0 = cd - lo;
      let e = 0;
      for (let j = -halfW; j < W - halfW; j++) e += fr[c0 + j] * fr[c0 + j];
      if (e < 1e-10) return 0;

      const diff = this.diff, cm = this.cmnd;
      let run = 0;
      cm[0] = 1;
      diff[0] = 0;
      for (let tau = 1; tau <= tmax; tau++) {
        const a0 = c0 - (tau >> 1) - halfW;
        const b0 = a0 + tau;
        let acc = 0;
        for (let j = 0; j < W; j++) {
          const d = fr[a0 + j] - fr[b0 + j];
          acc += d * d;
        }
        diff[tau] = acc;
        run += acc;
        cm[tau] = run > 0 ? acc * tau / run : 1;
      }

      let tau = -1;
      for (let t = this.tauMin; t < tmax; t++) {
        if (cm[t] < YIN_THRESHOLD) {
          while (t + 1 < tmax && cm[t + 1] < cm[t]) t++;
          tau = t;
          break;
        }
      }
      if (tau < 0) return 0;
      this.conf = cm[tau];

      let tauD = tau;
      const a = diff[tau - 1], b = diff[tau], c = diff[tau + 1];
      const den = a - 2 * b + c;
      if (den > 0) {
        const off = 0.5 * (a - c) / den;
        if (Math.abs(off) < 1) tauD = tau + off;
      }

      const period = this.refine(centerFull, tauD);
      const f0 = this.sr / period;
      if (!(f0 >= this.fmin * 0.95 && f0 <= this.fmax * 1.05)) return 0;
      return f0;
    }

    // Refina o período na taxa cheia (precisão de poucos cents), centrado no mesmo instante.
    refine(center, tauD) {
      const D = this.D;
      const tauF = tauD * D;
      if (D === 1) return tauF;
      const kLo = Math.max(this.Tmin - 1, Math.floor(tauF) - D);
      const kHi = Math.ceil(tauF) + D;
      const Wf = this.W * D;
      const halfW = Wf >> 1;
      const lo = center - halfW - (kHi >> 1) - 2;
      const hi = center + (Wf - halfW) + (kHi - (kHi >> 1)) + 2;
      const len = hi - lo;
      if (lo < 0 || hi > this.n || len > this.frameF.length) return tauF;
      const ib = this.inBuf, M = this.MASK, fr = this.frameF, dF = this.diffF;
      for (let i = 0; i < len; i++) fr[i] = ib[(lo + i) & M];
      const c0 = center - lo;
      let best = -1, bv = Infinity;
      for (let k = kLo; k <= kHi; k++) {
        const a0 = c0 - (k >> 1) - halfW;
        const b0 = a0 + k;
        let acc = 0;
        for (let j = 0; j < Wf; j++) {
          const d = fr[a0 + j] - fr[b0 + j];
          acc += d * d;
        }
        dF[k - kLo] = acc;
        if (acc < bv) { bv = acc; best = k; }
      }
      if (best <= kLo || best >= kHi) return tauF;
      const a = dF[best - 1 - kLo], b = dF[best - kLo], c = dF[best + 1 - kLo];
      const den = a - 2 * b + c;
      let off = 0;
      if (den > 0) off = 0.5 * (a - c) / den;
      if (Math.abs(off) > 1) off = 0;
      return best + off;
    }

    nearestNote(m) {
      const allowed = this.allowed;
      const r = Math.round(m);
      let best = -1, bd = Infinity;
      for (let k = -7; k <= 7; k++) {
        const c = r + k;
        if (!allowed[((c % 12) + 12) % 12]) continue;
        const d = Math.abs(c - m);
        if (d < bd) { bd = d; best = c; }
      }
      if (best < 0) return -1;
      const t = this.autoT;
      if (t >= 0 && t !== best && allowed[((t % 12) + 12) % 12] && Math.abs(t - m) < bd + NOTE_HYSTERESIS) {
        return t;
      }
      return best;
    }

    analyze(dt) {
      const levelDb = 10 * Math.log10(this.env + 1e-12);
      this.levelDb = levelDb;
      const center = Math.min(this.n - this.lead + 64, this.n - this.analysisAhead);
      this.aCenter = center;
      const f0 = levelDb > GATE_DB ? this.detect(center) : 0;

      if (f0 > 0) {
        const midi = 69 + 12 * Math.log2(f0 / 440);
        if (!this.voiced && this.unvoicedTime > ONSET_GAP) {
          // nova frase: a correção começa do zero (como um plugin de autotune)
          this.hist.length = 0;
          this.cS = 0;
          this.target = -1;
          this.autoT = -1;
          this.hold = 0;
        }
        this.hist.push(midi);
        if (this.hist.length > 3) this.hist.shift();
        this.voiced = true;
        this.hang = HANG_BLOCKS;
        this.unvoicedTime = 0;
      } else if (this.voiced && this.hang > 0) {
        this.hang--;
      } else {
        this.voiced = false;
        this.unvoicedTime += dt;
      }

      if (!this.voiced) { this.shift = 0; this.vibEnv = 0; return; }

      const p = this.p;
      const m = median(this.hist);
      this.midiIn = m;
      this.T0 = clamp(this.sr / (440 * Math.pow(2, (m - 69) / 12)), this.Tmin, this.Tmax);

      const auto = this.nearestNote(m);
      this.autoT = auto;
      // nota arrastada no gráfico (modo Arquivo e exportação) manda mais que a escala
      const ed = this.editAt(center, dt);
      const tgt = ed >= 0 && auto >= 0 ? ed : auto;
      if (tgt !== this.target) { this.target = tgt; this.hold = 0; }
      else this.hold += dt;

      let raw = tgt >= 0 ? tgt - m : 0;
      // Flex-Tune: só corrige quando a voz já chega perto da nota-alvo.
      // Com flex alto, notas longe do alvo (deslizes, ornamentos) passam como foram cantadas.
      // (uma nota editada sempre vai para onde foi arrastada)
      if (p.flex > 0 && raw !== 0 && tgt === auto) {
        const zone = 0.5 - 0.45 * p.flex;               // semitons corrigidos por inteiro
        const fade = 0.1 + 0.1 * (1 - p.flex);          // transição suave
        raw *= clamp(1 - (Math.abs(raw) - zone) / fade, 0, 1);
      }
      // Retune speed: tempo (ms) para chegar ~95% do alvo => constante de tempo = ms/3.
      // Humanize: em notas sustentadas a correção fica mais lenta e deixa passar o vibrato.
      let tau = p.retune / 3000;
      tau += p.humanize * 0.3 * Math.min(1, this.hold / 0.25);
      const a = tau <= 1e-4 ? 1 : 1 - Math.exp(-dt / tau);
      this.cS += a * (raw - this.cS);
      // Vibrato criado (como o "Create Vibrato" do Auto-Tune): oscilação somada à nota já
      // corrigida. Começa `vibDelay` depois do início da nota e cresce em 0,25 s; numa nota
      // nova some em ~50 ms (sem salto). A velocidade varia ±4% devagar, como um cantor.
      let vib = 0;
      if (p.vibDepth > 0 || this.vibEnv > 1e-4) {
        const u = clamp((this.hold - p.vibDelay) / 0.25, 0, 1);
        const want = p.vibDepth > 0 ? u * u * (3 - 2 * u) : 0;
        this.vibEnv = want >= this.vibEnv ? want : this.vibEnv + (1 - Math.exp(-dt / 0.05)) * (want - this.vibEnv);
        this.vibDr += 2 * Math.PI * 0.37 * dt;
        this.vibPh += 2 * Math.PI * p.vibRate * (1 + 0.04 * Math.sin(this.vibDr)) * dt;
        if (this.vibPh > 2 * Math.PI) this.vibPh -= 2 * Math.PI;
        if (this.vibDr > 2 * Math.PI) this.vibDr -= 2 * Math.PI;
        vib = (this.vibEnv * p.vibDepth / 100) * Math.sin(this.vibPh);
      } else this.vibEnv = 0;
      this.shift = clamp(this.cS + p.transpose + vib, -14, 14);
      this.midiOut = m + this.shift;
    }

    /**
     * Nota editada no gráfico para a amostra de entrada `center`, ou -1. A posição no
     * arquivo sai do quadro do contexto em que essa amostra chegou (como a faixa do coro).
     */
    editAt(center, dt) {
      const q = this.eSeq;
      if (!q) return -1;
      const len = Math.round(dt * this.sr);
      const fEnd = typeof currentFrame === 'number' ? currentFrame + len : this.n;
      const frame = fEnd - (this.n - center);
      if (frame < q.start) return -1;
      let pos = q.pos0 + (frame - q.start) / this.sr;
      if (q.loop > 0) pos %= q.loop;
      for (const e of q.edits) {
        if (e.t0 > pos) break;
        if (pos < e.t1) return e.to;
      }
      return -1;
    }

    // --------------------------------------------------------------- síntese
    readInterp(pos) {
      const i = Math.floor(pos);
      const f = pos - i;
      const b = this.inBuf, M = this.MASK;
      const xm1 = b[(i - 1) & M], x0 = b[i & M], x1 = b[(i + 1) & M], x2 = b[(i + 2) & M];
      const c1 = 0.5 * (x1 - xm1);
      const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
      const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      return ((c3 * f + c2) * f + c1) * f + x0;
    }

    // Grão com janela de Hann centrado em `om` (saída), lido em torno de `im` (entrada).
    // phi != 1 reamostra o grão => desloca os formantes sem mudar o pitch.
    addGrainAsym(im, om, Hpre, Hpost, phi, gain, ob) {
      const k0 = Math.ceil(om - Hpre), k1 = Math.floor(om + Hpost);
      const wPre = Math.PI / Hpre, wPost = Math.PI / Hpost;
      const M = this.MASK;
      for (let k = k0; k <= k1; k++) {
        const u = k - om;
        const win = 0.5 + 0.5 * Math.cos(u * (u < 0 ? wPre : wPost));
        ob[k & M] += win * gain * this.readInterp(im + u * phi);
      }
    }

    addGrain(im, om, H, phi, gain, ob) {
      const k0 = Math.ceil(om - H), k1 = Math.floor(om + H);
      const w = Math.PI / H;
      const M = this.MASK;
      for (let k = k0; k <= k1; k++) {
        const u = k - om;
        const win = 0.5 + 0.5 * Math.cos(u * w);
        ob[k & M] += win * gain * this.readInterp(im + u * phi);
      }
    }

    synthesize() {
      const phi = this.hqOn ? 1 : Math.pow(2, clamp(this.p.formant, -5, 5) / 12);
      while (this.om + this.lead <= this.n) {
        let im, H, T1, gain;
        if (this.voiced) {
          const T0 = this.T0;
          const ratio = Math.pow(2, this.shift / 12);
          T1 = T0 / ratio;
          while (this.imNext <= this.om) { this.imPrev = this.imNext; this.imNext += T0; }
          im = (this.om - this.imPrev <= this.imNext - this.om) ? this.imPrev : this.imNext;
          H = Math.min(T0 / phi, this.Tmax);
          gain = clamp(Math.sqrt(T1 / H), 0.5, 1.6);
        } else {
          H = Math.min(this.Tuv / phi, this.Tmax);
          T1 = H; // janelas de Hann com sobreposição de 50% somam exatamente 1
          im = this.om;
          gain = 1;
          this.imPrev = this.om;
          this.imNext = this.om + this.Tuv;
        }
        this.addGrain(im, this.om, H, phi, gain, this.outBuf);
        this.om += T1;
      }
      this.synthesizeOctave(phi);
      this.synthesizeHarmony(phi);
    }

    // Acorde do coro neste bloco: as teclas seguradas agora valem mais que a faixa gravada.
    // A faixa é lida na posição do áudio que está sendo sintetizado (lead amostras atrás).
    updateChord(len) {
      const frame = typeof currentFrame === 'number' ? currentFrame : this.hFrame;
      this.hFrame = frame + len;
      let ch = this.hLive;
      const q = this.hSeq;
      if (!ch.length && q && frame >= q.start) {
        let pos = q.pos0 + (frame + len - q.start - this.lead) / this.sr;
        if (q.loop > 0) pos %= q.loop;
        const out = [];
        for (const x of q.notes) {
          if (x.t > pos) break;
          if (pos < x.t + x.d) { const i = out.indexOf(x.n); if (i >= 0) out.splice(i, 1); out.push(x.n); }
        }
        ch = out;
      }
      // no máximo 4 vozes (as últimas tocadas), da mais grave para a mais aguda
      this.hChord = ch.slice(-4).sort((a, b) => a - b);
      if (this.p.harmMode === 4) this.icUpdate(len / this.sr);
    }

    /**
     * Instant Crush: escolhe o acorde do refrão pela nota cantada. Uma nota nova só troca
     * o acorde depois de durar IC_HOLD (notas de passagem não mexem no grave); no começo
     * de uma frase a troca é imediata.
     */
    icUpdate(dt) {
      if (!this.voiced) {
        if (this.unvoicedTime > ONSET_GAP) { this.icFresh = true; this.icPend = -1; }
        return;
      }
      const deg = (((Math.round(this.midiOut) - this.p.harmKey) % 12) + 12) % 12;
      const root = IC_CHORD[deg];
      if (this.icRoot < 0 || this.icFresh) { this.icRoot = root; this.icFresh = false; this.icPend = -1; return; }
      if (root === this.icRoot) { this.icPend = -1; return; }
      if (root !== this.icPend) { this.icPend = root; this.icPendT = 0; }
      this.icPendT += dt;
      if (this.icPendT >= IC_HOLD) { this.icRoot = root; this.icPend = -1; }
    }

    /**
     * Nota (MIDI) da voz k do modo Instant Crush, com a voz principal na nota n:
     * 0 = grave (fundamental ou quinta do acorde, na região logo abaixo da voz),
     * 1 = terça (dois graus da escala menor abaixo da voz), 2 = pedal (a tônica parada,
     * na oitava mais perto da voz), 3 = "crunchy" (Mi♭ ou Fá logo acima da voz, que
     * raspa no acorde: sus4 no Si♭m, sétima maior no Sol♭).
     */
    icNote(k, n) {
      const t = this.p.harmKey;
      const pc = (m) => (((m - t) % 12) + 12) % 12;
      const root = this.icRoot >= 0 ? this.icRoot : IC_CHORD[pc(n)];
      if (k === 1) {
        let m = n, d = 0;
        while (d < 2 && n - m < 12) { m--; if (IC_MINOR.indexOf(pc(m)) >= 0) d++; }
        return m;
      }
      if (k === 2) {
        let m = n - pc(n);           // tônica na oitava da voz (ou logo abaixo)
        if (n - m > 6) m += 12;      // mais perto acima (empate fica embaixo)
        return m;
      }
      if (k === 3) {
        const want = root === 8 || root === 10 ? 7 : 5;
        let m = n + 1;
        while (pc(m) !== want) m++;
        return m;
      }
      // grave: âncora no 4º grau logo abaixo da voz; fundamental leva vantagem de 1,5 st
      let anchor = n - 1;
      while (pc(anchor) !== 5) anchor--;
      let best = n - 12, bd = Infinity;
      for (let m = anchor - 12; m <= anchor + 12; m++) {
        const r = pc(m);
        let d;
        if (r === root) d = Math.abs(m - anchor) - 1.5;
        else if (r === (root + 7) % 12) d = Math.abs(m - anchor);
        else continue;
        if (m > n - 3) continue;
        if (d < bd) { bd = d; best = m; }
      }
      return best;
    }

    /**
     * Vozes do harmonizador. Graus da escala em relação à nota cantada (já afinada):
     * terça = +2; acorde = +2 e +4; coral = oitava abaixo, quinta abaixo, terça e quinta acima.
     */
    synthesizeHarmony(phi) {
      const keys = this.p.harmMode === 3;
      const steps = keys ? this.hChord : (HARM_MODES[this.p.harmMode] || HARM_MODES[2]);
      const hOm = this.hOm;
      // alta qualidade: o coro sai do Signalsmith (ver hqProcess)
      if (this.p.harm <= 0 || !steps.length || this.hqOn) {
        for (let k = 0; k < 4; k++) if (hOm[k] + this.lead <= this.n) hOm[k] = this.om;
        return;
      }
      const g0 = 0.8 / Math.sqrt(steps.length);
      for (let k = 0; k < steps.length; k++) {
        while (hOm[k] + this.lead <= this.n) {
          if (!this.voiced) { hOm[k] += this.Tuv; continue; }
          const T0 = this.T0;
          const T1lead = T0 / Math.pow(2, this.shift / 12);
          const outMidi = 69 + 12 * Math.log2(this.sr / T1lead / 440);
          let semis;
          if (keys) {
            // teclado: a voz vai exatamente para a nota tocada, trazida por oitavas para
            // perto da voz cantada (muito longe dela o timbre se desfaz)
            let h = steps[k];
            while (h - outMidi > 15) h -= 12;
            while (h - outMidi < -21) h += 12;
            semis = this.shift + (h - outMidi) + this.hDrift(k, hOm[k]);
          } else if (this.p.harmMode === 4) {
            const n = Math.round(outMidi);
            semis = this.shift + this.icNote(k, n) - n + this.hDrift(k, hOm[k]);
          } else {
            semis = this.shift + this.harmStep(Math.round(outMidi), steps[k]) + this.hDrift(k, hOm[k]);
          }
          const T1 = T0 / Math.pow(2, semis / 12);
          const im = this.epochNear(hOm[k], T0);
          const phiK = phi * Math.pow(2, this.hForm[k] / 12);
          const H = Math.min(T0 / phiK, this.Tmax);
          if (T1 > T0) {
            // voz mais grave: grão curto no pulso (como a camada de oitava), sem a
            // cauda do ciclo anterior, para a altura original não aparecer
            this.addGrainAsym(im, hOm[k], H * 0.25, H, phiK, g0 * clamp(Math.sqrt(T1 / (0.625 * H)), 0.5, 2), this.outBufH);
          } else {
            this.addGrain(im, hOm[k], H, phiK, g0 * clamp(Math.sqrt(T1 / H), 0.5, 1.6), this.outBufH);
          }
          hOm[k] += T1;
        }
      }
      for (let k = steps.length; k < 4; k++) hOm[k] = this.om;
    }

    /** Desafinação da voz k do coro no instante t (amostras), em semitons. */
    hDrift(k, t) {
      return (this.hDet[k] + 4 * Math.sin(2 * Math.PI * this.hRate[k] * t / this.sr + 1.7 * k)) / 100;
    }

    /** Semitons até `steps` graus da escala a partir da nota n (negativo = para baixo). */
    harmStep(n, steps) {
      const al = this.allowed;
      let count = 0;
      for (let i = 0; i < 12; i++) if (al[i]) count++;
      // escala cromática ou quase: intervalos da tríade maior
      if (count > 8 || count < 3) return ({ 2: 4, 4: 7, '-3': -5, '-7': -12 })[steps] || 0;
      const dir = steps < 0 ? -1 : 1;
      let st = 0, d = 0;
      while (d < Math.abs(steps) && Math.abs(st) < 24) { st += dir; if (al[(((n + st) % 12) + 12) % 12]) d++; }
      return st;
    }

    /** Pico de energia de curto prazo (janela ~T0/4) a até meio período de `c`. */
    epochNear(c, T0) {
      const ib = this.inBuf, M = this.MASK;
      const L = Math.max(2, Math.round(T0 / 8));
      const lo = Math.ceil(c - T0 / 2);
      // não passa do que já chegou: o grão lê até T0 depois do centro
      const hi = Math.min(Math.floor(c + T0 / 2), Math.floor(c + this.lead - T0 - L - 2));
      if (hi <= lo) return Math.round(c);
      let e = 0;
      for (let j = lo - L; j <= lo + L; j++) { const v = ib[j & M]; e += v * v; }
      let best = lo, bestE = e;
      for (let k = lo + 1; k <= hi; k++) {
        const vIn = ib[(k + L) & M], vOut = ib[(k - L - 1) & M];
        e += vIn * vIn - vOut * vOut;
        if (e > bestE) { bestE = e; best = k; }
      }
      return best;
    }

    // Camada extra uma oitava abaixo (o "heartbreak" do 808s: Auto-Tune + oitava + distorção).
    // Só existe nos trechos com nota; consoantes ficam só na voz principal.
    synthesizeOctave(phi) {
      if (this.p.octave <= 0) {
        // desligada: só acompanha o tempo, para religar sem acumular atraso
        if (this.om2 + this.lead <= this.n) this.om2 = this.om;
        return;
      }
      while (this.om2 + this.lead <= this.n) {
        if (this.voiced) {
          const T0 = this.T0;
          const T1 = T0 / Math.pow(2, (this.shift - 12) / 12);
          // Para descer uma oitava, cada grão precisa estar centrado no mesmo ponto de
          // cada ciclo da voz (o pulso glotal). Com marcas em fase qualquer, o grão
          // pega dois meios-ciclos e a saída continua na altura original, só
          // modulada em volume (soa como um filtro metálico). Por isso o centro é o
          // pico de energia do ciclo mais perto de om2.
          const im = this.epochNear(this.om2, T0);
          const H = Math.min(T0 / phi, this.Tmax);
          // janela assimétrica: sobe em 1/4 de período até o pulso e decai até o fim
          // do período, como o pulso de uma voz grave de verdade (sem a cauda do
          // ciclo anterior, que deixaria a altura original audível)
          this.addGrainAsym(im, this.om2, H * 0.25, H, phi, clamp(Math.sqrt(T1 / (0.625 * H)), 0.5, 2), this.outBuf2);
          this.om2 += T1;
        } else {
          this.im2Prev = this.om2;
          this.im2Next = this.om2 + this.Tuv;
          this.om2 += this.Tuv;
        }
      }
    }

    /** Filtros de cada estilo de distorção (refeitos só quando o estilo muda). */
    distSetup(style) {
      const sr = this.sr, sr2 = 2 * sr;
      // antes da não linearidade: corta graves (e, no rádio, os agudos) para a
      // distorção não embolar; depois: tira o chiado áspero (no fuzz, como uma caixa de guitarra)
      const pre = [[60, 0], [450, 3200], [180, 0]][style];
      const post = [12000, 3000, 4500][style];
      this.dsHp = makeBiquad('highpass', sr, pre[0], Math.SQRT1_2);
      this.dsLpPre = pre[1] ? makeBiquad('lowpass', sr, pre[1], Math.SQRT1_2) : null;
      this.dsAa1 = makeBiquad('lowpass', sr2, 0.42 * sr, 0.5412);
      this.dsAa2 = makeBiquad('lowpass', sr2, 0.42 * sr, 1.3066);
      this.dsLp1 = makeBiquad('lowpass', sr, Math.min(post, 0.45 * sr), 0.5412);
      this.dsLp2 = makeBiquad('lowpass', sr, Math.min(post, 0.45 * sr), 1.3066);
      this.dsStyle = style;
    }

    distShape(x, style, g) {
      if (style === 0) {
        // válvula: curva assimétrica suave (harmônicos pares, aquece sem "rasgar")
        const b = 0.25;
        return (Math.tanh(g * x + b) - Math.tanh(b)) / g;
      }
      if (style === 1) {
        // rádio/megafone: corte duro e banda estreita
        return clamp(g * x, -0.5, 0.5);
      }
      // fuzz: ganho enorme, quase onda quadrada (a voz vira guitarra, como no final de Runaway)
      const y = Math.tanh(g * x);
      return clamp(1.25 * y, -1, 1);
    }

    /** Distorção sobre a saída já afinada; o volume médio fica igual ao de antes. */
    distort(out, len) {
      const style = this.p.distStyle;
      if (style !== this.dsStyle) this.distSetup(style);
      const a0 = this.dsAmt, a1 = this.p.dist;
      let pin = 0, pout = 0;
      const gOf = (a) => style === 0 ? 1 + 8 * a : style === 1 ? 2 + 40 * a : 4 + 400 * a * a;
      let prev = this.dsPrev;
      if (!this.dsY || this.dsY.length < len) { this.dsY = new Float32Array(len); this.dsX = new Float32Array(len); this.dsW = new Float32Array(len); }
      const ys = this.dsY, xs = this.dsX, ws = this.dsW;
      // nível: compara a potência de entrada e saída (~0,3 s) e iguala
      for (let i = 0; i < len; i++) {
        const fr = (i + 1) / len;
        const amt = a0 + (a1 - a0) * fr;
        const x = out[i];
        let v = runBiquad(this.dsHp, x);
        if (this.dsLpPre) v = runBiquad(this.dsLpPre, v);
        const g = gOf(amt);
        // 2x: amostra do meio (interpolada) e a atual, filtradas na taxa dobrada
        const m = 0.5 * (prev + v);
        prev = v;
        runBiquad(this.dsAa2, runBiquad(this.dsAa1, this.distShape(m, style, g)));
        let y = runBiquad(this.dsAa2, runBiquad(this.dsAa1, this.distShape(v, style, g)));
        y = runBiquad(this.dsLp2, runBiquad(this.dsLp1, y));
        pin += x * x;
        pout += y * y;
        ys[i] = y;
        xs[i] = x;
        ws[i] = Math.min(1, amt * 4); // entra aos poucos no primeiro quarto do knob
      }
      this.dsPrev = Math.abs(prev) < 1e-20 ? 0 : prev;
      this.dsAmt = a1;
      const aP = 1 - Math.exp(-(len / this.sr) / 0.3);
      const g0 = this.dsAgc;
      if (pin > 1e-8 * len && pout > 1e-12) {
        if (this.dsPin === 0) { this.dsPin = pin / len; this.dsPout = pout / len; }
        this.dsPin += aP * (pin / len - this.dsPin);
        this.dsPout += aP * (pout / len - this.dsPout);
        if (this.dsPout > 1e-14) this.dsAgc = clamp(Math.sqrt(this.dsPin / this.dsPout), 0.02, 50);
      }
      const g1 = this.dsAgc;
      for (let i = 0; i < len; i++) {
        const g = g0 + (g1 - g0) * (i + 1) / len;
        out[i] = xs[i] + ws[i] * (ys[i] * g - xs[i]);
      }
    }

    // Synth na voz: toca a nota corrigida (com o Pitch) e redispara a cada nota nova.
    // Em 100% fica com o mesmo volume médio da voz.
    synthFollow(out, len) {
      const p = this.p, v = this.sy;
      const tgt = this.voiced ? (this.target >= 0 ? this.target + Math.round(p.transpose) : Math.round(this.midiOut)) : -1;
      const q = this.syQ;
      q.push(tgt);
      const cur = q.length > this.syDelay ? q.shift() : -1;
      const level = p.bypass ? 0 : p.synth;
      if (level <= 0 || cur < 0) {
        if (this.syNote >= 0) { v.noteOff(); this.syNote = -1; }
      } else if (cur !== this.syNote) {
        v.noteOn(cur, true);
        this.syNote = cur;
      }
      if (!v.active) { this.syG = level > 0 ? this.syG : 0; return; }
      if (this.syBuf.length < len) this.syBuf = new Float32Array(len);
      const b = this.syBuf;
      b.fill(0, 0, len);
      v.render(b, len, 1);
      const gT = level * clamp(Math.sqrt(this.pDry) / SY_REF_RMS, 0, 8);
      let g = this.syG;
      const step = (gT - g) / len;
      for (let i = 0; i < len; i++) { g += step; out[i] += g * b[i]; }
      this.syG = gT;
    }

    process(inputs, outputs) {
      const output = outputs[0];
      if (!output || output.length === 0) return true;
      const out = output[0];
      const len = out.length;
      const input = inputs[0];
      const inp = input && input.length > 0 ? input[0] : null;
      const M = this.MASK, ib = this.inBuf, D = this.D, dm = this.dMask;

      let env = this.env;
      const ea = this.envA;
      for (let i = 0; i < len; i++) {
        let x = inp ? inp[i] : 0;
        if (!(x === x)) x = 0; // NaN
        const n = this.n;
        ib[n & M] = x;
        env += ea * (x * x - env);
        const tiny = (n & 1) ? 1e-18 : -1e-18; // evita denormais em silêncio total
        let v = runBiquad(this.hpf, x + tiny);
        v = runBiquad(this.lpf1, v);
        v = runBiquad(this.lpf2, v);
        if (++this.decPhase >= D) {
          this.decPhase = 0;
          this.dBuf[this.nd & dm] = v;
          this.nd++;
        }
        this.n = n + 1;
      }
      this.env = env;

      this.analyze(len / this.sr);
      this.updateChord(len);
      this.synthesize();

      // Saída do PSOLA atrasada de `pLat` amostras (no modo de alta qualidade passa
      // ainda pelo Signalsmith/linha de atraso: mais `hqLat`). O sinal seco usa o
      // atraso total para que o dry/wet fique em fase.
      const ob = this.outBuf;
      const base = this.n - len - this.pLat;
      const baseDry = base - this.hqLat;
      const hq = this.hq;
      if (hq && this.hqPre.length < len) {
        for (const k of ['hqPre', 'hqIn', 'hqX', 'hqY', 'hqAcc']) this[k] = new Float32Array(len);
      }
      const snap = hq ? this.hqSnap() : null;
      let sd = 0, sw = 0;
      for (let i = 0; i < len; i++) {
        const idx = (base + i) & M;
        const d = ib[idx], w = ob[idx];
        sd += d * d;
        sw += w * w;
      }
      sd /= len; sw /= len;
      const aP = 1 - Math.exp(-(len / this.sr) / 0.3);
      let agcT = this.agc;
      if (sd > 1e-7 && sw > 1e-9) {
        this.pDry += aP * (sd - this.pDry);
        this.pWet += aP * (sw - this.pWet);
        if (this.pWet > 1e-12) agcT = clamp(Math.sqrt(this.pDry / this.pWet), 0.5, 2);
      }
      const mixT = this.p.bypass ? 0 : this.p.mix;
      const ob2 = this.outBuf2, oct = this.p.octave;
      let mix = this.mix, agc = this.agc, oz = this.octZ;
      const oa = this.octA, og = this.octMakeup;
      const step = (mixT - mix) / len, gStep = (agcT - agc) / len;
      const obH = this.outBufH, harm = this.p.harm;
      const hNorm = 1 / Math.sqrt(1 + 0.64 * harm * harm);
      if (hq) {
        const pre = this.hqPre, hin = this.hqIn, hOn = this.hqOn;
        for (let i = 0; i < len; i++) {
          const idx = (base + i) & M;
          agc += gStep;
          oz = (1 - oa) * ob2[idx] + oa * oz;
          const v = ob[idx] * agc;
          // antes do Signalsmith ficar pronto, o coro do PSOLA vai junto pela linha de atraso
          pre[i] = v + oct * og * oz * agc + (hOn ? 0 : harm * obH[idx] * agc);
          hin[i] = v;
          ob[idx] = 0; ob2[idx] = 0; obH[idx] = 0;
        }
        // o volume do coro e a compensação dele valem com o atraso da alta qualidade
        const HQ = this.hqHarm;
        HQ[this.hqHi] = harm;
        this.hqHi = (this.hqHi + 1) % HQ.length;
        const hd = HQ[this.hqHi], n0 = this.hqN, n1 = 1 / Math.sqrt(1 + 0.64 * hd * hd);
        this.hqProcess(pre, hin, out, len, snap);
        for (let i = 0; i < len; i++) {
          mix += step;
          const dry = ib[(baseDry + i) & M];
          // compensação do volume do coro, mudando aos poucos dentro do bloco
          const hn = n0 + (n1 - n0) * (i + 1) / len;
          let wet = out[i];
          if (hn < 0.99999) {
            wet *= hn;
            const aw = Math.abs(wet);
            if (aw > 0.8) wet = (wet < 0 ? -1 : 1) * (0.8 + 0.2 * Math.tanh((aw - 0.8) / 0.2));
          }
          out[i] = dry + mix * (wet - dry);
        }
        this.hqN = n1;
      } else {
        for (let i = 0; i < len; i++) {
          const idx = (base + i) & M;
          mix += step;
          agc += gStep;
          oz = (1 - oa) * ob2[idx] + oa * oz;
          const wet = harmLimit((ob[idx] + oct * og * oz + harm * obH[idx]) * agc, harm, hNorm);
          ob[idx] = 0;
          ob2[idx] = 0;
          obH[idx] = 0;
          const dry = ib[idx];
          out[i] = dry + mix * (wet - dry);
        }
      }
      if (!this.p.bypass && (this.p.dist > 0 || this.dsAmt > 0)) this.distort(out, len);
      else { this.dsAmt = 0; this.dsPrev = 0; this.dsPin = 0; this.dsPout = 0; this.dsAgc = 1; }
      this.synthFollow(out, len);
      this.mix = mixT;
      this.octZ = Math.abs(oz) < 1e-20 ? 0 : oz;
      this.agc = agcT;
      for (let ch = 1; ch < output.length; ch++) output[ch].set(out);

      if (++this.reportCounter >= 4) {
        this.reportCounter = 0;
        this.port.postMessage({
          type: 'pitch',
          voiced: this.voiced,
          midiIn: this.voiced ? this.midiIn : 0,
          midiOut: this.voiced ? this.midiOut : 0,
          target: this.voiced ? this.target : -1,
          auto: this.voiced ? this.autoT : -1,
          c: this.aCenter,
          conf: this.conf,
          level: this.levelDb,
        });
      }
      return true;
    }
  }

  class RecorderProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.recording = false;
      this.CHUNK = 16384;
      this.resetChunk();
      this.port.onmessage = (e) => {
        const d = e.data;
        if (!d) return;
        if (d.type === 'start') {
          this.resetChunk();
          this.recording = true;
          // `at`: quadro exato do contexto em que a gravação começa (para alinhar com o beat)
          this.startAt = typeof d.at === 'number' && isFinite(d.at) ? Math.max(0, Math.round(d.at)) : -1;
          this.port.postMessage({ type: 'started' });
        } else if (d.type === 'stop') {
          this.recording = false;
          this.flush();
          this.port.postMessage({ type: 'done' });
        }
      };
    }

    resetChunk() {
      this.L = new Float32Array(this.CHUNK);
      this.R = new Float32Array(this.CHUNK);
      this.pos = 0;
    }

    flush() {
      if (this.pos > 0) {
        const L = this.L.slice(0, this.pos), R = this.R.slice(0, this.pos);
        this.port.postMessage({ type: 'chunk', L, R }, [L.buffer, R.buffer]);
      }
      this.resetChunk();
    }

    process(inputs) {
      if (this.recording) {
        const input = inputs[0];
        if (input && input.length > 0) {
          const l = input[0], r = input[1] || input[0];
          let i0 = 0;
          if (this.startAt >= 0) {
            const frame = typeof currentFrame === 'number' ? currentFrame : 0;
            if (frame + l.length <= this.startAt) return true;
            i0 = Math.max(0, this.startAt - frame);
            this.startAt = -1;
          }
          for (let i = i0; i < l.length; i++) {
            this.L[this.pos] = l[i];
            this.R[this.pos] = r[i];
            if (++this.pos >= this.CHUNK) this.flush();
          }
        }
      }
      return true;
    }
  }

  // ================================================================ música (seção Música)
  // Efeitos para uma música inteira (estéreo). Dois estágios com o reverb (reverb-processor)
  // no meio, por envio:
  //   'music-processor' (principal): tom (Signalsmith) -> corte de subgrave -> grave -> agudo
  //     -> EQ de 5 faixas -> saturação -> compressor -> largura -> 8D -> eco
  //   'music-master': volume -> limitador (limpo, teto −1 dBFS) ou clipper (estourado, teto 0 dBFS)
  // Os dois têm atraso fixo (MU_PITCH_LAT e MU_LOOK) e o mesmo código roda ao vivo e na exportação.
  // "Original" (comparar) passa o áudio sem efeito, com o mesmo atraso.
  const MU_EQ = [60, 250, 1000, 4000, 12000];
  const MU_LIM_CEIL = Math.pow(10, -1 / 20);    // teto do limitador: −1 dBFS
  const MU_LOOK = 0.005;                         // s de antecipação do limitador
  const MU_PITCH_BLOCK = 0.12;                   // s de janela do Signalsmith (o atraso do tom)

  /** Coeficientes RBJ (biquad) para passa-altas, sino e prateleiras. */
  function rbj(type, fs, f0, Q, dB) {
    const A = Math.pow(10, dB / 40), w0 = 2 * Math.PI * Math.min(f0, fs * 0.45) / fs;
    const cs = Math.cos(w0), sn = Math.sin(w0), al = sn / (2 * Q);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }
    else {
      const sq = 2 * Math.sqrt(A) * al, sgn = type === 'low' ? -1 : 1;
      b0 = A * ((A + 1) + sgn * (A - 1) * cs + sq);
      b1 = -2 * sgn * A * ((A - 1) + sgn * (A + 1) * cs);
      b2 = A * ((A + 1) + sgn * (A - 1) * cs - sq);
      a0 = (A + 1) - sgn * (A - 1) * cs + sq;
      a1 = 2 * sgn * ((A - 1) - sgn * (A + 1) * cs);
      a2 = (A + 1) - sgn * (A - 1) * cs - sq;
    }
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  }

  /** Biquad estéreo (forma transposta II); `on` = false passa direto. */
  class StereoBiquad {
    constructor() { this.c = [1, 0, 0, 0, 0]; this.z = new Float64Array(4); this.on = false; this.key = ''; }
    set(type, fs, f0, Q, dB) {
      const key = type + f0.toFixed(2) + '|' + dB.toFixed(3);
      if (key === this.key) return;
      this.key = key;
      if (type !== 'hp' && Math.abs(dB) < 0.005) { this.on = false; this.z.fill(0); return; }
      this.c = rbj(type, fs, f0, Q, dB);
      this.on = true;
    }
    run(L, R, n) {
      if (!this.on) return;
      const [b0, b1, b2, a1, a2] = this.c, z = this.z;
      let z0 = z[0], z1 = z[1], z2 = z[2], z3 = z[3];
      for (let i = 0; i < n; i++) {
        const xl = L[i], yl = b0 * xl + z0;
        z0 = b1 * xl - a1 * yl + z1; z1 = b2 * xl - a2 * yl; L[i] = yl;
        const xr = R[i], yr = b0 * xr + z2;
        z2 = b1 * xr - a1 * yr + z3; z3 = b2 * xr - a2 * yr; R[i] = yr;
      }
      z[0] = z0; z[1] = z1; z[2] = z2; z[3] = z3;
    }
  }

  /** log(cosh(x)) sem estourar para |x| grande (integral de tanh, para a saturação sem serrilhado). */
  function lncosh(x) { const a = Math.abs(x); return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2; }

  const MU_DEFAULTS = {
    semis: 0, bass: 0, bassFreq: 60, treble: 0, eq: [0, 0, 0, 0, 0], drive: 0, comp: 0,
    width: 100, eightD: 0, eightRate: 0.12, echoMix: 0, echoTime: 350, echoFb: 35,
  };

  class MusicProcessor extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const sr = sampleRate;
      this.sr = sr;
      this.p = Object.assign({}, MU_DEFAULTS);
      this.bypass = false;
      this.wz = 1;                 // 1 = com efeitos, 0 = original (transição de 20 ms)
      // corte abaixo de 16 Hz, só com o grave aumentado (o reforço não gasta volume com o que não se ouve)
      this.hp = new StereoBiquad();
      this.hp.set('hp', sr, 16, 0.707, 0);
      this.hp.on = false;
      this.bass = new StereoBiquad();
      this.treble = new StereoBiquad();
      this.eq = MU_EQ.map(() => new StereoBiquad());
      this.cs = { drive: 0, comp: 0, width: 1, eightD: 0 };  // valores suavizados
      this.adL = 0; this.adR = 0; // entrada anterior da saturação (ADAA)
      this.env = 0;              // detector do compressor (potência)
      this.gr = 0;               // redução de ganho atual (dB)
      this.lpL = 0; this.lpR = 0; // filtro do 8D (som "atrás")
      // eco ping-pong
      let n = 1;
      while (n < 2.1 * sr) n <<= 1;
      this.eL = new Float32Array(n); this.eR = new Float32Array(n); this.eM = n - 1; this.ew = 0;
      this.eT = 0.35 * sr; this.efl = 0; this.efr = 0;
      // 8D: hora na música (s de saída) = (quadro - start) / sr + pos0
      this.start = 0; this.pos0 = 0;
      // tom: linha de atraso fixa (o original e o tom 0 saem com o mesmo atraso do Signalsmith)
      const B = Math.round(MU_PITCH_BLOCK * sr);
      this.lat = B;
      let m = 1;
      while (m < B + 256) m <<= 1;
      this.dL = new Float32Array(m); this.dR = new Float32Array(m); this.dM = m - 1; this.dw = 0;
      this.pz = 0; this.ss = null; this.ssIdle = true; this.ssWarm = 0; this.ssSemis = NaN;
      this.YL = new Float32Array(128); this.YR = new Float32Array(128);
      this.XL = new Float32Array(128); this.XR = new Float32Array(128);
      this.frame = 0;
      this.port.onmessage = (e) => this.onMsg(e.data);
      const o = options && options.processorOptions;
      if (o && o.params) this.setParams(o.params);
      if (o && o.pos) { this.start = o.pos.start || 0; this.pos0 = o.pos.pos0 || 0; }
      if (o && o.bypass) { this.bypass = true; this.wz = 0; }
      // começa já nos valores pedidos (a exportação não pode começar com uma transição)
      const cs = this.cs, p = this.p;
      cs.drive = p.drive; cs.comp = p.comp; cs.width = p.width / 100; cs.eightD = p.eightD / 100;
      this.loadPitch(B);
    }

    loadPitch(B) {
      const fail = (e) => this.port.postMessage({ type: 'ready', ok: false, latency: this.lat, err: String(e || '') });
      if (typeof SignalsmithStretch !== 'function') { fail('sem Signalsmith'); return; }
      SignalsmithStretch().then((m) => {
        m._main();
        m._configure(2, B, Math.floor(B / 4), false);
        m._reset();
        const ptr = m._setBuffers(2, 128) >> 2;
        const lat = m._inputLatency() + m._outputLatency();
        if (lat !== B) { fail('atraso ' + lat); return; }
        this.ss = { m, ptr, h: null };
        this.port.postMessage({ type: 'ready', ok: true, latency: this.lat });
      }, fail);
    }

    onMsg(d) {
      if (!d) return;
      if (d.type === 'params') this.setParams(d);
      else if (d.type === 'bypass') this.bypass = !!d.on;
      else if (d.type === 'pos') { this.start = d.start; this.pos0 = d.pos0; }
    }

    setParams(d) {
      const p = this.p;
      for (const k of Object.keys(MU_DEFAULTS)) if (d[k] !== undefined) p[k] = k === 'eq' ? d.eq.slice(0, 5) : d[k];
      const sr = this.sr;
      this.bass.set('peak', sr, clamp(p.bassFreq, 20, 200), 0.7, clamp(p.bass, -24, 24));
      if ((p.bass > 0) !== this.hp.on) { this.hp.on = p.bass > 0; this.hp.z.fill(0); }
      this.treble.set('high', sr, 7000, 0.707, clamp(p.treble, -24, 24));
      for (let k = 0; k < 5; k++) this.eq[k].set('peak', sr, MU_EQ[k], k === 0 ? 0.8 : 1, clamp(p.eq[k] || 0, -24, 24));
    }

    /** Passa n amostras estéreo pelo Signalsmith (buffers de 128). */
    ssRun(L, R, n) {
      const s = this.ss, m = s.m;
      let h = s.h;
      if (!h || h.buffer !== m.HEAP8.buffer) h = s.h = new Float32Array(m.HEAP8.buffer);
      const P = s.ptr;
      for (let i = 0; i < n; i++) { h[P + i] = L[i]; h[P + 128 + i] = R[i]; }
      m._process(n, n);
      if (h.buffer !== m.HEAP8.buffer) h = s.h = new Float32Array(m.HEAP8.buffer);
      for (let i = 0; i < n; i++) { this.YL[i] = h[P + 256 + i]; this.YR[i] = h[P + 384 + i]; }
    }

    process(inputs, outputs) {
      const out = outputs[0];
      if (!out || out.length === 0) return true;
      const oL = out[0], oR = out[1] || out[0];
      const n = oL.length;
      const inp = inputs[0];
      const iL = inp && inp.length ? inp[0] : null, iR = inp && inp.length > 1 ? inp[1] : iL;
      const sr = this.sr, p = this.p;
      const XL = this.XL, XR = this.XR;
      // ---- linha de atraso fixa (original e tom 0)
      const dL = this.dL, dR = this.dR, dM = this.dM, lat = this.lat;
      let w = this.dw;
      for (let i = 0; i < n; i++) {
        const l = iL ? iL[i] : 0, r = iR ? iR[i] : 0;
        dL[w] = l; dR[w] = r;
        XL[i] = dL[(w - lat) & dM]; XR[i] = dR[(w - lat) & dM];
        w = (w + 1) & dM;
      }
      this.dw = w;
      const dryL = oL, dryR = oR;   // o original atrasado fica na saída até o fim
      dryL.set(XL); if (oR !== oL) dryR.set(XR);
      // ---- tom (troca suave entre a linha de atraso e o Signalsmith)
      const semis = this.bypass ? 0 : p.semis;
      if (this.ss && (semis !== 0 || this.pz > 0)) {
        const s = this.ss;
        if (this.ssIdle) { s.m._reset(); this.ssIdle = false; this.ssWarm = 0; this.ssSemis = NaN; }
        if (semis !== 0 && semis !== this.ssSemis) { s.m._setTransposeSemitones(semis, 0); this.ssSemis = semis; }
        const sL = this.tL || (this.tL = new Float32Array(128)), sR = this.tR || (this.tR = new Float32Array(128));
        let r = (this.dw - n) & dM;
        for (let i = 0; i < n; i++) { sL[i] = dL[r]; sR[i] = dR[r]; r = (r + 1) & dM; }
        this.ssRun(sL, sR, n);
        this.ssWarm += n;
        const tgt = semis !== 0 && this.ssWarm >= 2 * lat ? 1 : 0;
        const dz = 1 / (0.02 * sr);
        let z = this.pz;
        for (let i = 0; i < n; i++) {
          z = tgt > z ? Math.min(tgt, z + dz) : Math.max(tgt, z - dz);
          XL[i] += z * (this.YL[i] - XL[i]); XR[i] += z * (this.YR[i] - XR[i]);
        }
        this.pz = z;
        if (z === 0 && semis === 0) this.ssIdle = true;
      }
      // ---- equalização
      this.hp.run(XL, XR, n);
      this.bass.run(XL, XR, n);
      this.treble.run(XL, XR, n);
      for (const f of this.eq) f.run(XL, XR, n);
      // ---- parâmetros suavizados por bloco (~20 ms)
      const cs = this.cs, a = 1 - Math.exp(-n / (0.02 * sr));
      cs.drive += (p.drive - cs.drive) * a; if (Math.abs(p.drive - cs.drive) < 1e-3) cs.drive = p.drive;
      cs.comp += (p.comp - cs.comp) * a; if (Math.abs(p.comp - cs.comp) < 1e-3) cs.comp = p.comp;
      cs.width += (p.width / 100 - cs.width) * a; if (Math.abs(p.width / 100 - cs.width) < 1e-4) cs.width = p.width / 100;
      cs.eightD += (p.eightD / 100 - cs.eightD) * a; if (Math.abs(p.eightD / 100 - cs.eightD) < 1e-4) cs.eightD = p.eightD / 100;
      // ---- saturação: tanh com o ganho de entrada k; o nível de −12 dBFS continua igual
      if (cs.drive > 0) {
        const k = 1 + cs.drive / 100 * 9, c = 0.25 * k / Math.tanh(0.25 * k) / k;
        let xl0 = this.adL, xr0 = this.adR;
        for (let i = 0; i < n; i++) {
          const ul = k * XL[i], ur = k * XR[i], dl = ul - xl0, dr = ur - xr0;
          // antiderivada (ADAA): média de tanh entre a amostra anterior e a atual, menos serrilhado
          const yl = Math.abs(dl) > 1e-5 ? (lncosh(ul) - lncosh(xl0)) / dl : Math.tanh((ul + xl0) / 2);
          const yr = Math.abs(dr) > 1e-5 ? (lncosh(ur) - lncosh(xr0)) / dr : Math.tanh((ur + xr0) / 2);
          xl0 = ul; xr0 = ur;
          XL[i] = yl * c; XR[i] = yr * c;
        }
        this.adL = xl0; this.adR = xr0;
      } else { this.adL = 0; this.adR = 0; }
      // ---- compressor estéreo (um ganho para os dois lados)
      if (cs.comp > 0 || Math.abs(this.gr) > 0.01) {
        const q = cs.comp / 100;
        const T = -6 - 24 * q, Rt = 1.5 + 4.5 * q, knee = 6, mk = -T * (1 - 1 / Rt) * 0.45;
        const at = Math.exp(-1 / (0.01 * sr)), rl = Math.exp(-1 / (0.15 * sr));
        let env = this.env, gr = this.gr;
        for (let i = 0; i < n; i++) {
          const pw = Math.max(XL[i] * XL[i], XR[i] * XR[i]);
          env = pw > env ? at * env + (1 - at) * pw : rl * env + (1 - rl) * pw;
          const lv = 10 * Math.log10(env + 1e-12);
          let tg = 0;
          if (q > 0) {
            const o = lv - T;
            if (o > knee / 2) tg = -o * (1 - 1 / Rt);
            else if (o > -knee / 2) tg = -(1 - 1 / Rt) * (o + knee / 2) * (o + knee / 2) / (2 * knee);
            tg += mk * Math.min(1, q * 4);
          }
          gr += (tg - gr) * 0.002;
          const g = Math.pow(10, gr / 20);
          XL[i] *= g; XR[i] *= g;
        }
        this.env = env; this.gr = gr;
      }
      // ---- largura (meio/lados)
      if (cs.width !== 1) {
        const wd = cs.width;
        for (let i = 0; i < n; i++) {
          const m = (XL[i] + XR[i]) * 0.5, sd = (XL[i] - XR[i]) * 0.5 * wd;
          XL[i] = m + sd; XR[i] = m - sd;
        }
      }
      // ---- 8D: o som gira em volta da cabeça (posição pela hora da música: igual ao vivo e na exportação)
      const fr = typeof currentFrame === 'number' ? currentFrame : this.frame;
      if (cs.eightD > 0) {
        const amt = cs.eightD, rate = clamp(p.eightRate, 0.02, 2);
        const t0 = (fr - lat - this.start) / sr + this.pos0;
        const lpA = Math.exp(-2 * Math.PI * 3500 / sr);
        let ll = this.lpL, lr = this.lpR;
        for (let i = 0; i < n; i++) {
          const th = 2 * Math.PI * rate * (t0 + i / sr);
          const pan = Math.sin(th), back = Math.max(0, -Math.cos(th));
          const m = (XL[i] + XR[i]) * 0.5;
          const ang = (pan + 1) * Math.PI / 4;
          let l = XL[i] * (1 - amt) + amt * Math.SQRT2 * Math.cos(ang) * m;
          let r = XR[i] * (1 - amt) + amt * Math.SQRT2 * Math.sin(ang) * m;
          // atrás da cabeça o som fica mais abafado
          ll = lpA * ll + (1 - lpA) * l; lr = lpA * lr + (1 - lpA) * r;
          const b = amt * back * 0.6;
          XL[i] = l + b * (ll - l); XR[i] = r + b * (lr - r);
        }
        this.lpL = ll; this.lpR = lr;
      }
      // ---- eco ping-pong
      const em = p.echoMix / 100;
      if (em > 0 || this.efl !== 0 || this.efr !== 0) {
        const eL = this.eL, eR = this.eR, eM = this.eM, fb = clamp(p.echoFb / 100, 0, 0.9);
        const tgt = clamp(p.echoTime, 20, 2000) / 1000 * sr;
        const lpA = Math.exp(-2 * Math.PI * 5000 / sr);
        let ew = this.ew, T = this.eT, fl = this.efl, fr2 = this.efr, quiet = true;
        for (let i = 0; i < n; i++) {
          T += (tgt - T) * 0.0005;
          const rp = ew - T, i0 = Math.floor(rp), f = rp - i0;
          const yl = eL[i0 & eM] + f * (eL[(i0 + 1) & eM] - eL[i0 & eM]);
          const yr = eR[i0 & eM] + f * (eR[(i0 + 1) & eM] - eR[i0 & eM]);
          fl = lpA * fl + (1 - lpA) * yl; fr2 = lpA * fr2 + (1 - lpA) * yr;
          const send = (XL[i] + XR[i]) * 0.5 * em;
          eL[ew] = send + fb * fr2;     // esquerda recebe a direita: o eco pula de um lado para o outro
          eR[ew] = fb * fl;
          XL[i] += yl; XR[i] += yr;
          if (Math.abs(yl) > 1e-6 || Math.abs(yr) > 1e-6 || send !== 0) quiet = false;
          ew = (ew + 1) & eM;
        }
        this.ew = ew; this.eT = T;
        if (quiet && em === 0) { fl = 0; fr2 = 0; }
        this.efl = fl; this.efr = fr2;
      }
      // ---- original x efeitos (transição de 20 ms)
      const tz = this.bypass ? 0 : 1, dz = 1 / (0.02 * sr);
      let z = this.wz;
      if (z === 1 && tz === 1) { oL.set(XL); if (oR !== oL) oR.set(XR); }
      else if (!(z === 0 && tz === 0)) {
        for (let i = 0; i < n; i++) {
          z = tz > z ? Math.min(tz, z + dz) : Math.max(tz, z - dz);
          oL[i] = dryL[i] + z * (XL[i] - dryL[i]);
          if (oR !== oL) oR[i] = dryR[i] + z * (XR[i] - dryR[i]);
        }
      }
      this.wz = z;
      this.frame += n;
      return true;
    }
  }

  /** Clipper do modo estourado: linear até 0,85 e depois satura até no máximo 1 (0 dBFS). */
  function muClip(v) {
    const av = Math.abs(v);
    return av <= 0.85 ? v : (v < 0 ? -1 : 1) * (0.85 + 0.15 * Math.tanh((av - 0.85) / 0.15));
  }

  // coeficientes de interpolação para 1/4, 1/2 e 3/4 entre os pontos 3 e 4 de 8 (Lanczos a=4)
  const MU_ISP = [0.25, 0.5, 0.75].map((fr) => {
    const k = new Float64Array(8);
    let s = 0;
    for (let j = 0; j < 8; j++) {
      const x = j - 3 - fr;
      const sc = (v) => (Math.abs(v) < 1e-9 ? 1 : Math.sin(Math.PI * v) / (Math.PI * v));
      k[j] = sc(x) * sc(x / 4);
      s += k[j];
    }
    for (let j = 0; j < 8; j++) k[j] /= s;
    return k;
  });

  class MusicMaster extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const sr = sampleRate;
      this.sr = sr;
      this.W = Math.max(1, Math.round(MU_LOOK * sr));
      let m = 1;
      while (m < this.W + 256) m <<= 1;
      this.bL = new Float32Array(m); this.bR = new Float32Array(m); this.bM = m - 1; this.bw = 0;
      // limitador: ganho pedido -> mínimo na janela de antecipação -> média na mesma janela
      this.req = new Float32Array(m);
      this.mq = new Int32Array(m); this.mh = 0; this.mt = 0;    // fila do mínimo (índices)
      this.avg = new Float32Array(m); this.sum = this.W;        // média móvel (começa em 1)
      for (let i = 0; i < m; i++) { this.req[i] = 1; this.avg[i] = 1; }
      this.n = 0;
      this.g = 1;
      this.vol = 1; this.volT = 1;
      this.mode = 'limit'; this.mz = 0;   // 0 = limitador, 1 = clipper
      this.bypass = false; this.wz = 1;
      this.rel = Math.exp(-1 / (0.08 * sr));
      this.port.onmessage = (e) => this.onMsg(e.data);
      const o = options && options.processorOptions;
      if (o && o.params) this.onMsg(Object.assign({ type: 'params' }, o.params));
      if (o && o.bypass) { this.bypass = true; this.wz = 0; }
      this.vol = this.volT; this.mz = this.mode === 'clip' ? 1 : 0;
    }

    onMsg(d) {
      if (!d) return;
      if (d.type === 'params') {
        if (d.volume !== undefined) this.volT = Math.pow(10, clamp(d.volume, -30, 30) / 20);
        if (d.loud !== undefined) this.mode = d.loud === 'clip' ? 'clip' : 'limit';
      } else if (d.type === 'bypass') this.bypass = !!d.on;
    }

    process(inputs, outputs) {
      const out = outputs[0];
      if (!out || out.length === 0) return true;
      const oL = out[0], oR = out[1] || out[0];
      const n = oL.length;
      const inp = inputs[0];
      const iL = inp && inp.length ? inp[0] : null, iR = inp && inp.length > 1 ? inp[1] : iL;
      const W = this.W, M = this.bM, bL = this.bL, bR = this.bR, req = this.req, mq = this.mq, avg = this.avg;
      const dz = 1 / (0.02 * this.sr), va = 1 - Math.exp(-1 / (0.02 * this.sr));
      const mt = this.mode === 'clip' ? 1 : 0, bt = this.bypass ? 0 : 1;
      let w = this.bw, g = this.g, vol = this.vol, mz = this.mz, wz = this.wz, mh = this.mh, mtl = this.mt, sum = this.sum, cnt = this.n;
      for (let i = 0; i < n; i++) {
        vol += (this.volT - vol) * va;
        const xl = iL ? iL[i] : 0, xr = iR ? iR[i] : 0;
        bL[w] = xl; bR[w] = xr;
        // ganho que este quadro pede para não passar do teto
        // pico entre amostras: interpola 1/4, 1/2 e 3/4 entre os quadros w-4 e w-3 (seno
        // cardinal com janela, 8 pontos), para o pico real depois da conversão também
        // ficar abaixo do teto
        let pk = Math.max(Math.abs(xl), Math.abs(xr));
        for (let f = 0; f < 3; f++) {
          const k = MU_ISP[f];
          let sl = 0, sr2 = 0;
          for (let j = 0; j < 8; j++) { const q = (w - 7 + j) & M; sl += k[j] * bL[q]; sr2 += k[j] * bR[q]; }
          const a2 = Math.max(Math.abs(sl), Math.abs(sr2));
          if (a2 * 1.06 > pk) pk = a2 * 1.06;   // folga para o erro da interpolação curta
        }
        pk *= vol;
        const rq = pk > MU_LIM_CEIL ? MU_LIM_CEIL / pk : 1;
        req[w] = rq;
        while (mtl !== mh && req[mq[(mtl - 1) & M]] >= rq) mtl = (mtl - 1) & M;
        mq[mtl] = w; mtl = (mtl + 1) & M;
        while (((w - mq[mh]) & M) >= W) mh = (mh + 1) & M;
        const mn = req[mq[mh]];
        // média das últimas W saídas do mínimo: nunca passa do ganho pedido por nenhum quadro da janela
        sum += mn - avg[(w - W) & M];
        avg[w] = mn;
        const a = Math.min(1, sum / W);
        g = a < g ? a : a + (g - a) * this.rel;
        const r = (w - W + 1) & M;     // quadro que sai agora (W - 1 de atraso... alinhado com a média)
        const dl = bL[r], dr = bR[r];
        let yl = dl * vol, yr = dr * vol;
        const ll = yl * g, lr = yr * g;
        mz = mt > mz ? Math.min(mt, mz + dz) : Math.max(mt, mz - dz);
        if (mz > 0) { yl = ll + mz * (muClip(yl) - ll); yr = lr + mz * (muClip(yr) - lr); } else { yl = ll; yr = lr; }
        wz = bt > wz ? Math.min(bt, wz + dz) : Math.max(bt, wz - dz);
        oL[i] = dl + wz * (yl - dl);
        if (oR !== oL) oR[i] = dr + wz * (yr - dr);
        w = (w + 1) & M;
        cnt++;
      }
      this.bw = w; this.g = g; this.vol = vol; this.mz = mz; this.wz = wz; this.mh = mh; this.mt = mtl; this.sum = sum; this.n = cnt;
      return true;
    }
  }

  registerProcessor('autotune-processor', AutotuneProcessor);
  registerProcessor('recorder-processor', RecorderProcessor);
  registerProcessor('moog-processor', MoogProcessor);
  registerProcessor('reverb-processor', ReverbProcessor);
  registerProcessor('clean-processor', CleanProcessor);
  registerProcessor('music-processor', MusicProcessor);
  registerProcessor('music-master', MusicMaster);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { autotuneWorkletSource };
}
