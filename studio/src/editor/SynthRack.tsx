/*
 * Aba Synth do rack: painel completo estilo Minimoog (3 osciladores, ruído,
 * filtro ladder com envelope, envelope de volume, LFO e glide) e os volumes
 * do synth na voz e do teclado.
 */
import { Seg } from '../components/Controls';
import { Knob } from '../components/Knob';
import {
  LFO_WAVES, OCTAVES, SYNTH_CONTROLS, SYNTH_SOUNDS, WAVES, defaultSynth, soundOf,
  type SynthKey, type SynthPatch,
} from '../lib/synth';
import { cx } from '../lib/util';

export interface SynthRackProps {
  synth: SynthPatch;
  set: (patch: Partial<SynthPatch>, discrete?: boolean) => void;
  setInfo: (t: string | null) => void;
}

const DEF = defaultSynth();

export function SynthRack({ synth, set, setInfo }: SynthRackProps) {
  const knob = (k: SynthKey, size = 44) => (
    <Knob key={k} id={'sy-' + k} def={SYNTH_CONTROLS[k]!} value={synth[k]} defaultValue={DEF[k]}
      onChange={(v, d) => set({ [k]: v } as Partial<SynthPatch>, d)} size={size} onInfo={setInfo} />
  );
  const hint = (t: string) => ({ onMouseEnter: () => setInfo(t), onMouseLeave: () => setInfo(null) });
  const sound = soundOf(synth);
  const on = synth.voice > 0;

  return (
    <div className="module synth">
      <div className="module-head synth-head" {...hint('Sons prontos: pontos de partida clássicos de Minimoog. Trocar o som não mexe nos volumes Na voz e Teclado.')}>
        <label className="field-label" htmlFor="sy-sound">Som</label>
        <select id="sy-sound" className="select" value={sound} onChange={(e) => {
          const s = SYNTH_SOUNDS.find((x) => x.id === e.target.value);
          if (s) set({ ...s.v }, true);
        }}>
          {!sound && <option value="">Personalizado</option>}
          {SYNTH_SOUNDS.map((s) => <option key={s.id} value={s.id} title={s.desc}>{s.name}</option>)}
        </select>
      </div>

      <div className="fx-body synth-body">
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
          <h3>Filtro (ladder 24 dB)</h3>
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
          <div className="fx-knobs" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            {knob('lfr')}{knob('lfp')}{knob('lff')}
          </div>
        </section>
      </div>
    </div>
  );
}
