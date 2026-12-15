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
 */
function autotuneWorkletSource() {
  'use strict';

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
      this.latency = Math.ceil(this.lead + this.Tmax) + 2;

      // Período usado em trechos sem pitch (consoantes, respiração): 6 ms
      this.Tuv = Math.max(32, Math.round(sr * 0.006));

      let size = 1;
      while (size < 8 * (this.latency + 2 * this.Tmax)) size <<= 1;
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

      // Talkbox: um sintetizador (onda dente-de-serra) toca a nota já afinada e a
      // boca (o envelope de formantes da voz, medido por LPC) dá forma a ele, como
      // o tubo de um talkbox de verdade. pBuf guarda, por amostra de saída, o
      // período da nota (0 = sem nota); h1/h2 são as razões das vozes de harmonia.
      this.pBuf = new Float32Array(size);
      this.h1Buf = new Float32Array(size);
      this.h2Buf = new Float32Array(size);
      this.tbP = Math.max(16, Math.min(40, Math.round(sr / 1500)));  // ordem do LPC
      // janela de análise ~25 ms, centrada no instante que está saindo (a entrada
      // seca já chegou até `latency` amostras à frente)
      this.tbN = 2 * Math.min(Math.round(0.0125 * sr), this.latency - 130);
      this.tbWin = new Float64Array(this.tbN);
      let w2 = 0;
      for (let i = 0; i < this.tbN; i++) { this.tbWin[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / this.tbN); w2 += this.tbWin[i] * this.tbWin[i]; }
      this.tbW2 = w2;
      this.tbEp = 0;      // potência do resíduo da predição (por amostra) do bloco atual
      this.tbEpPrev = 0;
      this.tbSw = 0;      // potências médias (voz e talkbox) para igualar o nível devagar
      this.tbSt = 0;
      this.tbFrame = new Float64Array(this.tbN);
      this.tbR = new Float64Array(this.tbP + 1);
      this.tbA = new Float64Array(this.tbP + 1);
      this.tbTmp = new Float64Array(this.tbP + 1);
      this.tbK = new Float64Array(this.tbP + 1);     // reflexões do bloco atual
      this.tbKPrev = new Float64Array(this.tbP + 1); // do bloco anterior (interpolação)
      this.tbB = new Float64Array(this.tbP + 1);     // estado do filtro em treliça
      this.tbLag = new Float64Array(this.tbP + 1);   // janela de atraso (alarga os formantes)
      for (let i = 0; i <= this.tbP; i++) { const w = 2 * Math.PI * 60 * i / sr; this.tbLag[i] = Math.exp(-0.5 * w * w); }
      this.tbPh = [0, 0, 0];
      this.tbVg = 0;          // portão "tem nota" suavizado
      this.tbVgA = 1 - Math.exp(-1 / (0.006 * sr));
      this.tbLastP = sr / 220;
      this.tbG = 0;           // ganho que iguala o nível do talkbox ao da voz
      this.tbWet = new Float32Array(256);
      this.tbY = new Float32Array(256);
      this.tbGate = new Float32Array(256);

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
        talk: 0,          // 0..1 quanto da voz vira talkbox
        talkHarm: 0,      // 0 = só a melodia, 1 = + terça, 2 = + terça e quinta
        dist: 0,          // 0..1 distorção
        distStyle: 2,     // 0 = leve (válvula), 1 = rádio, 2 = fuzz (guitarra)
      };
      this.allowed = new Array(12).fill(true);

      // Parâmetros iniciais podem vir no construtor (renderização offline começa
      // antes de qualquer mensagem chegar pela porta).
      const init = options && options.processorOptions && options.processorOptions.params;
      if (init) this.onMessage(Object.assign({}, init, { type: 'params' }));

      this.port.onmessage = (e) => this.onMessage(e.data);
      this.port.postMessage({ type: 'ready', latency: this.latency, sampleRate: sr });
    }

    onMessage(d) {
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
      if (num(d.talk)) p.talk = clamp(d.talk, 0, 100) / 100;
      if (num(d.talkHarm)) p.talkHarm = clamp(Math.round(d.talkHarm), 0, 2);
      if (num(d.dist)) p.dist = clamp(d.dist, 0, 100) / 100;
      if (num(d.distStyle)) p.distStyle = clamp(Math.round(d.distStyle), 0, 2);
      if (typeof d.bypass === 'boolean') p.bypass = d.bypass;
      if (Array.isArray(d.allowed) && d.allowed.length === 12) {
        this.allowed = d.allowed.map(Boolean);
        this.target = -1;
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
      const t = this.target;
      if (t >= 0 && t !== best && allowed[((t % 12) + 12) % 12] && Math.abs(t - m) < bd + NOTE_HYSTERESIS) {
        return t;
      }
      return best;
    }

    analyze(dt) {
      const levelDb = 10 * Math.log10(this.env + 1e-12);
      this.levelDb = levelDb;
      const center = Math.min(this.n - this.lead + 64, this.n - this.analysisAhead);
      const f0 = levelDb > GATE_DB ? this.detect(center) : 0;

      if (f0 > 0) {
        const midi = 69 + 12 * Math.log2(f0 / 440);
        if (!this.voiced && this.unvoicedTime > ONSET_GAP) {
          // nova frase: a correção começa do zero (como um plugin de autotune)
          this.hist.length = 0;
          this.cS = 0;
          this.target = -1;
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

      if (!this.voiced) { this.shift = 0; return; }

      const p = this.p;
      const m = median(this.hist);
      this.midiIn = m;
      this.T0 = clamp(this.sr / (440 * Math.pow(2, (m - 69) / 12)), this.Tmin, this.Tmax);

      const tgt = this.nearestNote(m);
      if (tgt !== this.target) { this.target = tgt; this.hold = 0; }
      else this.hold += dt;

      let raw = tgt >= 0 ? tgt - m : 0;
      // Flex-Tune: só corrige quando a voz já chega perto da nota-alvo.
      // Com flex alto, notas longe do alvo (deslizes, ornamentos) passam como foram cantadas.
      if (p.flex > 0 && raw !== 0) {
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
      this.shift = clamp(this.cS + p.transpose, -14, 14);
      this.midiOut = m + this.shift;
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
      const phi = Math.pow(2, clamp(this.p.formant, -5, 5) / 12);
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
        this.markPeriod(this.om, T1, this.voiced ? T1 : 0);
        this.om += T1;
      }
      this.synthesizeOctave(phi);
    }

    /** Anota o período da nota de saída em [from, from + len) para o talkbox. */
    markPeriod(from, len, T1) {
      const M = this.MASK, pb = this.pBuf;
      let r1 = 1, r2 = 1;
      if (T1 > 0) {
        const n = Math.round(69 + 12 * Math.log2(this.sr / T1 / 440));
        r1 = Math.pow(2, this.harmStep(n, 2) / 12);
        r2 = Math.pow(2, this.harmStep(n, 4) / 12);
      }
      const a = Math.ceil(from), b = Math.ceil(from + len);
      for (let k = a; k < b; k++) { pb[k & M] = T1; this.h1Buf[k & M] = r1; this.h2Buf[k & M] = r2; }
    }

    /** Semitons até `steps` graus acima na escala (terça = 2, quinta = 4). */
    harmStep(n, steps) {
      const al = this.allowed;
      let count = 0;
      for (let i = 0; i < 12; i++) if (al[i]) count++;
      // escala cromática ou quase: usa os intervalos da tríade maior
      if (count > 8 || count < 3) return steps === 2 ? 4 : 7;
      let st = 0, d = 0;
      while (d < steps && st < 12) { st++; if (al[(((n + st) % 12) + 12) % 12]) d++; }
      return st;
    }

    /** Reflexões (LPC por Levinson-Durbin) da voz seca centrada em `center`. */
    talkAnalyze(center) {
      const N = this.tbN, P = this.tbP, ib = this.inBuf, M = this.MASK;
      const fr = this.tbFrame, w = this.tbWin, r = this.tbR, a = this.tbA, t = this.tbTmp, k = this.tbK;
      const start = Math.round(center - N / 2);
      let prev = ib[(start - 1) & M];
      for (let i = 0; i < N; i++) {
        const x = ib[(start + i) & M];
        fr[i] = (x - 0.94 * prev) * w[i]; // pré-ênfase: os formantes agudos também contam
        prev = x;
      }
      for (let lag = 0; lag <= P; lag++) {
        let acc = 0;
        for (let i = lag; i < N; i++) acc += fr[i] * fr[i - lag];
        r[lag] = acc * this.tbLag[lag];
      }
      for (let i = 0; i <= P; i++) k[i] = 0;
      this.tbEp = 0;
      if (r[0] < 1e-9) return;
      r[0] *= 1.0001;
      let E = r[0];
      a[0] = 1;
      for (let i = 1; i <= P; i++) a[i] = 0;
      for (let m = 1; m <= P; m++) {
        let acc = r[m];
        for (let i = 1; i < m; i++) acc += a[i] * r[m - i];
        const km = clamp(-acc / E, -0.995, 0.995);
        k[m] = km;
        for (let i = 1; i < m; i++) t[i] = a[i] + km * a[m - i];
        for (let i = 1; i < m; i++) a[i] = t[i];
        a[m] = km;
        E *= 1 - km * km;
        if (E <= 0) break;
      }
      this.tbEp = Math.max(0, E) / this.tbW2;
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

    /** Troca a voz pelo talkbox nos trechos com nota (consoantes passam). */
    talkbox(wet, base, len, talk) {
      const M = this.MASK, sr = this.sr, P = this.tbP;
      const kp = this.tbKPrev, kc = this.tbK, bs = this.tbB;
      kp.set(kc);
      this.tbEpPrev = this.tbEp;
      this.talkAnalyze(base + len / 2);
      // A excitação leva a potência do resíduo da predição: assim a saída do filtro
      // já acompanha o volume da voz amostra a amostra, sem saltos entre blocos.
      const ea0 = Math.sqrt(this.tbEpPrev), ea1 = Math.sqrt(this.tbEp);
      if (this.tbY.length < len) { this.tbY = new Float32Array(len); this.tbGate = new Float32Array(len); }
      const y = this.tbY, gate = this.tbGate;
      const harm = this.p.talkHarm;
      const hl = harm > 0 ? 0.6 : 0;
      const cNorm = Math.sqrt(3 / (1 + harm * hl * hl)); // dente-de-serra tem RMS 1/√3
      const ph = this.tbPh;
      let vg = this.tbVg;
      const vgA = this.tbVgA;
      let pw = 0, pt = 0;
      for (let i = 0; i < len; i++) {
        const idx = (base + i) & M;
        const T = this.pBuf[idx];
        this.pBuf[idx] = 0;
        vg += vgA * ((T > 0 ? 1 : 0) - vg);
        gate[i] = vg;
        if (T > 0) this.tbLastP = T;
        const f0 = sr / this.tbLastP;
        // dente-de-serra com PolyBLEP (sem serrilhado audível)
        let c = 0;
        for (let v = 0; v < 3; v++) {
          if (v === 1 && harm < 1) break;
          if (v === 2 && harm < 2) break;
          const f = v === 0 ? f0 : f0 * (v === 1 ? this.h1Buf[idx] : this.h2Buf[idx]);
          const dt = Math.min(0.45, f / sr);
          let p = ph[v] + dt;
          if (p >= 1) p -= 1;
          ph[v] = p;
          let sv = 2 * p - 1;
          if (p < dt) { const x = p / dt; sv -= x + x - x * x - 1; }
          else if (p > 1 - dt) { const x = (p - 1) / dt; sv -= x * x + x + x + 1; }
          c += v === 0 ? sv : hl * sv;
        }
        // filtro só-polos em treliça com reflexões interpoladas (sempre estável)
        const fr = (i + 1) / len;
        let fw = c * vg * cNorm * (ea0 + (ea1 - ea0) * fr);
        for (let m = P; m >= 1; m--) {
          const km = kp[m] + (kc[m] - kp[m]) * fr;
          fw -= km * bs[m - 1];
          bs[m] = bs[m - 1] + km * fw;
        }
        bs[0] = fw;
        y[i] = fw;
        pw += wet[i] * wet[i] * vg;
        pt += fw * fw;
      }
      for (let m = 0; m <= P; m++) if (!(Math.abs(bs[m]) < 1e6)) bs.fill(0);
      // Ajuste fino e lento (~0,3 s) para o talkbox sair com o mesmo nível da voz
      // que ele substitui (a análise usa a voz seca com pré-ênfase).
      if (pt > 1e-9 && pw > 1e-9) {
        const a = 1 - Math.exp(-(len / sr) / 0.3);
        if (this.tbSt === 0) { this.tbSw = pw; this.tbSt = pt; }
        this.tbSw += a * (pw - this.tbSw);
        this.tbSt += a * (pt - this.tbSt);
      }
      const gT = this.tbSt > 0 ? clamp(Math.sqrt(this.tbSw / this.tbSt), 0.05, 20) : 1;
      if (this.tbG === 0) this.tbG = gT;
      let g = this.tbG;
      const gStep = (gT - g) / len;
      for (let i = 0; i < len; i++) {
        g += gStep;
        wet[i] = wet[i] * (1 - talk * gate[i]) + talk * g * y[i];
      }
      this.tbG = gT;
      this.tbVg = vg < 1e-5 ? 0 : vg;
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
      this.synthesize();

      // Saída atrasada de `latency` amostras; o sinal seco usa o mesmo atraso
      // para que o dry/wet fique em fase.
      const ob = this.outBuf;
      const base = this.n - len - this.latency;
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
      const talk = this.p.bypass ? 0 : this.p.talk;
      const wetA = this.tbWet.length >= len ? this.tbWet : (this.tbWet = new Float32Array(len));
      for (let i = 0; i < len; i++) {
        const idx = (base + i) & M;
        agc += gStep;
        oz = (1 - oa) * ob2[idx] + oa * oz;
        wetA[i] = (ob[idx] + oct * og * oz) * agc;
        ob[idx] = 0;
        ob2[idx] = 0;
      }
      if (talk > 0) this.talkbox(wetA, base, len, talk);
      else { this.tbVg = 0; this.tbG = 0; this.tbSw = 0; this.tbSt = 0; }
      for (let i = 0; i < len; i++) {
        mix += step;
        const dry = ib[(base + i) & M];
        out[i] = dry + mix * (wetA[i] - dry);
      }
      if (!this.p.bypass && (this.p.dist > 0 || this.dsAmt > 0)) this.distort(out, len);
      else { this.dsAmt = 0; this.dsPrev = 0; this.dsPin = 0; this.dsPout = 0; this.dsAgc = 1; }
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

  registerProcessor('autotune-processor', AutotuneProcessor);
  registerProcessor('recorder-processor', RecorderProcessor);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { autotuneWorkletSource };
}
