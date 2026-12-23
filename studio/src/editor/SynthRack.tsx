/*
 * Aba Synth do rack: painel completo estilo Minimoog (3 osciladores, ruído,
 * filtro ladder com envelope, envelope de volume, LFO e glide) e os volumes
 * do synth na voz e do teclado.
 */
import { useState } from 'react';
import { MenuButton, Modal, Seg, Switch, type MenuItem } from '../components/Controls';
import { Icon } from '../components/Icon';
import { Knob } from '../components/Knob';
import {
  ARP_MODES, DIVS, LFO_WAVES, OCTAVES, SYNTH_CONTROLS, SYNTH_SOUNDS, WAVES, defaultSynth, soundOf,
  type SynthKey, type SynthPatch,
} from '../lib/synth';
import { cx } from '../lib/util';
import { BASIS } from './Rack';

export interface SynthRackProps {
  synth: SynthPatch;
  set: (patch: Partial<SynthPatch>, discrete?: boolean) => void;
  setInfo: (t: string | null) => void;
  /** Página Synths: sem voz, mostra só o volume e o BPM. */
  solo?: { bpm: number; setBpm: (v: number) => void };
}

const DEF = defaultSynth();

export function SynthRack({ synth, set, setInfo, solo }: SynthRackProps) {
  const [sources, setSources] = useState(false);
  const knob = (k: SynthKey, size = 44) => (
    <Knob key={k} id={'sy-' + k} def={SYNTH_CONTROLS[k]!} value={synth[k]} defaultValue={DEF[k]}
      onChange={(v, d) => set({ [k]: v } as Partial<SynthPatch>, d)} size={size} onInfo={setInfo} />
  );
  const hint = (t: string) => ({ onMouseEnter: () => setInfo(t), onMouseLeave: () => setInfo(null) });
  const sound = soundOf(synth);
  const cur = SYNTH_SOUNDS.find((x) => x.id === sound);
  const fam = cur?.famous;
  const on = synth.voice > 0;
  const divSel = (k: 'ard' | 'dld', label: string) => (
    <select className="select select-sm" aria-label={label} value={synth[k]} onChange={(e) => set({ [k]: Number(e.target.value) }, true)}>
      {DIVS.map((d, i) => <option key={i} value={i}>{d.label}</option>)}
    </select>
  );

  const opt = (x: typeof SYNTH_SOUNDS[number]): MenuItem => ({
    className: 'preset-opt', checked: x.id === sound, onSelect: () => set({ ...x.v }, true),
    label: <span className="po-main"><span className="po-name">{x.name}</span><span className="po-desc">{x.desc}</span></span>,
  });
  const items: MenuItem[] = [
    { head: 'Sons básicos' }, ...SYNTH_SOUNDS.filter((x) => !x.famous).map(opt),
    { sep: true }, { head: 'Músicas de trap' }, ...SYNTH_SOUNDS.filter((x) => x.famous).map(opt),
  ];

  return (
    <div className="module synth">
      <div className="module-head synth-head" {...hint('Sons prontos: pontos de partida clássicos e os synths de músicas de trap. Trocar o som não mexe nos volumes Na voz e Teclado.')}>
        <MenuButton className="preset-btn" label={`Som do synth: ${cur ? cur.name : 'Personalizado'}`} items={items} width={340} align="start">
          <span className="preset-btn-text">
            <span className="dim">Som</span>
            <span className="preset-btn-name">{cur ? cur.name : 'Personalizado'}</span>
          </span>
          <Icon name="chevronDown" size={16} />
        </MenuButton>
      </div>
      {fam && (
        <div className="preset-meta synth-meta">
          <span className={cx('tag', BASIS[fam.basis].cls)}>{BASIS[fam.basis].label}</span>
          <button type="button" className="link-btn" onClick={() => setSources(true)}>De onde vêm esses valores?</button>
          <span className="synth-gear">{fam.song} · {fam.gear}</span>
        </div>
      )}

      <div className="fx-body synth-body">
        {solo ? (
          <section className="fx-sec">
            <h3>Volume e andamento</h3>
            <div className="fx-knobs" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', alignItems: 'center' }}>
              {knob('keys', 52)}
              <label className="solo-bpm" {...hint('BPM: quantas batidas por minuto. O arpejador e o eco do synth seguem essa velocidade.')}>
                <span className="field-label">BPM</span>
                <input className="input mono" type="number" min={40} max={240} key={solo.bpm} defaultValue={solo.bpm} aria-label="BPM"
                  onBlur={(e) => solo.setBpm(Math.min(240, Math.max(40, Math.round(Number(e.target.value)) || solo.bpm)))}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
              </label>
            </div>
          </section>
        ) : (
        <section className="fx-sec">
          <h3>Onde ele toca</h3>
          <div className="fx-knobs" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            {knob('voice', 52)}
            {knob('keys', 52)}
          </div>
          <p className="synth-note">
            <span className={cx('tab-led', on && 'on')} /> {on ? 'Tocando a nota que você canta, junto com a voz.' : 'Na voz desligado: o synth toca só pelo teclado.'}
          </p>
        </section>
        )}

        <section className="fx-sec">
          <h3>Vozes</h3>
          <div className="lfo-row" {...hint('Mono: uma nota por vez, a última tecla manda e desliza com o glide (como o Minimoog). Poli: até 6 notas juntas, para acordes (como nos sinos de STARGAZING). O synth na voz é sempre uma nota só.')}>
            <Seg<string> label="Modo das vozes" value={String(synth.poly)} onChange={(v) => set({ poly: Number(v) }, true)}
              options={[{ value: '0', label: 'Mono' }, { value: '1', label: 'Poli (acordes)' }]} />
          </div>
          <div className="fx-knobs" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            {knob('uni')}{knob('uds')}{knob('ana')}
          </div>
        </section>

        <section className="fx-sec">
          <h3>Osciladores</h3>
          {[1, 2, 3].map((o) => {
            const w = ('w' + o) as SynthKey, oc = ('oc' + o) as SynthKey;
            return (
              <div key={o} className={cx('osc-row', synth[('lv' + o) as SynthKey] === 0 && 'mute')}>
                <span className="osc-num" aria-hidden="true">{o}</span>
                <div className="osc-sel">
                  <select className="select select-sm" aria-label={`Forma de onda do oscilador ${o}`} value={synth[w]}
                    onChange={(e) => set({ [w]: Number(e.target.value) } as Partial<SynthPatch>, true)}
                    {...hint('Forma de onda: Triângulo é suave, Serra é brilhante (o som clássico), Quadrada é oca e os Pulsos são anasalados.')}>
                    {WAVES.map((n, i) => <option key={i} value={i}>{n}</option>)}
                  </select>
                  <select className="select select-sm" aria-label={`Oitava do oscilador ${o}`} value={synth[oc]}
                    onChange={(e) => set({ [oc]: Number(e.target.value) } as Partial<SynthPatch>, true)}
                    {...hint("Oitava em pés, como no órgão e no Minimoog: 8' é a nota tocada, 16' uma oitava abaixo, 4' uma acima.")}>
                    {OCTAVES.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}
                  </select>
                </div>
                {knob(('st' + o) as SynthKey, 38)}
                {knob(('fn' + o) as SynthKey, 38)}
                {knob(('lv' + o) as SynthKey, 38)}
                {knob(('bn' + o) as SynthKey, 38)}
              </div>
            );
          })}
          <div className="osc-row noise-row">
            <span className="osc-num" aria-hidden="true">R</span>
            <div className="osc-sel" {...hint('Cor do ruído: Branco é chiado brilhante, Rosa é mais grave, parecido com vento ou sopro.')}>
              <Seg<string> label="Cor do ruído" value={String(synth.nzc)} onChange={(v) => set({ nzc: Number(v) }, true)}
                options={[{ value: '0', label: 'Branco' }, { value: '1', label: 'Rosa' }]} />
            </div>
            {knob('nz', 38)}
          </div>
        </section>

        <section className="fx-sec">
          <h3>Filtro</h3>
          <div className="lfo-row" {...hint('Inclinação do filtro passa-baixa. 24 dB é o do Minimoog: corta forte e a ressonância chega a assobiar sozinha. 12 dB corta mais suave e deixa passar mais brilho: é o filtro padrão do Serum, usado no tutorial de 20 Min.')}>
            <Seg<string> label="Inclinação do filtro" value={String(synth.fsl)} onChange={(v) => set({ fsl: Number(v) }, true)}
              options={[{ value: '0', label: '24 dB (Moog)' }, { value: '1', label: '12 dB (suave)' }]} />
          </div>
          <div className="fx-knobs" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            {knob('cut', 52)}{knob('res', 52)}{knob('env', 52)}
          </div>
          <div className="fx-knobs" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            {knob('kbd')}{knob('drv')}{knob('glide')}
          </div>
        </section>

        <section className="fx-sec">
          <h3>Envelope do filtro</h3>
          <div className="fx-knobs adsr" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            {knob('fa', 40)}{knob('fd', 40)}{knob('fs', 40)}{knob('fr', 40)}
          </div>
        </section>

        <section className="fx-sec">
          <h3>Envelope do volume</h3>
          <div className="fx-knobs adsr" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            {knob('aa', 40)}{knob('ad', 40)}{knob('as', 40)}{knob('ar', 40)}
          </div>
        </section>

        <section className="fx-sec">
          <h3>LFO (modulação)</h3>
          <div className="lfo-row" {...hint('Forma do LFO: Triângulo sobe e desce suave (vibrato), Quadrada alterna entre dois valores (trinado), Aleatória sorteia um valor a cada ciclo (som de computador antigo).')}>
            <Seg<string> label="Forma do LFO" value={String(synth.lfw)} onChange={(v) => set({ lfw: Number(v) }, true)}
              options={LFO_WAVES.map((n, i) => ({ value: String(i), label: n }))} />
          </div>
          <div className="fx-knobs" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            {knob('lfr', 40)}{knob('lfp', 40)}{knob('lff', 40)}{knob('lpw', 40)}
          </div>
        </section>

        <section className="fx-sec">
          <h3>Afinação</h3>
          <p className="synth-note">No começo da nota, ao soltar a tecla e no pitch bend (a faixa ao lado do teclado, ou as setas ↑ e ↓).</p>
          <div className="fx-knobs" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
            {knob('pe', 40)}{knob('pd', 40)}{knob('pr', 40)}{knob('prd', 40)}{knob('pbr', 40)}
          </div>
        </section>

        <section className="fx-sec">
          <h3>Arpejador</h3>
          <div className="arp-row" {...hint('Arpejador: segure as notas de um acorde e ele toca uma de cada vez, no tempo da música (o BPM do projeto). Funciona no teclado e na faixa gravada.')}>
            <select className="select select-sm" aria-label="Modo do arpejador" value={synth.arp} onChange={(e) => set({ arp: Number(e.target.value) }, true)}>
              {ARP_MODES.map((n, i) => <option key={i} value={i}>{n}</option>)}
            </select>
            {divSel('ard', 'Divisão do arpejador')}
          </div>
          <div className={cx('fx-knobs', synth.arp === 0 && 'dim-off')} style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            {knob('aro')}
          </div>
        </section>

        <section className="fx-sec">
          <h3>Efeitos do synth</h3>
          <p className="synth-note">Valem para o teclado e a faixa gravada. O synth na voz passa pelos efeitos da voz.</p>
          <div className="arp-row" {...hint('Chorus estilo Juno: I é lento e suave, II é mais rápido e intenso.')}>
            <span className="field-label">Chorus</span>
            <Seg<string> label="Modo do chorus" value={String(synth.chm)} onChange={(v) => set({ chm: Number(v) }, true)}
              options={[{ value: '0', label: 'Desligado' }, { value: '1', label: 'I' }, { value: '2', label: 'II' }]} />
          </div>
          <div className="arp-row" {...hint('Divisão do eco no tempo da música. Pingue-pongue: as repetições saem na direita e na esquerda, alternando.')}>
            <span className="field-label">Eco</span>
            {divSel('dld', 'Divisão do eco')}
            <Switch checked={synth.dlp === 1} onChange={(v) => set({ dlp: v ? 1 : 0 }, true)} label="Pingue-pongue" />
          </div>
          <div className="fx-knobs" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
            {knob('cho', 40)}{knob('dly', 40)}{knob('dlf', 40)}{knob('rvb', 40)}{knob('rvs', 40)}
          </div>
          <div className="fx-knobs" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
            {knob('eqg', 40)}{knob('eqa', 40)}
          </div>
        </section>
      </div>

      {sources && fam && cur && (
        <Modal title={`${cur.name}: de onde vêm os valores`} onClose={() => setSources(false)}>
          <p className="muted" style={{ lineHeight: 1.6 }}><strong>{fam.song}</strong>. Aparelho original: {fam.gear}.</p>
          <p className="muted" style={{ lineHeight: 1.6 }}>{fam.sourced}</p>
          <ul className="src-list">
            {fam.sources.map((x) => (
              <li key={x.url}><a href={x.url} target="_blank" rel="noopener noreferrer">{x.label} <Icon name="external" size={13} /></a></li>
            ))}
          </ul>
          <p className="field-hint">São aproximações de timbre feitas com este synth (3 osciladores, filtro ladder e efeitos simples), não os patches originais. Quase nenhum artista publicou os valores exatos.</p>
        </Modal>
      )}
    </div>
  );
}
