/* Interface e grafo de áudio do VozTune. */
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const STORAGE_STATE = 'voztune.state.v1';
  const STORAGE_PRESETS = 'voztune.presets.v1';

  // ------------------------------------------------------------ controles
  const signed = (v, unit) => (v > 0 ? '+' : '') + v + unit;
  // `help`: explicação curta e leiga que aparece embaixo de cada controle
  const CONTROLS = {
    retune:     { label: 'Retune speed (correção)', min: 0, max: 400, step: 1, fmt: (v) => (v === 0 ? '0 · robô' : v + ' ms'),
                  help: 'Quão rápido sua voz é puxada para a nota certa. Perto de 0 = voz robótica (T-Pain, Travis). Acima de 50 = correção disfarçada, soa natural.' },
    humanize:   { label: 'Humanize', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
                  help: 'Deixa as notas longas mais naturais, sem soltar as rápidas. Em 0%, tudo fica travado e robótico.' },
    mix:        { label: 'Mix (quanto do autotune)', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
                  help: '100% = você só ouve a voz afinada. 50% = metade afinada, metade a sua voz original.' },
    transpose:  { label: 'Transpor', min: -12, max: 12, step: 1, fmt: (v) => signed(v, ' st'),
                  help: 'Deixa a voz mais aguda (+) ou mais grave (−), mudando a nota. 12 = uma oitava inteira, como se fosse outra pessoa.' },
    formant:    { label: 'Formant (timbre)', min: -5, max: 5, step: 0.5, fmt: (v) => signed(v, ' st'),
                  help: 'Muda a "cara" da voz sem mudar a nota: para cima soa mais fina e jovem, para baixo mais grossa e pesada.' },
    octave:     { label: 'Voz uma oitava abaixo', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligada' : v + '%'),
                  help: 'Coloca uma segunda voz sua cantando junto, bem mais grave. Deixa tudo encorpado e sombrio, como no 808s do Kanye.' },
    inputGain:  { label: 'Volume do microfone', min: -12, max: 24, step: 1, fmt: (v) => signed(v, ' dB'),
                  help: 'Ajuste até a barra "Entrada" ficar verde quando você canta. Se ficar vermelha, abaixe.' },
    hp:         { label: 'Corta graves', min: 20, max: 400, step: 1, fmt: (v) => v + ' Hz',
                  help: 'Tira o grave abafado e barulhos baixos (sopro no microfone, vibração da mesa). Entre 80 e 120 costuma ficar bom.' },
    body:       { label: 'Corpo', min: -12, max: 12, step: 0.5, fmt: (v) => signed(v, ' dB'),
                  help: 'Para cima = voz mais cheia e grossa. Para baixo = voz mais leve e fina.' },
    presence:   { label: 'Presença', min: -12, max: 12, step: 0.5, fmt: (v) => signed(v, ' dB'),
                  help: 'Para cima = voz mais na frente e fácil de entender. Exagerar deixa estridente.' },
    air:        { label: 'Brilho', min: -12, max: 12, step: 0.5, fmt: (v) => signed(v, ' dB'),
                  help: 'Para cima = voz mais brilhante e "aberta", com mais chiado de respiração.' },
    lp:         { label: 'Corta agudos', min: 2000, max: 20000, step: 100, fmt: (v) => (v >= 20000 ? 'desligado' : (v / 1000).toFixed(1) + ' kHz'),
                  help: 'Valores baixos deixam a voz abafada, tipo rádio antigo ou telefone. No máximo não corta nada.' },
    drive:      { label: 'Distorção', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
                  help: 'Suja a voz, deixando mais agressiva e "rasgada". Um pouco já faz diferença.' },
    dblAmount:  { label: 'Quantidade', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
                  help: 'Cria cópias da sua voz cantando junto, como se você tivesse gravado várias vezes. Deixa a voz larga e cheia.' },
    dblDetune:  { label: 'Diferença entre as cópias', min: 0, max: 30, step: 1, fmt: (v) => v + ' cents',
                  help: 'Quanto as cópias ficam levemente fora do tom. Mais = efeito de coro mais forte.' },
    dblWidth:   { label: 'Abertura', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
                  help: 'Espalha as cópias para a esquerda e a direita do fone. 0 = tudo no meio.' },
    delayFb:    { label: 'Repetições', min: 0, max: 85, step: 1, fmt: (v) => v + '%',
                  help: 'Quantas vezes o eco se repete. Pouco = um eco só. Muito = vários ecos sumindo devagar.' },
    delayTone:  { label: 'Tom do eco', min: 1000, max: 12000, step: 100, fmt: (v) => (v / 1000).toFixed(1) + ' kHz',
                  help: 'Valores baixos deixam o eco mais escuro, no fundo, sem atrapalhar a voz.' },
    delayMix:   { label: 'Volume do eco', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
                  help: '0 = sem eco nenhum.' },
    revSize:    { label: 'Tamanho do lugar', min: 0.3, max: 8, step: 0.1, fmt: (v) => v.toFixed(1) + ' s',
                  help: 'Pequeno = quarto. Grande = igreja ou galpão (o som demora para sumir).' },
    revDamp:    { label: 'Escurecer o ambiente', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
                  help: 'Deixa o som do ambiente mais suave e escuro, com menos chiado.' },
    revPredelay:{ label: 'Espera antes do ambiente', min: 0, max: 200, step: 1, fmt: (v) => v + ' ms',
                  help: 'Um pequeno atraso antes do ambiente começar, para a voz ficar mais clara na frente.' },
    revMix:     { label: 'Quantidade de ambiente', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
                  help: '0 = voz seca, como alguém falando no seu ouvido. Mais = voz "longe", num salão.' },
    volume:     { label: 'Volume final', min: -24, max: 6, step: 0.5, fmt: (v) => signed(v, ' dB'),
                  help: 'Volume do que você ouve no fone e do que é gravado.' },
  };
  const SESSION_KEYS = ['inputGain', 'volume'];

  // ------------------------------------------------------------ estado
  const state = Object.assign(
    { preset: 'natural', key: 0, scale: 'minor', customNotes: null, bpm: 140, inputGain: 0, volume: 0, deviceId: '' },
    presetSettings(FACTORY_PRESETS[0])
  );
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_STATE) || 'null');
    if (saved && typeof saved === 'object') {
      for (const k of Object.keys(state)) if (k in saved) state[k] = saved[k];
    }
  } catch (e) { /* estado salvo inválido: ignora */ }
  if (!SCALES[state.scale]) state.scale = 'minor';

  let saveTimer = 0;
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    try { localStorage.setItem(STORAGE_STATE, JSON.stringify(state)); } catch (e) { /* sem espaço */ }
  }
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
  }
  // garante que a última mudança é salva ao fechar/recarregar a aba
  window.addEventListener('pagehide', () => { if (saveTimer) saveNow(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) saveNow(); });

  function allowedNotes() {
    if (state.scale === 'custom') {
      return Array.isArray(state.customNotes) && state.customNotes.length === 12
        ? state.customNotes.map(Boolean) : new Array(12).fill(true);
    }
    return scaleNotes(state.key, state.scale);
  }

  // ------------------------------------------------------------ áudio
  const audio = {
    ctx: null, stream: null, source: null, inGain: null, tuner: null, chain: null,
    monitor: null, recorder: null, latency: 0, running: false,
  };

  async function startAudio() {
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('O navegador bloqueou o microfone nesta página. Abra pelo iniciar (localhost) ou direto pelo arquivo index.html.', 8000);
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !('audioWorklet' in AC.prototype)) {
      toast('Este navegador não suporta AudioWorklet. Use Chrome, Edge ou Firefox atualizados.', 8000);
      return;
    }
    $('btnPower').disabled = true;
    $('btnPower').textContent = 'Ligando…';
    try {
      const ctx = new AC({ latencyHint: 'interactive' });
      audio.ctx = ctx;
      await loadWorklet(ctx);

      audio.inGain = ctx.createGain();
      audio.tuner = new AudioWorkletNode(ctx, 'autotune-processor', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers',
      });
      audio.chain = new VocalChain(ctx);
      audio.monitor = ctx.createGain();
      audio.monitor.gain.value = $('chkMonitor').checked ? 1 : 0;
      audio.recorder = new AudioWorkletNode(ctx, 'recorder-processor', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
      });
      const silent = ctx.createGain();
      silent.gain.value = 0;

      audio.inGain.connect(audio.tuner);
      audio.tuner.connect(audio.chain.input);
      audio.chain.out.connect(audio.monitor);
      audio.monitor.connect(ctx.destination);
      audio.chain.out.connect(audio.recorder);
      audio.recorder.connect(silent);
      silent.connect(ctx.destination);

      audio.tuner.port.onmessage = (e) => onTunerMessage(e.data);
      audio.recorder.port.onmessage = (e) => onRecorderMessage(e.data);

      await openMic(state.deviceId);
      await ctx.resume();
      audio.running = true;
      applyAll();
      await refreshDevices();

      $('btnPower').textContent = 'Desligar';
      $('btnPower').classList.remove('btn-primary');
      $('btnRecord').disabled = false;
      $('btnDetectKey').disabled = false;
      if (!$('chkMonitor').checked) toast('Microfone ligado. Ponha o fone e ative "Ouvir" para escutar sua voz.', 6000);
    } catch (err) {
      console.error(err);
      stopAudio();
      let msg = 'Não foi possível ligar o áudio: ' + (err && err.message ? err.message : err);
      if (err && err.name === 'NotAllowedError') msg = 'Permissão do microfone negada. Libere o microfone no ícone ao lado do endereço e tente de novo.';
      if (err && err.name === 'NotFoundError') msg = 'Nenhum microfone encontrado.';
      if (err && err.name === 'NotReadableError') msg = 'O microfone está em uso por outro programa.';
      toast(msg, 9000);
    } finally {
      $('btnPower').disabled = false;
      if (!audio.running) $('btnPower').textContent = 'Ligar microfone';
    }
  }

  // O código do worklet é gerado a partir da função em dsp-worklet.js.
  // Blob funciona via http(s); aberto direto do arquivo (file://) o Chrome
  // recusa Blob em worklets, então caímos para uma URL data:.
  async function loadWorklet(ctx) {
    const src = '(' + autotuneWorkletSource.toString() + ')();';
    const url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
    try {
      await ctx.audioWorklet.addModule(url);
    } catch (err) {
      await ctx.audioWorklet.addModule('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function openMic(deviceId) {
    const constraints = {
      audio: {
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        channelCount: { ideal: 1 },
      },
    };
    if (deviceId) constraints.audio.deviceId = { exact: deviceId };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      if (deviceId && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')) {
        delete constraints.audio.deviceId; // o microfone salvo não existe mais
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } else {
        throw err;
      }
    }
    if (audio.source) audio.source.disconnect();
    if (audio.stream) audio.stream.getTracks().forEach((t) => t.stop());
    audio.stream = stream;
    audio.source = audio.ctx.createMediaStreamSource(stream);
    audio.source.connect(audio.inGain);
    const track = stream.getAudioTracks()[0];
    const settings = track && track.getSettings ? track.getSettings() : {};
    if (settings.deviceId) { state.deviceId = settings.deviceId; persist(); }
  }

  async function refreshDevices() {
    const sel = $('selDevice');
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    sel.innerHTML = '';
    devices.forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || ('Microfone ' + (i + 1));
      sel.appendChild(o);
    });
    if (state.deviceId && devices.some((d) => d.deviceId === state.deviceId)) sel.value = state.deviceId;
    sel.disabled = devices.length === 0;
  }

  async function stopAudio() {
    if (recording.active && audio.recorder) {
      // espera o worklet entregar o último trecho (no máximo 1 s) antes de fechar
      const sr = audio.ctx.sampleRate;
      await new Promise((resolve) => {
        recording.onDone = resolve;
        setTimeout(resolve, 1000);
        stopRecording();
      });
      recording.onDone = null;
      if (recording.waiting) finalizeRecording(sr);
    }
    audio.running = false;
    if (audio.stream) audio.stream.getTracks().forEach((t) => t.stop());
    if (audio.ctx) audio.ctx.close().catch(() => {});
    Object.assign(audio, { ctx: null, stream: null, source: null, inGain: null, tuner: null, chain: null, monitor: null, recorder: null });
    keyDetect.active = false;
    $('detectStatus').hidden = true;
    $('btnPower').textContent = 'Ligar microfone';
    $('btnPower').classList.add('btn-primary');
    $('btnRecord').disabled = true;
    $('btnDetectKey').disabled = true;
    $('selDevice').disabled = true;
    $('latencyText').textContent = '--';
    resetReadout();
  }

  // ------------------------------------------------------------ aplicar parâmetros
  function sendTunerParams() {
    if (!audio.tuner) return;
    audio.tuner.port.postMessage({
      type: 'params',
      retune: state.retune, humanize: state.humanize, mix: state.mix,
      transpose: state.transpose, formant: state.formant, octave: state.octave,
      allowed: allowedNotes(), bypass: $('chkBypass').checked,
    });
  }

  function delaySeconds() {
    const div = DELAY_DIVISIONS[state.delayDiv] || DELAY_DIVISIONS['1/8'];
    return (60 / state.bpm) * div.beats;
  }

  let irTimer = 0;
  function applyReverbIR() {
    clearTimeout(irTimer);
    irTimer = setTimeout(() => {
      if (audio.chain) audio.chain.setReverb({ size: state.revSize, damp: state.revDamp });
    }, 120);
  }

  function applyParam(id) {
    if (!audio.running) return;
    const ch = audio.chain;
    switch (id) {
      case 'retune': case 'humanize': case 'mix': case 'transpose': case 'formant': case 'octave':
        sendTunerParams(); break;
      case 'inputGain':
        audio.inGain.gain.setTargetAtTime(Math.pow(10, state.inputGain / 20), audio.ctx.currentTime, 0.01); break;
      case 'hp': case 'body': case 'presence': case 'air': case 'lp':
        ch.setEQ({ [id]: state[id] }); break;
      case 'drive': ch.setDrive(state.drive); break;
      case 'dblAmount': ch.setDoubler({ amount: state.dblAmount }); break;
      case 'dblDetune': ch.setDoubler({ detune: state.dblDetune }); break;
      case 'dblWidth': ch.setDoubler({ width: state.dblWidth }); break;
      case 'delayFb': ch.setDelay({ feedback: state.delayFb }); break;
      case 'delayTone': ch.setDelay({ tone: state.delayTone }); break;
      case 'delayMix': ch.setDelay({ mix: state.delayMix }); break;
      case 'delayTime': ch.setDelay({ time: delaySeconds() }); break;
      case 'revSize': case 'revDamp': applyReverbIR(); break;
      case 'revPredelay': ch.setReverb({ predelay: state.revPredelay }); break;
      case 'revMix': ch.setReverb({ mix: state.revMix }); break;
      case 'volume': ch.setOutput(state.volume); break;
      default: break;
    }
  }

  function applyAll() {
    if (!audio.running) return;
    sendTunerParams();
    audio.inGain.gain.value = Math.pow(10, state.inputGain / 20);
    const ch = audio.chain;
    ch.setEQ({ hp: state.hp, body: state.body, presence: state.presence, air: state.air, lp: state.lp });
    ch.setDrive(state.drive);
    ch.setDoubler({ amount: state.dblAmount, detune: state.dblDetune, width: state.dblWidth });
    ch.setDelay({ time: delaySeconds(), feedback: state.delayFb, tone: state.delayTone, mix: state.delayMix });
    ch.setReverb({ size: state.revSize, damp: state.revDamp, predelay: state.revPredelay, mix: state.revMix });
    ch.setOutput(state.volume);
  }

  // ------------------------------------------------------------ construção da UI
  const sliderEls = {};

  function buildSliders() {
    document.querySelectorAll('.sliders').forEach((box) => {
      for (const id of box.dataset.controls.split(/\s+/)) {
        const c = CONTROLS[id];
        const wrap = document.createElement('div');
        wrap.className = 'slider';

        const head = document.createElement('div');
        head.className = 'slider-head';
        const label = document.createElement('label');
        label.htmlFor = 'sl_' + id;
        label.textContent = c.label;
        const out = document.createElement('output');
        out.htmlFor = 'sl_' + id;
        head.append(label, out);
        const input = document.createElement('input');
        input.type = 'range';
        input.id = 'sl_' + id;
        input.min = c.min; input.max = c.max; input.step = c.step;
        input.addEventListener('input', () => {
          state[id] = parseFloat(input.value);
          out.textContent = c.fmt(state[id]);
          paintRange(input);
          if (!SESSION_KEYS.includes(id)) markPresetModified();
          applyParam(id);
          persist();
        });
        input.addEventListener('dblclick', () => {
          // duplo clique volta ao valor do preset atual
          const base = currentPresetBase();
          if (base && id in base) { setControl(id, base[id]); applyParam(id); persist(); }
        });
        const help = document.createElement('p');
        help.className = 'help';
        help.id = 'help_' + id;
        help.textContent = c.help || '';
        input.setAttribute('aria-describedby', help.id);
        wrap.append(head, input, help);
        box.appendChild(wrap);
        sliderEls[id] = { input, out };
      }
    });
  }

  function paintRange(input) {
    const pct = ((input.value - input.min) / (input.max - input.min)) * 100;
    input.style.setProperty('--fill', pct + '%');
  }

  function setControl(id, value) {
    state[id] = value;
    const el = sliderEls[id];
    if (!el) return;
    el.input.value = value;
    el.out.textContent = CONTROLS[id].fmt(Number(el.input.value));
    paintRange(el.input);
  }

  function buildSelects() {
    const selKey = $('selKey');
    NOTE_NAMES.forEach((n, i) => {
      const o = document.createElement('option');
      o.value = i;
      o.textContent = n + ' (' + NOTE_NAMES_PT[i] + ')';
      selKey.appendChild(o);
    });
    const selScale = $('selScale');
    for (const [id, sc] of Object.entries(SCALES)) {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = sc.label;
      selScale.appendChild(o);
    }
    const selDiv = $('selDelayDiv');
    for (const [id, d] of Object.entries(DELAY_DIVISIONS)) {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = d.label;
      selDiv.appendChild(o);
    }

    selKey.addEventListener('change', () => {
      state.key = parseInt(selKey.value, 10);
      if (state.scale === 'custom') { state.scale = 'major'; selScale.value = 'major'; }
      onScaleChanged();
    });
    selScale.addEventListener('change', () => {
      if (selScale.value === 'custom') state.customNotes = allowedNotes();
      state.scale = selScale.value;
      onScaleChanged();
    });
    selDiv.addEventListener('change', () => {
      state.delayDiv = selDiv.value;
      markPresetModified();
      applyParam('delayTime');
      persist();
    });
    $('inpBpm').addEventListener('change', () => {
      let v = parseFloat($('inpBpm').value);
      if (!isFinite(v)) v = 140;
      v = Math.min(240, Math.max(40, Math.round(v)));
      $('inpBpm').value = v;
      state.bpm = v;
      applyParam('delayTime');
      persist();
    });
  }

  function buildNoteKeys() {
    const box = $('noteKeys');
    NOTE_NAMES.forEach((n, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'note-key' + (n.includes('#') ? ' sharp' : '');
      b.textContent = n;
      b.dataset.pc = i;
      b.addEventListener('click', () => {
        const allowed = allowedNotes();
        allowed[i] = !allowed[i];
        state.customNotes = allowed;
        state.scale = 'custom';
        $('selScale').value = 'custom';
        onScaleChanged();
      });
      box.appendChild(b);
    });
  }

  function onScaleChanged() {
    renderNoteKeys();
    sendTunerParams();
    persist();
  }

  function renderNoteKeys() {
    const allowed = allowedNotes();
    document.querySelectorAll('.note-key').forEach((b) => {
      const pc = Number(b.dataset.pc);
      b.classList.toggle('on', allowed[pc]);
      b.classList.toggle('root', state.scale !== 'custom' && state.scale !== 'chromatic' && pc === state.key);
      b.setAttribute('aria-pressed', allowed[pc] ? 'true' : 'false');
    });
    const n = allowed.filter(Boolean).length;
    if (n === 0) toast('Nenhuma nota ativa: a correção fica desligada até você ativar alguma.', 4000);
  }

  // ------------------------------------------------------------ presets
  let presetModified = false;

  function currentPresetBase() {
    const f = FACTORY_PRESETS.find((p) => p.id === state.preset);
    if (f) return presetSettings(f);
    const u = loadUserPresets()[state.preset.replace(/^user:/, '')];
    return u ? Object.assign({}, DEFAULT_SETTINGS, u) : null;
  }

  function buildPresetGrid() {
    const grid = $('presetGrid');
    const BASIS = {
      fonte: { label: 'Com fonte', cls: 'b-fonte' },
      parcial: { label: 'Parte com fonte', cls: 'b-parcial' },
      estimativa: { label: 'Estimativa', cls: 'b-estimativa' },
    };
    for (const p of FACTORY_PRESETS) {
      const item = document.createElement('div');
      item.className = 'preset-item';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'preset-card';
      b.dataset.id = p.id;
      b.innerHTML = '<span class="preset-top"><span class="preset-name"></span><span class="badge"></span></span><span class="preset-desc"></span>';
      b.querySelector('.preset-name').textContent = p.name;
      b.querySelector('.preset-desc').textContent = p.desc;
      const basis = BASIS[p.basis] || BASIS.estimativa;
      const badge = b.querySelector('.badge');
      badge.textContent = basis.label;
      badge.classList.add(basis.cls);
      b.addEventListener('click', () => applyPreset(p.id, presetSettings(p)));

      const det = document.createElement('details');
      det.className = 'preset-sources';
      const sum = document.createElement('summary');
      sum.textContent = 'De onde vieram esses valores?';
      const txt = document.createElement('p');
      txt.textContent = p.sourced || '';
      det.append(sum, txt);
      if (p.sources && p.sources.length) {
        const ul = document.createElement('ul');
        for (const src of p.sources) {
          const li = document.createElement('li');
          const a = document.createElement('a');
          a.href = src.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
          a.textContent = src.label;
          li.appendChild(a);
          ul.appendChild(li);
        }
        det.appendChild(ul);
      }
      item.append(b, det);
      grid.appendChild(item);
    }
  }

  function applyPreset(id, settings) {
    for (const k of Object.keys(DEFAULT_SETTINGS)) {
      const v = k in settings ? settings[k] : DEFAULT_SETTINGS[k];
      if (k === 'delayDiv') { state.delayDiv = DELAY_DIVISIONS[v] ? v : '1/8'; $('selDelayDiv').value = state.delayDiv; }
      else setControl(k, v);
    }
    state.preset = id;
    presetModified = false;
    renderPresetSelection();
    applyAll();
    persist();
  }

  function markPresetModified() {
    if (!presetModified) { presetModified = true; renderPresetSelection(); }
  }

  function renderPresetSelection() {
    document.querySelectorAll('.preset-card').forEach((b) => {
      const on = b.dataset.id === state.preset;
      b.classList.toggle('active', on);
      b.classList.toggle('modified', on && presetModified);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function loadUserPresets() {
    try {
      const v = JSON.parse(localStorage.getItem(STORAGE_PRESETS) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch (e) { return {}; }
  }

  function renderUserPresets(selectName) {
    const sel = $('selUserPreset');
    const presets = loadUserPresets();
    const names = Object.keys(presets).sort((a, b) => a.localeCompare(b));
    sel.innerHTML = '';
    if (names.length === 0) {
      sel.innerHTML = '<option value="">(nenhum salvo)</option>';
    } else {
      for (const n of names) {
        const o = document.createElement('option');
        o.value = n; o.textContent = n;
        sel.appendChild(o);
      }
      if (selectName && presets[selectName]) sel.value = selectName;
    }
    $('btnLoadUser').disabled = names.length === 0;
    $('btnDeleteUser').disabled = names.length === 0;
  }

  function bindUserPresets() {
    $('btnSaveUser').addEventListener('click', () => {
      const name = (prompt('Nome do preset:') || '').trim();
      if (!name) return;
      const presets = loadUserPresets();
      if (presets[name] && !confirm('Já existe um preset "' + name + '". Substituir?')) return;
      const s = {};
      for (const k of Object.keys(DEFAULT_SETTINGS)) s[k] = state[k];
      presets[name] = s;
      try {
        localStorage.setItem(STORAGE_PRESETS, JSON.stringify(presets));
      } catch (e) { toast('Não foi possível salvar (armazenamento do navegador cheio ou bloqueado).'); return; }
      state.preset = 'user:' + name;
      presetModified = false;
      renderPresetSelection();
      renderUserPresets(name);
      persist();
      toast('Preset "' + name + '" salvo.');
    });
    $('btnLoadUser').addEventListener('click', () => {
      const name = $('selUserPreset').value;
      const p = loadUserPresets()[name];
      if (!p) return;
      applyPreset('user:' + name, Object.assign({}, DEFAULT_SETTINGS, p));
      toast('Preset "' + name + '" carregado.');
    });
    $('btnDeleteUser').addEventListener('click', () => {
      const name = $('selUserPreset').value;
      const presets = loadUserPresets();
      if (!presets[name] || !confirm('Excluir o preset "' + name + '"?')) return;
      delete presets[name];
      localStorage.setItem(STORAGE_PRESETS, JSON.stringify(presets));
      renderUserPresets();
    });
  }

  // ------------------------------------------------------------ medidor e gráfico
  const HISTORY = 700;
  const hist = { inp: new Float32Array(HISTORY), out: new Float32Array(HISTORY), pos: 0 };
  let lastMsg = null;
  let viewCenter = 57;

  function onTunerMessage(m) {
    if (!m) return;
    if (m.type === 'ready') {
      audio.latency = m.latency / m.sampleRate;
      updateLatency();
      return;
    }
    if (m.type !== 'pitch') return;
    lastMsg = m;
    hist.inp[hist.pos] = m.voiced ? m.midiIn : NaN;
    hist.out[hist.pos] = m.voiced ? m.midiOut : NaN;
    hist.pos = (hist.pos + 1) % HISTORY;
    if (keyDetect.active && m.voiced) keyDetect.add(m.midiIn);
  }

  function updateLatency() {
    const ctx = audio.ctx;
    if (!ctx) return;
    const io = (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
    const total = audio.latency + io;
    $('latencyText').textContent = Math.round(total * 1000) + ' ms';
    $('latencyText').title = 'Autotune: ' + Math.round(audio.latency * 1000) + ' ms + placa de som/navegador: ' + Math.round(io * 1000) + ' ms';
  }

  function resetReadout() {
    $('noteIn').textContent = '--';
    $('noteOut').textContent = '--';
    $('centsIn').innerHTML = '&nbsp;';
    $('centsOut').innerHTML = '&nbsp;';
    $('meterFill').style.width = '0%';
    $('levelText').textContent = '-∞ dB';
    lastMsg = null;
    hist.inp.fill(NaN); hist.out.fill(NaN);
  }

  function renderReadout() {
    const m = lastMsg;
    if (!m) return;
    if (m.voiced) {
      const a = midiToNoteName(m.midiIn);
      const b = midiToNoteName(m.midiOut);
      $('noteIn').textContent = a.name;
      $('centsIn').textContent = signedCents(a.cents);
      $('noteOut').textContent = b.name;
      $('centsOut').textContent = signedCents(b.cents);
    } else {
      $('noteIn').textContent = '--';
      $('noteOut').textContent = '--';
      $('centsIn').innerHTML = '&nbsp;';
      $('centsOut').innerHTML = '&nbsp;';
    }
    const db = Math.max(-70, m.level);
    const pct = ((db + 70) / 70) * 100;
    const fill = $('meterFill');
    fill.style.width = pct + '%';
    fill.classList.toggle('hot', db > -6);
    fill.classList.toggle('low', db < -45);
    $('levelText').textContent = db <= -70 ? '-∞ dB' : Math.round(db) + ' dB';
  }

  function signedCents(c) {
    if (c === 0) return 'afinado';
    return (c > 0 ? '+' : '') + c + ' cents';
  }

  const canvas = $('pitchCanvas');
  const g2 = canvas.getContext('2d');

  function drawGraph() {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    g2.setTransform(dpr, 0, 0, dpr, 0, 0);
    g2.clearRect(0, 0, w, h);

    // centraliza a vista nas notas recentes
    let sum = 0, cnt = 0;
    for (let i = 0; i < HISTORY; i++) { const v = hist.out[i]; if (v === v) { sum += v; cnt++; } }
    if (cnt > 10) viewCenter += (sum / cnt - viewCenter) * 0.05;
    const span = 14;
    const lo = viewCenter - span / 2;
    const y = (midi) => h - ((midi - lo) / span) * h;

    const allowed = allowedNotes();
    g2.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    g2.textBaseline = 'middle';
    for (let n = Math.floor(lo); n <= Math.ceil(lo + span); n++) {
      const pc = ((n % 12) + 12) % 12;
      const yy = Math.round(y(n)) + 0.5;
      const on = allowed[pc];
      g2.strokeStyle = on ? 'rgba(232, 200, 120, 0.22)' : 'rgba(255,255,255,0.05)';
      g2.lineWidth = 1;
      g2.beginPath(); g2.moveTo(40, yy); g2.lineTo(w, yy); g2.stroke();
      if (on) {
        g2.fillStyle = 'rgba(232, 200, 120, 0.75)';
        g2.fillText(midiToNoteName(n).name, 6, yy);
      }
    }

    const plot = (arr, color, width) => {
      g2.strokeStyle = color;
      g2.lineWidth = width;
      g2.lineJoin = 'round';
      g2.beginPath();
      let pen = false;
      for (let i = 0; i < HISTORY; i++) {
        const v = arr[(hist.pos + i) % HISTORY];
        const xx = 40 + (i / (HISTORY - 1)) * (w - 40);
        if (v === v) {
          const yy = y(v);
          if (pen) g2.lineTo(xx, yy); else g2.moveTo(xx, yy);
          pen = true;
        } else pen = false;
      }
      g2.stroke();
    };
    plot(hist.inp, 'rgba(200, 205, 215, 0.45)', 1.5);
    plot(hist.out, '#ff7a45', 2.5);
  }

  function frame() {
    renderReadout();
    drawGraph();
    if (keyDetect.active) keyDetect.tick();
    if (recording.active) $('recLabel').textContent = 'Parar ' + fmtTime((performance.now() - recording.t0) / 1000);
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------ detecção de tom
  const keyDetect = {
    active: false, t0: 0, duration: 10, hist: new Array(12).fill(0), voicedTime: 0,
    start() {
      this.active = true;
      this.t0 = performance.now();
      this.hist.fill(0);
      this.voicedTime = 0;
      $('detectStatus').hidden = false;
      $('detectText').textContent = 'Cante a melodia da música por 10 segundos…';
      $('btnDetectKey').textContent = 'Cancelar';
    },
    add(midi) {
      const r = Math.round(midi);
      const w = Math.max(0, 1 - 2 * Math.abs(midi - r)); // notas bem afinadas pesam mais
      this.hist[((r % 12) + 12) % 12] += w;
      this.voicedTime += 512 / (audio.ctx ? audio.ctx.sampleRate : 48000);
    },
    tick() {
      const t = (performance.now() - this.t0) / 1000;
      $('detectFill').style.width = Math.min(100, (t / this.duration) * 100) + '%';
      if (t >= this.duration) this.finish();
    },
    finish() {
      this.stop();
      if (this.voicedTime < 2.5) {
        toast('Não ouvi voz suficiente. Tente de novo cantando mais perto do microfone.', 6000);
        return;
      }
      const r = detectKey(this.hist);
      state.key = r.key;
      state.scale = r.mode === 'major' ? 'major' : 'minor';
      $('selKey').value = state.key;
      $('selScale').value = state.scale;
      onScaleChanged();
      const name = NOTE_NAMES[r.key] + ' ' + (r.mode === 'major' ? 'maior' : 'menor');
      const rel = r.mode === 'major'
        ? NOTE_NAMES[(r.key + 9) % 12] + ' menor'
        : NOTE_NAMES[(r.key + 3) % 12] + ' maior';
      toast('Tom detectado: ' + name + '. Se soar estranho, experimente o relativo (' + rel + '): usa as mesmas notas.', 9000);
    },
    stop() {
      this.active = false;
      $('detectStatus').hidden = true;
      $('btnDetectKey').textContent = 'Detectar tom';
    },
  };

  // ------------------------------------------------------------ gravação
  const recording = { active: false, L: [], R: [], t0: 0, waiting: false, onDone: null };

  function startRecording() {
    if (!audio.recorder || recording.waiting) return;
    recording.L = []; recording.R = [];
    recording.active = true;
    recording.t0 = performance.now();
    audio.recorder.port.postMessage({ type: 'start' });
    $('btnRecord').classList.add('on');
  }

  function stopRecording() {
    if (!recording.active) return;
    recording.active = false;
    recording.waiting = true;
    $('btnRecord').classList.remove('on');
    $('recLabel').textContent = 'Gravar';
    if (audio.recorder) audio.recorder.port.postMessage({ type: 'stop' });
    else finalizeRecording();
  }

  function onRecorderMessage(m) {
    if (!m) return;
    if (m.type === 'chunk') { recording.L.push(m.L); recording.R.push(m.R); }
    else if (m.type === 'done') {
      finalizeRecording();
      if (recording.onDone) recording.onDone();
    }
  }

  function finalizeRecording(sampleRate) {
    recording.waiting = false;
    const total = recording.L.reduce((a, c) => a + c.length, 0);
    if (total === 0) return;
    const L = new Float32Array(total), R = new Float32Array(total);
    let off = 0;
    for (let i = 0; i < recording.L.length; i++) {
      L.set(recording.L[i], off); R.set(recording.R[i], off);
      off += recording.L[i].length;
    }
    recording.L = []; recording.R = [];
    const sr = sampleRate || (audio.ctx ? audio.ctx.sampleRate : 48000);
    const blob = encodeWav(L, R, sr);
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const base = `voztune-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
    const fname = base + '.wav';

    const li = document.createElement('li');
    const info = document.createElement('div');
    info.className = 'rec-info';
    const presetName = (FACTORY_PRESETS.find((p) => p.id === state.preset) || {}).name || state.preset.replace(/^user:/, '');
    info.innerHTML = '<strong></strong><span></span>';
    info.querySelector('strong').textContent = base;
    info.querySelector('span').textContent = fmtTime(total / sr) + ' · ' + presetName;
    const player = document.createElement('audio');
    player.controls = true;
    player.src = url;
    const a = document.createElement('a');
    a.href = url; a.download = fname; a.className = 'btn'; a.textContent = 'Baixar WAV';
    // MP3: convertido só quando pedido (leva alguns segundos), depois fica pronto
    const mp3Btn = document.createElement('button');
    mp3Btn.type = 'button'; mp3Btn.className = 'btn'; mp3Btn.textContent = 'Baixar MP3';
    mp3Btn.title = 'MP3 ' + MP3_BITRATE + ' kbps estéreo';
    let mp3Url = null, deleted = false;
    mp3Btn.addEventListener('click', async () => {
      if (mp3Url) { downloadUrl(mp3Url, base + '.mp3'); return; }
      mp3Btn.disabled = true;
      mp3Btn.textContent = 'Convertendo… 0%';
      try {
        const blob = await encodeMp3(L, R, sr, (f) => { mp3Btn.textContent = 'Convertendo… ' + Math.round(f * 100) + '%'; });
        if (deleted) return;
        mp3Url = URL.createObjectURL(blob);
        downloadUrl(mp3Url, base + '.mp3');
      } catch (err) {
        console.error(err);
        toast('Não foi possível gerar o MP3: ' + (err && err.message ? err.message : err), 7000);
      } finally {
        mp3Btn.disabled = false;
        mp3Btn.textContent = 'Baixar MP3';
      }
    });

    const del = document.createElement('button');
    del.type = 'button'; del.className = 'btn btn-ghost'; del.textContent = 'Apagar';
    del.addEventListener('click', () => {
      deleted = true;
      URL.revokeObjectURL(url);
      if (mp3Url) URL.revokeObjectURL(mp3Url);
      li.remove();
      $('recEmpty').hidden = $('recList').children.length > 0;
    });
    li.append(info, player, a, mp3Btn, del);
    $('recList').prepend(li);
    $('recEmpty').hidden = true;
  }

  function downloadUrl(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function fmtTime(s) {
    const m = Math.floor(s / 60), r = Math.floor(s % 60);
    return m + ':' + String(r).padStart(2, '0');
  }

  // ------------------------------------------------------------ misc
  let toastTimer = 0;
  function toast(msg, ms) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms || 3500);
  }

  function bindTransport() {
    $('btnPower').addEventListener('click', () => (audio.running ? stopAudio() : startAudio()));
    $('chkMonitor').addEventListener('change', () => {
      if (audio.monitor) audio.monitor.gain.setTargetAtTime($('chkMonitor').checked ? 1 : 0, audio.ctx.currentTime, 0.02);
    });
    $('chkBypass').addEventListener('change', sendTunerParams);
    $('btnRecord').addEventListener('click', () => (recording.active ? stopRecording() : startRecording()));
    $('btnDetectKey').addEventListener('click', () => (keyDetect.active ? keyDetect.stop() : keyDetect.start()));
    $('selDevice').addEventListener('change', async () => {
      try {
        await openMic($('selDevice').value);
      } catch (err) {
        toast('Não consegui abrir esse microfone: ' + err.message, 6000);
      }
    });
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', () => { if (audio.running) refreshDevices(); });
    }
  }

  function init() {
    buildSliders();
    buildSelects();
    buildNoteKeys();
    buildPresetGrid();
    renderUserPresets();
    bindUserPresets();
    bindTransport();

    for (const id of Object.keys(CONTROLS)) setControl(id, state[id]);
    $('selKey').value = state.key;
    $('selScale').value = state.scale;
    $('selDelayDiv').value = DELAY_DIVISIONS[state.delayDiv] ? state.delayDiv : '1/8';
    $('inpBpm').value = state.bpm;
    const base = currentPresetBase();
    presetModified = !!base && Object.keys(DEFAULT_SETTINGS).some((k) => base[k] !== state[k]);
    renderPresetSelection();
    renderNoteKeys();
    resetReadout();
    requestAnimationFrame(frame);
  }

  init();

  // usado pelos testes automatizados
  window.__voztune = { state, audio, applyPreset, keyDetect };
})();
