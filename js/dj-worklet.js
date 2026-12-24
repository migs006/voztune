/*
 * Motor da mesa de DJ (AudioWorklet). Os dois decks ficam no mesmo processador, cada um numa
 * saída estéreo, para a sincronia entre eles ser exata (na amostra), sem depender do relógio da tela.
 *
 * Cada deck guarda a música inteira na memória e lê de qualquer ponto: por isso cue, loop, pulo e
 * scratch não têm atraso. Com "manter o tom" a velocidade muda por WSOLA: pedaços de 80 ms
 * sobrepostos, cada um encaixado onde a onda combina melhor com o pedaço anterior.
 *
 * Posições em amostras do arquivo. Grade de batidas: `bpm` e `off` (s da primeira batida).
 *
 *   'dj-decks'     0 entradas, 2 saídas estéreo
 *   'dj-recorder'  grava a saída da mesa em 16 bits
 */
'use strict';

function djWorkletSource() {
  const HOP = 0.04;      // s entre os pedaços do WSOLA (cada um dura 2 * HOP)
  const SEEK = 0.01;     // procura o melhor encaixe até 10 ms para cada lado
  const FADE = 0.005;    // emenda em qualquer pulo
  const FLICK = 0.5;     // solto mais devagar que isto (1 = velocidade normal), o disco não embala
  const REPORT = 8;      // blocos entre os avisos de posição

  class Deck {
    constructor(sr) {
      this.sr = sr;
      this.fadeN = Math.max(16, Math.round(FADE * sr));
      this.hop = Math.round(HOP * sr);
      this.unload();
      this.rate = 1;
      this.bend = 0;
      this.key = true;
    }

    unload() {
      this.L = this.R = null;
      this.VL = this.VR = null;           // só a voz, quando já foi separada
      this.ga = this.wa = 1;              // quanto sai da música inteira e quanto da voz: agora e aonde quer chegar
      this.gb = this.wb = 0;              // inteira (1, 0), acapella (0, 1), instrumental = música menos voz (1, -1)
      this.len = 0;
      this.ratio = 1;                     // amostras do arquivo por amostra de saída
      this.fsr = this.sr;
      this.beat = 0; this.off = 0;        // em amostras do arquivo; beat 0 = sem grade
      this.pos = 0;
      this.playing = false;
      this.loop = null;                   // { a, b }
      this.inLoop = false;
      this.scratch = false; this.target = 0; this.handV = 0;
      this.wantAlign = 0;
      this.coast = null;                  // disco solto girando no embalo: { v, k, sync, mult }
      this.fx = null;                     // 'roll' | 'rev' | 'brake' (enquanto o pad está apertado)
      this.slip = 0; this.roll = null; this.brake = 1; this.brakeStep = 0;
      this.ola = false; this.gA = 0; this.gB = 0; this.p = 0;
      this.last = 0; this.lastV = 0; this.lastG = 0;   // de onde e a que velocidade o som sai agora
      this.old = null;                    // som antigo sumindo numa emenda
      this.fadeIn = this.fadeN;
      this.ended = false;
    }

    load(d) {
      this.unload();
      this.L = d.L; this.R = d.R || d.L;
      this.len = d.L.length;
      this.fsr = d.sr;
      this.ratio = d.sr / this.sr;
      this.grid(d.bpm, d.off);
    }

    grid(bpm, off) {
      this.beat = bpm > 0 ? this.fsr * 60 / bpm : 0;
      this.off = (off || 0) * this.fsr;
    }

    /** Leitura com interpolação cúbica; fora da música é silêncio. */
    at(ch, x) {
      const i = Math.floor(x);
      if (i < 0 || i >= this.len) return 0;
      const f = x - i;
      if (f === 0) return ch[i];
      const a = i > 0 ? ch[i - 1] : 0, b = ch[i], c = i + 1 < this.len ? ch[i + 1] : 0, d = i + 2 < this.len ? ch[i + 2] : 0;
      return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    }

    /** O que sai do canal `c` no ponto `x`: a música inteira, só a voz ou só o instrumental. */
    out(c, x) {
      const a = this.ga, b = this.gb;
      if (b === 0) return this.at(c ? this.R : this.L, x);
      const v = this.at(c ? this.VR : this.VL, x) * b;
      return a === 0 ? v : this.at(c ? this.R : this.L, x) * a + v;
    }

    /** Troca de parte em 8 ms, sem estalo e sem sair do lugar. */
    slide() {
      const s = 1 / (0.008 * this.sr), to = (g, w) => (Math.abs(w - g) <= s ? w : g + Math.sign(w - g) * s);
      this.ga = to(this.ga, this.wa); this.gb = to(this.gb, this.wb);
    }

    stems(L, R) {
      if (!this.L || L.length !== this.len) return;
      this.VL = L; this.VR = R;
    }

    part(p) {
      if (!this.VL) return;
      this.wa = p === 'voice' ? 0 : 1;
      this.wb = p === 'voice' ? 1 : p === 'inst' ? -1 : 0;
    }

    /** Emenda: o que está soando some em 5 ms enquanto o novo entra. */
    cut() {
      this.old = this.lastG > 0 ? { x: this.last, v: this.lastV, n: 0, g: this.lastG } : null;
      this.fadeIn = 0;
      this.ola = false;
    }

    moveTo(p) {
      if (this.playing || this.scratch || this.coast) this.cut();
      this.coast = null;
      this.pos = p;
      this.ended = false;
      if (this.loop) this.inLoop = p < this.loop.b;
    }

    phase() { return this.beat ? (this.pos - this.off) / this.beat : 0; }

    /** Pula para `p`; com `q`, mantém o lugar dentro da batida (não sai do ritmo). */
    jump(p, q) {
      if (q && this.playing && this.beat) {
        const ph = this.phase();
        const n = Math.round((p - this.off) / this.beat);
        p = this.off + (n + ph - Math.round(ph)) * this.beat;
      }
      this.moveTo(p);
    }

    play() {
      if (!this.L || this.playing) return;
      if (this.pos >= this.len) this.pos = 0;
      this.cut();
      this.coast = null;
      this.playing = true;
      this.ended = false;
    }

    pause() {
      if (!this.playing) return;
      this.endFx();
      this.cut();
      this.coast = null;
      this.playing = false;
    }

    setLoop(l) {
      this.loop = l;
      this.inLoop = !!l;
    }

    startFx(kind, beats) {
      if (!this.playing || !this.L) return;
      this.endFx();
      if (this.coast) { this.cut(); this.coast = null; }
      const beat = this.beat || this.fsr * 0.5;
      this.fx = kind;
      this.slip = this.pos;
      if (kind === 'roll') {
        const len = beats * beat;
        const a = this.off + Math.floor((this.pos - this.off) / len + 1e-6) * len;
        this.roll = { a, b: a + len };
      } else if (kind === 'rev') this.cut();
      else if (kind === 'brake') { this.brake = 1; this.brakeStep = this.ratio / (beat * 2); this.ola = false; }
    }

    /**
     * Solta o disco a `v` (1 = velocidade normal): ele gira no embalo e perde força. Parado, até parar. Tocando, a
     * música nunca volta acelerando: jogado para trás, toca ao contrário até o disco parar e aí segue normal na hora.
     */
    throwDisc(v, sync, mult) {
      const tau = !this.playing ? 1.1 : v < 0 ? 0.8 : 0.4;
      this.coast = { v: Math.min(6, Math.max(-6, v)), k: 1 / (tau * this.sr), sync, mult };
    }

    /** O embalo acabou: volta a tocar (ou fica parado) de onde está. */
    endCoast() {
      const c = this.coast;
      this.cut();
      this.coast = null;
      if (c.sync && this.playing) this.wantAlign = c.mult || 1;   // no próximo bloco, com os dois decks no mesmo instante
    }

    /** Solta o efeito: a música volta para onde estaria se nada tivesse acontecido. O freio é diferente: segue de onde parou. */
    endFx() {
      if (!this.fx) return;
      if (this.fx === 'brake') this.slip = this.pos;
      this.fx = null; this.roll = null; this.brake = 1;
      this.cut();
      this.pos = this.slip;
    }

    /**
     * Encaixe do próximo pedaço perto de `s`: onde a música mais se parece com `t`, que é o
     * que o pedaço atual tocaria em seguida.
     */
    match(t, s) {
      const L = this.L, R = this.R;
      const max = Math.round(SEEK * this.fsr), n = Math.round(this.hop * this.ratio);
      t = Math.round(t); s = Math.round(s);
      if (t < 0 || s - max < 0 || t + n >= this.len || s + max + n >= this.len) return s;
      let best = 0, bs = -Infinity;
      // o encaixe olha o que está saindo: na acapella, a batida não pode mandar
      const a0 = this.wa, b0 = this.wb, VL = this.VL, VR = this.VR;
      const mono = b0 === 0 ? (i) => L[i] + R[i] : (i) => a0 * (L[i] + R[i]) + b0 * (VL[i] + VR[i]);
      const score = (d, st) => {
        let c = 0, e = 1e-9;
        for (let k = 0; k < n; k += st) {
          const a = mono(t + k), b = mono(s + d + k);
          c += a * b; e += b * b;
        }
        return c / Math.sqrt(e) * (1 - 0.08 * Math.abs(d) / max);
      };
      for (let d = -max; d <= max; d += 6) { const v = score(d, 6); if (v > bs) { bs = v; best = d; } }
      const c0 = best; bs = -Infinity;
      for (let d = Math.max(-max, c0 - 5); d <= Math.min(max, c0 + 5); d++) { const v = score(d, 4); if (v > bs) { bs = v; best = d; } }
      return s + best;
    }

    render(oL, oR, n) {
      if (!this.L) return;
      const r = this.ratio, H = this.hop, fN = this.fadeN;
      const ks = 1 / (0.012 * this.sr), vm = 8 * r;
      for (let i = 0; i < n; i++) {
        let l = 0, rr = 0, g = 0;
        if (this.ga !== this.wa || this.gb !== this.wb) this.slide();
        if (this.scratch) {
          // disco na mão: a agulha persegue o ponto em que a mão está
          // (com peso, para os avisos espaçados do mouse virarem um giro liso, e não uma tremida)
          let v = this.handV + ks * (ks * (this.target - this.pos) - 2 * this.handV);
          v = v > vm ? vm : v < -vm ? -vm : v;
          this.handV = v;
          this.pos += v;
          g = Math.min(1, Math.abs(v) / (0.06 * r));   // disco parado não faz som
          l = this.out(0, this.pos) * g; rr = this.out(1, this.pos) * g;
          this.last = this.pos; this.lastV = v; this.lastG = g;
        } else if (this.coast) {
          const c = this.coast, rest = this.playing ? this.rate * (1 + this.bend) : 0;
          c.v += (rest - c.v) * c.k;
          const v = c.v * r;
          g = Math.min(1, Math.abs(c.v) / 0.06);
          l = this.out(0, this.pos) * g; rr = this.out(1, this.pos) * g;
          this.last = this.pos; this.lastV = v; this.lastG = g;
          this.pos += v;
          if (this.playing && this.inLoop && this.pos >= this.loop.b) {
            this.cut();
            this.pos = this.loop.a + (this.pos - this.loop.a) % (this.loop.b - this.loop.a);
          }
          if (this.pos <= 0 && v < 0) { this.pos = 0; this.endCoast(); }
          else if (this.pos >= this.len - 1) {
            this.cut(); this.coast = null;
            if (this.playing) { this.playing = false; this.ended = true; this.pos = this.len; } else this.pos = this.len - 1;
          } else if (this.playing ? (v < 0 ? c.v > -0.05 : c.v < rest + 0.1) : Math.abs(c.v) < 0.02) this.endCoast();
        } else if (this.playing) {
          const rate = this.rate * (1 + this.bend), v = rate * r;
          if (this.fx === 'rev') {
            l = this.out(0, this.pos); rr = this.out(1, this.pos); g = 1;
            this.last = this.pos; this.lastV = -v;
            this.pos -= v;
          } else if (this.fx === 'brake') {
            const b = this.brake;
            g = Math.min(1, b / 0.06);
            l = this.out(0, this.pos) * g; rr = this.out(1, this.pos) * g;
            this.last = this.pos; this.lastV = v * b;
            this.pos += v * b;
            this.brake = Math.max(0, b - this.brakeStep * rate);
            if (this.inLoop && this.pos >= this.loop.b) { this.cut(); this.pos -= this.loop.b - this.loop.a; }
          } else {
            const stretch = this.key && Math.abs(rate - 1) > 1e-5;
            if (stretch) {
              if (!this.ola) {
                this.ola = true; this.p = 0;
                this.gA = this.pos - H * r;      // o primeiro pedaço começa exatamente aqui
                this.gB = this.pos;
                this.first = true;
              }
              const w = this.first ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * this.p / H);
              const xb = this.gB + this.p * r;
              l = this.out(0, xb) * w; rr = this.out(1, xb) * w;
              if (w < 1) {
                const xa = this.gA + (H + this.p) * r;
                l += this.out(0, xa) * (1 - w); rr += this.out(1, xa) * (1 - w);
              }
              this.last = xb; this.lastV = r;
              if (++this.p >= H) {
                this.p = 0; this.first = false;
                this.gA = this.gB;
                // o pedaço toca na velocidade normal: começa adiantado para o meio dele cair no lugar certo
                this.gB = this.match(this.gA + H * r, this.pos + v + H * r * (rate - 1));
              }
            } else {
              if (this.ola) this.cut();
              l = this.out(0, this.pos); rr = this.out(1, this.pos);
              this.last = this.pos; this.lastV = v;
            }
            g = 1;
            this.pos += v;
            const roll = this.roll, lp = roll || (this.inLoop ? this.loop : null);
            if (lp && this.pos >= lp.b) {
              this.cut();
              this.pos = lp.a + (this.pos - lp.a) % (lp.b - lp.a);
            }
          }
          this.lastG = g;
          if (this.fx) {
            this.slip += v;
            if (this.inLoop && this.slip >= this.loop.b) this.slip -= this.loop.b - this.loop.a;
          }
          if (this.pos >= this.len && !this.fx) { this.playing = false; this.ended = true; this.pos = this.len; }
        } else this.lastG = 0;

        if (this.fadeIn < fN) { const f = this.fadeIn++ / fN; l *= f; rr *= f; }
        const o = this.old;
        if (o) {
          const f = (1 - o.n / fN) * o.g;
          l += this.out(0, o.x + o.v * (o.n + 1)) * f; rr += this.out(1, o.x + o.v * (o.n + 1)) * f;
          if (++o.n >= fN) this.old = null;
        }
        oL[i] = l; oR[i] = rr;
      }
    }
  }

  class DjDecks extends AudioWorkletProcessor {
    constructor() {
      super();
      this.d = [new Deck(sampleRate), new Deck(sampleRate)];
      this.frame = 0;
      this.n = 0;
      this.port.onmessage = (e) => this.onMsg(e.data);
    }

    onMsg(m) {
      const d = this.d[m.d];
      if (!d) return;
      switch (m.type) {
        case 'load': d.load(m); break;
        case 'unload': d.unload(); break;
        case 'stems': d.stems(m.L, m.R); break;
        case 'part': d.part(m.part); break;
        case 'grid': d.grid(m.bpm, m.off); break;
        case 'play':
          d.play();
          if (m.sync) this.align(m.d, m.mult);
          break;
        case 'pause': d.pause(); if (m.at !== undefined) d.moveTo(m.at * d.fsr); break;
        case 'jump': d.endFx(); d.jump(m.at * d.fsr, m.q); break;
        case 'skip': d.endFx(); if (d.beat) d.moveTo(d.pos + m.beats * d.beat); break;
        case 'rate': d.rate = Math.min(4, Math.max(0.1, m.v)); break;
        case 'bend': d.bend = Math.min(0.5, Math.max(-0.5, m.v)); break;
        case 'key': d.key = !!m.on; break;
        case 'loop': d.setLoop(m.on ? { a: m.a * d.fsr, b: m.b * d.fsr } : null); break;
        case 'align': this.align(m.d, m.mult); break;
        case 'fx': if (m.on) d.startFx(m.kind, m.beats); else if (!m.kind || m.kind === d.fx) {
            const braked = d.fx === 'brake';
            d.endFx();
            if (braked && m.sync) this.align(m.d, m.mult);   // com Sync, volta já na batida do outro deck
          }
          break;
        case 'scratch':
          if (m.on && d.L) { d.endFx(); d.cut(); d.coast = null; d.scratch = true; d.target = d.pos; d.handV = 0; } else if (!m.on && d.scratch) {
            d.scratch = false; d.cut();
            d.pos = Math.min(Math.max(d.pos, 0), Math.max(0, d.len - 1));
            if (d.loop) d.inLoop = d.pos < d.loop.b;
            if (Math.abs(m.v || 0) > FLICK) d.throwDisc(m.v, m.sync, m.mult);
            else if (m.sync) this.align(m.d, m.mult);
          } else if (!m.on && d.coast) { d.cut(); d.coast = null; }
          break;
        case 'hand': if (d.scratch) d.target = Math.min(Math.max(d.target + m.by * d.fsr, 0), d.len - 1); break;
      }
      this.report();
    }

    /**
     * Encaixa as batidas do deck `i` nas do outro. `mult`: batidas deste para cada uma do outro
     * (0,5, 1 ou 2), para juntar por exemplo uma música de 70 com uma de 140.
     */
    align(i, mult) {
      const d = this.d[i], o = this.d[1 - i];
      if (!d.playing || !o.playing || !d.beat || !o.beat || o.scratch || o.coast || d.coast) return;
      const m = mult || 1, q = m < 1 ? m : 1;
      let x = (o.phase() * m - d.phase()) / q;
      x = (x - Math.round(x)) * q;
      if (Math.abs(x) * d.beat < 1) return;
      d.moveTo(d.pos + x * d.beat);
    }

    report() {
      this.port.postMessage({
        type: 'pos', f: this.frame,
        d: this.d.map((d) => ({ p: d.pos / d.fsr, on: d.playing, end: d.ended, hand: d.scratch, v: d.scratch || d.coast ? d.lastV / d.ratio : !d.playing ? 0 : d.fx === 'rev' ? -d.rate : d.rate * (1 + d.bend) * d.brake })),
      });
      for (const d of this.d) d.ended = false;
    }

    process(_in, outputs) {
      const n = outputs[0][0].length;
      for (let i = 0; i < 2; i++) { const m = this.d[i].wantAlign; if (m) { this.d[i].wantAlign = 0; this.align(i, m); } }
      for (let i = 0; i < 2; i++) this.d[i].render(outputs[i][0], outputs[i][1] || outputs[i][0], n);
      this.frame = typeof currentFrame === 'number' ? currentFrame + n : this.frame + n;
      if (++this.n >= REPORT || this.d[0].ended || this.d[1].ended) { this.n = 0; this.report(); }
      return true;
    }
  }

  /** Grava a entrada em 16 bits, estéreo intercalado, em pedaços de ~0,3 s. */
  class DjRecorder extends AudioWorkletProcessor {
    constructor() {
      super();
      this.on = false;
      this.buf = new Int16Array(32768); this.w = 0;
      this.port.onmessage = (e) => {
        if (e.data.type === 'start') { this.on = true; this.w = 0; }
        if (e.data.type === 'stop' && this.on) { this.flush(); this.on = false; this.port.postMessage({ type: 'done' }); }
      };
    }
    flush() {
      if (!this.w) return;
      const b = this.buf.slice(0, this.w);
      this.w = 0;
      this.port.postMessage({ type: 'chunk', b }, [b.buffer]);
    }
    process(inputs) {
      if (!this.on) return true;
      const x = inputs[0], L = x && x[0], R = (x && x[1]) || L;
      for (let i = 0; i < 128; i++) {
        const l = L ? L[i] : 0, r = R ? R[i] : 0;
        this.buf[this.w++] = Math.round(Math.max(-1, Math.min(1, l)) * 32767);
        this.buf[this.w++] = Math.round(Math.max(-1, Math.min(1, r)) * 32767);
      }
      if (this.w >= this.buf.length) this.flush();
      return true;
    }
  }

  registerProcessor('dj-decks', DjDecks);
  registerProcessor('dj-recorder', DjRecorder);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { djWorkletSource };
