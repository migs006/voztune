import { useEffect, useRef, useState } from 'react';
import { HSlider, Seg, Switch } from '../components/Controls';
import { Icon, SwapIcon } from '../components/Icon';
import { toast } from '../components/Toasts';
import { engine } from '../engine/engine';
import { CONTROLS, INFO } from '../lib/controls';
import { fmtClock } from '../lib/util';
import { actions, useStore } from '../store/store';
import { CallDialog, isVirtual } from './CallDialog';
import { OutMeter, useEngine } from './Transport';

/**
 * Ganho de entrada em destaque: o controle, o medidor logo abaixo e uma dica que diz,
 * enquanto você canta, se o nível está bom, baixo ou alto demais.
 */
function GainBlock({ onInfo }: { onInfo: (t: string | null) => void }) {
  const gain = useStore((s) => s.prefs.inputGain);
  const fill = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    let hotUntil = 0, goodUntil = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const f = engine.last;
      const db = engine.micOn && f ? Math.max(-70, f.level) : -70;
      const el = fill.current, t = tip.current;
      if (!el || !t) return;
      el.style.width = ((db + 70) / 70) * 100 + '%';
      el.classList.toggle('hot', db > -6);
      el.classList.toggle('low', db < -45);
      // a dica segura o último aviso por um tempo, para não piscar entre as sílabas
      const now = performance.now();
      if (db > -6) hotUntil = now + 1500;
      else if (db > -30) goodUntil = now + 2500;
      const st = !engine.micOn ? 'off' : now < hotUntil ? 'hot' : now < goodUntil ? 'good' : 'low';
      if (t.dataset.st !== st) {
        t.dataset.st = st;
        t.textContent = st === 'off' ? 'Ligue o microfone e cante para ajustar'
          : st === 'hot' ? 'Alto demais: abaixe o ganho'
            : st === 'good' ? 'Nível bom'
              : 'Baixo: cante ou aumente o ganho';
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const def = CONTROLS.inputGain!;
  return (
    <div className="mic-gain">
      <HSlider id="mic-gain" def={def} label="Ganho de entrada" value={gain} defaultValue={0} onInfo={onInfo}
        onChange={(v) => { actions.setPrefs({ inputGain: v }); engine.setInputGain(v); }} />
      <div className="meter in-meter" title="Nível de entrada"><span className="meter-fill" ref={fill} /></div>
      <span className="gain-tip" ref={tip} />
    </div>
  );
}

/** Atraso total medido (microfone -> fone), com a explicação de cada parte ao passar o mouse. */
function LatencyTag({ onInfo }: { onInfo: (t: string | null) => void }) {
  const [parts, setParts] = useState(() => engine.latencyParts());
  useEffect(() => {
    const id = setInterval(() => setParts(engine.latencyParts()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!engine.micOn || !parts.tuner) return null;
  const ms = (v: number) => Math.round(v * 1000);
  const sys = parts.input + parts.base + parts.output;
  const total = parts.tuner + sys;
  const slowOut = parts.output > 0.06;
  const text = `Atraso total: cerca de ${ms(total)} ms entre cantar e se ouvir. ` +
    `Auto-Tune ${ms(parts.tuner)} ms (diminui escolhendo a faixa da voz Média ou Aguda no painel ao lado); ` +
    `navegador e placa de som ${ms(sys)} ms (entrada ${ms(parts.input)}, processamento ${ms(parts.base)}, saída ${ms(parts.output)}).` +
    (slowOut ? ' A saída está lenta: fone Bluetooth costuma somar 100 ms ou mais. Use fone com fio.' : ' Fone Bluetooth soma 100 ms ou mais: prefira fone com fio.');
  return (
    <span className={'lat-tag mono' + (slowOut || total > 0.1 ? ' warn' : '')} tabIndex={0} aria-label={text}
      onMouseEnter={() => onInfo(text)} onMouseLeave={() => onInfo(null)} onFocus={() => onInfo(text)} onBlur={() => onInfo(null)}>
      Atraso {ms(total)} ms
    </span>
  );
}

export function MicBar({ onTake, onInfo, hasBeat }: { onTake: (buf: AudioBuffer) => void; onInfo: (t: string | null) => void; hasBeat?: boolean }) {
  useEngine();
  const prefs = useStore((s) => s.prefs);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [recT0, setRecT0] = useState(0);
  const [, force] = useState(0);
  const [callOpen, setCallOpen] = useState(false);

  useEffect(() => { engine.devices().then(setDevices).catch(() => undefined); }, [engine.micOn]);
  useEffect(() => {
    if (!engine.recording) return;
    const id = setInterval(() => force((x) => x + 1), 250);
    return () => clearInterval(id);
  }, [engine.recording]);

  const toggleMic = async () => {
    if (engine.micOn) { await engine.stopMic(); return; }
    await startMic();
  };

  const startMic = async () => {
    setBusy(true);
    try {
      engine.setMonitorMic(prefs.monitor);
      engine.setMonitorVolume(prefs.monitorVol);
      engine.setInputGain(prefs.inputGain);
      const id = await engine.startMic(prefs.deviceId);
      if (id && id !== prefs.deviceId) actions.setPrefs({ deviceId: id });
      setDevices(await engine.devices());
      if (!prefs.monitor && !engine.callOn) toast('Microfone ligado. Ponha o fone e ative "Ouvir no fone" para se escutar com o Auto-Tune.', 'info', 6000);
    } catch (e) {
      const err = e as DOMException;
      if (err.name === 'AbortError') return; // desligado (ou trocado) antes de terminar de ligar
      let msg = 'Não foi possível ligar o microfone: ' + err.message;
      if (err.name === 'NotAllowedError') msg = 'Permissão do microfone negada. Libere no ícone ao lado do endereço do site e tente de novo.';
      if (err.name === 'NotFoundError') msg = 'Nenhum microfone encontrado.';
      if (err.name === 'NotReadableError') msg = 'O microfone está em uso por outro programa.';
      toast(msg, 'error', 8000);
    } finally { setBusy(false); }
  };

  const toggleRec = async () => {
    if (engine.finishing) return; // já está parando
    if (engine.recording) {
      const buf = await engine.stopRecording();
      if (buf) onTake(buf); else toast('Gravação curta demais.', 'error');
    } else {
      engine.startRecording();
      setRecT0(performance.now());
    }
  };

  return (
    <div className="transport mic-bar">
      <div className="tp-group">
        <button type="button" className={'btn ' + (engine.micOn ? '' : 'btn-primary')} disabled={busy} onClick={toggleMic}>
          {busy ? <span className="spinner" /> : <Icon name="mic" size={16} />} {engine.micOn ? 'Desligar microfone' : 'Ligar microfone'}
        </button>
        <button type="button" className={'rec-btn' + (engine.recording ? ' on' : '')} disabled={!engine.micOn} onClick={toggleRec}
          aria-label={engine.recording ? 'Parar gravação' : 'Gravar'} title={engine.recording ? 'Parar gravação' : 'Gravar a voz'}>
          <SwapIcon on={engine.recording} a="record" b="stop" size={14} />
        </button>
        <span className="rec-time mono">{engine.recording ? fmtClock((performance.now() - recT0) / 1000, 1) : engine.micOn ? (hasBeat ? 'Grava junto com o beat' : 'Pronto para gravar') : ''}</span>
        {hasBeat && !engine.recording && (
          <button type="button" className={'btn btn-sm' + (engine.beatPlaying ? ' btn-on' : '')} onClick={() => engine.toggleBeat()}
            onMouseEnter={() => onInfo('Tocar o beat para ensaiar. Ao gravar, o beat recomeça do início sozinho e a voz fica no tempo dele.')} onMouseLeave={() => onInfo(null)}>
            <Icon name={engine.beatPlaying ? 'stop' : 'music'} size={14} /> {engine.beatPlaying ? 'Parar beat' : 'Tocar beat'}
          </button>
        )}
      </div>

      <GainBlock onInfo={onInfo} />

      <div className="tp-group tp-push" onMouseEnter={() => onInfo(INFO.compare)} onMouseLeave={() => onInfo(null)}>
        <Seg label="Comparar" value={engine.comparing ? 'a' : 'b'} onChange={(v) => engine.setCompare(v === 'a')}
          options={[{ value: 'a', label: 'Original' }, { value: 'b', label: 'Processado' }]} />
      </div>
      <span className="tp-break" />

      <div className="tp-group tp-dev">
        <select className="select" aria-label="Microfone" value={prefs.deviceId}
          onChange={async (e) => { actions.setPrefs({ deviceId: e.target.value }); if (engine.micOn) { try { await engine.startMic(e.target.value); } catch (err) { if ((err as Error).name !== 'AbortError') toast((err as Error).message, 'error'); } } }}>
          <option value="">Microfone padrão</option>
          {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microfone ${i + 1}`}{isVirtual(d.label) ? ' (cabo virtual, não use aqui)' : ''}</option>)}
        </select>
      </div>

      <div className="tp-group" onMouseEnter={() => onInfo('Usar em chamadas: manda sua voz com o Auto-Tune e os efeitos para o Discord, o Meet ou o Zoom, por um cabo de áudio virtual.')} onMouseLeave={() => onInfo(null)}>
        <button type="button" className={'btn' + (engine.callOn ? ' btn-on' : '')} onClick={() => setCallOpen(true)}>
          <Icon name="call" size={15} /> {engine.callOn ? 'Na chamada' : 'Usar em chamadas'}
        </button>
      </div>

      <div className="tp-group mic-monitor" onMouseEnter={() => onInfo('Ouvir no fone: você escuta a própria voz com o Auto-Tune enquanto canta. Use fone para não dar microfonia. O volume do fone não muda a gravação.')} onMouseLeave={() => onInfo(null)}>
        <Switch checked={prefs.monitor} onChange={(v) => { actions.setPrefs({ monitor: v }); engine.setMonitorMic(v); }} label={<><Icon name="headphones" size={16} /> Ouvir no fone</>} />
        <div className={'mon-vol' + (prefs.monitor ? '' : ' off')}>
          <HSlider id="mon-vol" def={CONTROLS.monitorVol!} value={prefs.monitorVol} defaultValue={0}
            onChange={(v) => { actions.setPrefs({ monitorVol: v }); engine.setMonitorVolume(v); }} />
          <OutMeter />
        </div>
      </div>

      <div className="tp-group tp-push"><LatencyTag onInfo={onInfo} /></div>
      {callOpen && <CallDialog onClose={() => setCallOpen(false)} onStartMic={startMic} />}
    </div>
  );
}
