import { useState } from 'react';
import { HSlider, Modal, Power, Seg } from '../components/Controls';
import { Icon } from '../components/Icon';
import { Knob } from '../components/Knob';
import { VoiceLine } from '../components/VoiceLine';
import { allowedNotes } from '../engine/dsp';
import { keyNamePt } from '../lib/keyname';
import { CONTROLS, INFO, type ControlDef, type NumKey } from '../lib/controls';
import type { TuneSettings, UserPreset, VoiceRange } from '../lib/types';
import { cx } from '../lib/util';
import { actions, useStore } from '../store/store';
import { Readout } from './Readout';

export const BASIS = {
  fonte: { label: 'Com fonte', cls: 'signal' },
  parcial: { label: 'Parte com fonte', cls: 'accent' },
  estimativa: { label: 'Estimativa', cls: '' },
} as const;

const WHITE = [0, 2, 4, 5, 7, 9, 11];
const BLACK: [number, number][] = [[1, 1], [3, 2], [6, 4], [8, 5], [10, 6]]; // [pc, posição após a n-ésima branca]

/** De onde veio o tom automático. */
export type KeyFrom = 'beat' | 'voz' | 'preset';

export interface RackProps {
  s: TuneSettings;
  defaults: TuneSettings;
  set: (patch: Partial<TuneSettings>, discrete?: boolean) => void;
  autotuneOn: boolean;
  setAutotuneOn: (v: boolean) => void;
  fxOn: boolean;
  setFxOn: (v: boolean) => void;
  presetId: string;
  modified: boolean;
  userPresets: UserPreset[];
  applyPreset: (id: string) => void;
  savePreset: () => void;
  deletePreset: (p: UserPreset) => void;
  reset: () => void;
  autoKey: boolean;
  setAutoKey: () => void;
  tryOtherKey: (() => void) | null; // null = ainda não ouviu beat nem voz
  keyFrom: KeyFrom | null;
  listening: boolean;
  liveActive: boolean;
  info: string | null;
  setInfo: (t: string | null) => void;
  showInfo: boolean;
}

function Keyboard({ s, set, onInfo }: { s: TuneSettings; set: RackProps['set']; onInfo: (t: string | null) => void }) {
  const allowed = allowedNotes(s);
  const root = s.scale === 'custom' || s.scale === 'chromatic' ? -1 : s.key;
  const pick = (pc: number) => set({ key: pc, scale: s.scale === 'custom' || s.scale === 'chromatic' ? 'major' : s.scale }, true);
  const key = (pc: number, black: boolean, style?: React.CSSProperties) => (
    <button key={pc} type="button" style={style}
      className={cx('pk', black ? 'pk-b' : 'pk-w', allowed[pc] && 'in', pc === root && 'root')}
      aria-pressed={pc === root} aria-label={`Tom ${NOTE_NAMES[pc]} (${NOTE_NAMES_PT[pc]})${allowed[pc] ? ', na escala' : ''}`}
      title={`${NOTE_NAMES[pc]} · ${NOTE_NAMES_PT[pc]}`}
      onClick={() => pick(pc)}>
      <span className="pk-name">{NOTE_NAMES[pc]}</span>
    </button>
  );
  return (
    <div className="piano" onMouseEnter={() => onInfo(INFO.key)} onMouseLeave={() => onInfo(null)}>
      {WHITE.map((pc) => key(pc, false))}
      {BLACK.map(([pc, after]) => key(pc, true, { left: `calc(${(after / 7) * 100}% - 5%)` }))}
    </div>
  );
}

/** Cartão do tom: diz em português comum o que o app escolheu e dá uma saída se soar errado. */
function KeyCard(p: RackProps) {
  const name = keyNamePt(p.s);
  const waiting = p.autoKey && !p.keyFrom;
  const why = !p.autoKey ? 'Escolhido por você'
    : p.keyFrom === 'beat' ? 'Combinando com o seu beat'
      : p.keyFrom === 'voz' ? 'Achado pela sua voz'
        : p.keyFrom === 'preset' ? 'O da música original, até eu ouvir sua voz'
          : p.listening ? 'Ouvindo sua voz…' : 'Cante um pouco e o app acha sozinho';
  return (
    <div className="key-card" onMouseEnter={() => p.setInfo(INFO.key)} onMouseLeave={() => p.setInfo(null)}>
      <div className="key-card-text" aria-live="polite">
        <span className="key-card-name">Tom {waiting ? 'automático' : name}</span>
        <span className="key-card-why">{why}</span>
      </div>
      {p.tryOtherKey && <button type="button" className="btn btn-sm" onClick={p.tryOtherKey} title="Se a voz estiver indo para notas estranhas, experimente o próximo tom mais provável">Tentar outro tom</button>}
      {!p.autoKey && <button type="button" className="btn btn-sm btn-ghost" onClick={p.setAutoKey}>Achar sozinho</button>}
    </div>
  );
}

const pct = (v: number) => v + '%';
/** Os quatro ajustes do dia a dia. Mexem nos mesmos controles dos ajustes avançados. */
const EASY: { id: string; k: NumKey; lo: string; hi: string; def: ControlDef; to: (v: number) => number; from: (v: number) => number }[] = [
  { id: 'robo', k: 'retune', lo: 'Natural', hi: 'Robô',
    def: { label: 'Efeito robô', min: 0, max: 100, step: 1, fmt: pct, help: 'No máximo a voz pula de uma nota para a outra, como a do T-Pain. No mínimo a correção é tão leve que quase não se percebe.' },
    to: (v) => Math.round(100 * (1 - Math.sqrt(v / 400))), from: (v) => Math.round(400 * (1 - v / 100) ** 2) },
  { id: 'grossura', k: 'formant', lo: 'Mais grossa', hi: 'Mais fina',
    def: { label: 'Grossura da voz', min: -5, max: 5, step: 0.5, fmt: (v) => (v === 0 ? 'normal' : (v > 0 ? '+' : '−') + String(Math.abs(v)).replace('.', ',')), help: 'Deixa a voz mais grossa ou mais fina sem mudar a nota que você cantou.' },
    to: (v) => v, from: (v) => v },
  { id: 'eco', k: 'delayMix', lo: 'Sem eco', hi: 'Muito eco',
    def: { label: 'Eco', min: 0, max: 100, step: 1, fmt: pct, help: 'Repetições da sua voz, que vão sumindo aos poucos.' }, to: (v) => v, from: (v) => v },
  { id: 'reverb', k: 'revMix', lo: 'Voz seca', hi: 'Salão grande',
    def: { label: 'Reverb', min: 0, max: 100, step: 1, fmt: pct, help: 'A sala em volta da voz. No mínimo ela fica colada no ouvido; no máximo parece longe, num salão.' }, to: (v) => v, from: (v) => v },
];

export function TuneRack(p: RackProps) {
  const [sources, setSources] = useState(false);
  const advanced = useStore((st) => st.prefs.advanced);
  const factory = FACTORY_PRESETS.find((f) => f.id === p.presetId);
  const user = p.userPresets.find((u) => u.id === p.presetId);

  const knob = (k: NumKey, size: number, large = false) => (
    <Knob id={'k-' + k} def={CONTROLS[k]!} value={p.s[k] as number} defaultValue={p.defaults[k] as number}
      onChange={(v, d) => p.set({ [k]: v } as Partial<TuneSettings>, d)} size={size} large={large} onInfo={p.setInfo} />
  );
  const tile = (id: string, name: string, sub: string, settings: Partial<TuneSettings>) => (
    <button key={id} type="button" className="voice" aria-pressed={id === p.presetId} onClick={() => p.applyPreset(id)}>
      <VoiceLine s={settings} />
      <span className="voice-name">{name}{id === p.presetId && p.modified && <i className="mod" title="Você mexeu nos ajustes" />}</span>
      <span className="voice-sub">{sub}</span>
    </button>
  );

  return (
    <div className="module">
      <div className="module-head">
        <h2>Escolha uma voz</h2>
        <button type="button" className="icon-btn" title="Voltar esta voz ao original" aria-label="Voltar esta voz ao original" disabled={!p.modified}
          onClick={p.reset} onMouseEnter={() => p.setInfo('Volta todos os controles para os valores da voz escolhida. Ctrl+Z desfaz.')} onMouseLeave={() => p.setInfo(null)}>
          <Icon name="reset" size={17} />
        </button>
        <Power on={p.autotuneOn} onChange={p.setAutotuneOn} label={p.autotuneOn ? 'Ligado' : 'Desligado'} title={INFO.power} />
      </div>

      <div className="voices" role="group" aria-label="Vozes">
        {FACTORY_PRESETS.map((f) => {
          // "Kanye West (final de Runaway)" vira duas linhas
          const m = /^(.+?) \((.+)\)$/.exec(f.name);
          return tile(f.id, m ? (m[1] === 'Kanye West' ? 'Kanye ' + m[2]!.replace('final de ', '') : m[2] === 'Daft Punk' ? m[1]! : m[2]!) : f.name, f.short, presetSettings(f) as Partial<TuneSettings>);
        })}
        {p.userPresets.map((u) => tile(u.id, u.name, 'sua voz salva', u.settings as Partial<TuneSettings>))}
        <button type="button" className="voice voice-add" onClick={p.savePreset}>
          <Icon name="plus" size={18} /> Salvar a minha
        </button>
      </div>

      {(factory || user) && (
        <p className="voice-desc">
          {factory ? factory.desc : 'Voz salva por você.'}{' '}
          {factory
            ? <button type="button" className="link-btn" onClick={() => setSources(true)}>De onde vêm esses valores?</button>
            : <button type="button" className="link-btn" onClick={() => p.deletePreset(user!)}>Apagar esta voz</button>}
        </p>
      )}
      {p.s.harm > 0 && p.s.harmMode === 3 && (
        <p className="harm-hint">Segure as notas do acorde no <strong>teclado do coro</strong>, embaixo do gráfico (ou nas letras A a Ç do computador), e cante. Cada nota vira uma cópia da sua voz.</p>
      )}

      <KeyCard {...p} />

      <div className="easy">
        {EASY.map((e) => (
          <div key={e.id} className="easy-row">
            <HSlider id={'e-' + e.id} def={e.def} value={e.to(p.s[e.k] as number)} defaultValue={e.to(p.defaults[e.k] as number)} onInfo={p.setInfo}
              onChange={(v, d) => {
                p.set({ [e.k]: e.from(v) } as Partial<TuneSettings>, d);
                // mexer num controle de algo desligado liga de volta: senão parece quebrado
                if (e.k === 'retune' || e.k === 'formant') { if (!p.autotuneOn) p.setAutotuneOn(true); } else if (!p.fxOn) p.setFxOn(true);
              }} />
            <div className="easy-ends"><span>{e.lo}</span><span>{e.hi}</span></div>
          </div>
        ))}
      </div>

      <button type="button" className="adv-toggle" aria-expanded={advanced} onClick={() => actions.setPrefs({ advanced: !advanced })}>
        Ajustes avançados <Icon name="chevronDown" size={16} />
      </button>

      {advanced && <><Readout active={p.liveActive} autotuneOn={p.autotuneOn} />

      <div className={cx('module-body', !p.autotuneOn && 'off')}>
        <div className="key-block">
          <div className="key-head">
            <span className="field-label">Tom</span>
            <span className="key-name">{keyNamePt(p.s)}</span>
          </div>
          <Keyboard s={p.s} set={p.set} onInfo={p.setInfo} />
          <div className="scale-row" onMouseEnter={() => p.setInfo(INFO.scale)} onMouseLeave={() => p.setInfo(null)}>
            <label className="field-label" htmlFor="sel-scale">Escala</label>
            <select id="sel-scale" className="select" value={p.s.scale}
              onChange={(e) => p.set(e.target.value === 'custom' ? { scale: 'custom', customNotes: allowedNotes(p.s) } : { scale: e.target.value }, true)}>
              {Object.entries(SCALES).map(([id, sc]) => <option key={id} value={id}>{sc.label.replace(' (clique nas notas)', '')}</option>)}
            </select>
          </div>
          <div className="scale-row" onMouseEnter={() => p.setInfo(INFO.voiceRange)} onMouseLeave={() => p.setInfo(null)}>
            <span className="field-label">Voz</span>
            <div className="range-seg">
              <Seg<VoiceRange> label="Faixa da voz" value={p.s.voiceRange || 'grave'} onChange={(v) => p.set({ voiceRange: v }, true)}
                options={[
                  { value: 'grave', label: 'Grave', title: 'A partir de 70 Hz: vozes bem graves. Mais atraso (~36 ms).' },
                  { value: 'media', label: 'Média', title: 'A partir de 100 Hz: a maioria das vozes masculinas. Atraso ~25 ms.' },
                  { value: 'aguda', label: 'Aguda', title: 'A partir de 150 Hz: vozes agudas e femininas. Menor atraso (~17 ms).' },
                ]} />
            </div>
          </div>
        </div>

        <div className="knobs-main">
          {knob('retune', 104, true)}
          <div className="knobs-side">
            {knob('humanize', 58)}
            {knob('flex', 58)}
          </div>
        </div>
        <div className="knobs-row">
          {knob('transpose', 48)}
          {knob('formant', 48)}
          {knob('mix', 48)}
          {knob('octave', 48)}
        </div>
        <div className="vib-row">
          <span className="field-label">Vibrato criado</span>
          <div className="vib-knobs">
            {knob('vibDepth', 48)}
            {knob('vibRate', 48)}
            {knob('vibDelay', 48)}
          </div>
        </div>
        <div className="talk-row" onMouseEnter={() => p.setInfo(INFO.distStyle)} onMouseLeave={() => p.setInfo(null)}>
          {knob('dist', 48)}
          <div className="talk-harm">
            <span className="field-label">Estilo da distorção</span>
            <Seg<string> label="Estilo da distorção" value={String(p.s.distStyle ?? 2)} onChange={(v) => p.set({ distStyle: Number(v) }, true)}
              options={[
                { value: '0', label: 'Leve', title: 'Válvula: aquece e encorpa sem rasgar.' },
                { value: '1', label: 'Rádio', title: 'Megafone/telefone: banda estreita e saturação forte.' },
                { value: '2', label: 'Fuzz', title: 'Guitarra distorcida, como no final de Runaway.' },
              ]} />
          </div>
        </div>
        <div className="talk-row talk-row-2" onMouseEnter={() => p.setInfo(INFO.harmMode)} onMouseLeave={() => p.setInfo(null)}>
          {knob('harm', 48)}
          <div className="talk-harm">
            <span className="field-label">Vozes do harmonizador</span>
            <Seg<string> label="Vozes do harmonizador" value={String(p.s.harmMode ?? 2)} onChange={(v) => p.set({ harmMode: Number(v) }, true)}
              options={[
                { value: '0', label: 'Terça', title: 'Uma voz uma terça acima.' },
                { value: '1', label: 'Acorde', title: 'Terça e quinta acima.' },
                { value: '2', label: 'Coral', title: 'Quatro vozes pela escala: oitava e quinta abaixo, terça e quinta acima.' },
                { value: '3', label: 'Teclado', title: 'Você toca o acorde no teclado e as vozes vão para essas notas, como a Imogen Heap em Hide and Seek.' },
                { value: '4', label: 'Crush', title: 'Quatro vozes como no refrão de Instant Crush (Daft Punk): grave, terça, nota parada e uma voz que raspa em cima.' },
              ]} />
          </div>
          {p.s.harmMode === 4 && (
            <p className="harm-hint">Cante a melodia e as outras 4 vozes entram sozinhas: o <strong>grave</strong> segue os acordes do refrão, a <strong>terça</strong> fica logo abaixo de você, o <strong>pedal</strong> segura a nota principal do tom e a voz <strong>crunchy</strong> raspa por cima.</p>
          )}
        </div>
      </div></>}

      {sources && factory && (
        <Modal title={`${factory.name}: de onde vêm os valores`} onClose={() => setSources(false)}>
          <p className="muted" style={{ lineHeight: 1.6 }}>{factory.sourced}</p>
          <p><span className={cx('tag', BASIS[factory.basis].cls)}>{BASIS[factory.basis].label}</span></p>
          {factory.sources.length > 0 && (
            <ul className="src-list">
              {factory.sources.map((s) => (
                <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label} <Icon name="external" size={13} /></a></li>
              ))}
            </ul>
          )}
          <p className="field-hint">São aproximações de timbre, não configurações oficiais dos artistas. O tom não faz parte da voz: o app acha sozinho, pelo beat ou pelo que você canta.</p>
        </Modal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ efeitos
const FX: { title: string; keys: NumKey[]; cols: number }[] = [
  { title: 'Timbre', keys: ['hp', 'body', 'presence', 'air', 'lp', 'drive'], cols: 3 },
  { title: 'Limpeza', keys: ['gate', 'deess'], cols: 3 },
  { title: 'Dobra de voz', keys: ['dblAmount', 'dblDetune', 'dblWidth'], cols: 3 },
  { title: 'Delay', keys: ['delayFb', 'delayTone', 'delayMix'], cols: 3 },
  { title: 'Reverb', keys: ['revSize', 'revDamp', 'revPredelay', 'revMix'], cols: 4 },
];

/** Ambiências prontas: aplicam os 4 controles do reverb de uma vez. */
const REVERB_STYLES: { id: string; label: string; hint: string; v: Pick<TuneSettings, 'revSize' | 'revDamp' | 'revPredelay' | 'revMix'> }[] = [
  { id: 'seco', label: 'Seco', hint: 'Sem reverb: a voz fica na cara, como nos acapellas de rap atuais.', v: { revSize: 1.0, revDamp: 50, revPredelay: 10, revMix: 0 } },
  { id: 'sala', label: 'Sala', hint: 'Sala curta e discreta (1 s, 7%): dá corpo sem aparecer.', v: { revSize: 1.0, revDamp: 50, revPredelay: 12, revMix: 7 } },
  { id: 'medio', label: 'Médio', hint: 'Reverb médio (1,8 s, 12%): ambiência perceptível, ainda limpo.', v: { revSize: 1.8, revDamp: 60, revPredelay: 25, revMix: 12 } },
  { id: 'grande', label: 'Grande', hint: 'Reverb grande e escuro (3,5 s, 26%): o som espacial da primeira versão do preset Travis Scott.', v: { revSize: 3.5, revDamp: 70, revPredelay: 30, revMix: 26 } },
];

export function FxRack(p: RackProps) {
  const knob = (k: NumKey) => (
    <Knob key={k} id={'fx-' + k} def={CONTROLS[k]!} value={p.s[k] as number} defaultValue={p.defaults[k] as number}
      onChange={(v, d) => p.set({ [k]: v } as Partial<TuneSettings>, d)} size={48} onInfo={p.setInfo} />
  );
  const revStyle = REVERB_STYLES.find((st) => (Object.keys(st.v) as (keyof typeof st.v)[]).every((k) => Math.abs(p.s[k] - st.v[k]) < 1e-6))?.id;
  return (
    <div className="module">
      <div className="module-head">
        <Power on={p.fxOn} onChange={p.setFxOn} label={p.fxOn ? 'Efeitos ligados' : 'Efeitos desligados'} title={INFO.fxPower} />
      </div>
      <div className={cx('fx-body', !p.fxOn && 'off')}>
        {FX.map((sec) => (
          <section key={sec.title} className="fx-sec">
            <h3>{sec.title}</h3>
            {sec.title === 'Delay' && (
              <div className="delay-row" onMouseEnter={() => p.setInfo('Divisão e BPM: o eco acompanha o andamento da batida. Coloque o BPM do beat para as repetições caírem no tempo.')} onMouseLeave={() => p.setInfo(null)}>
                <div className="field">
                  <label htmlFor="fx-div">Divisão</label>
                  <select id="fx-div" className="select" value={p.s.delayDiv} onChange={(e) => p.set({ delayDiv: e.target.value as DelayDivision }, true)}>
                    {Object.entries(DELAY_DIVISIONS).map(([id, d]) => <option key={id} value={id}>{d.label}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="fx-bpm">BPM do beat</label>
                  <input id="fx-bpm" className="input mono" type="number" min={40} max={240} value={p.s.bpm}
                    onChange={(e) => { const v = parseInt(e.target.value, 10); if (isFinite(v)) p.set({ bpm: v }); }}
                    onBlur={(e) => { const v = Math.min(240, Math.max(40, parseInt(e.target.value, 10) || 140)); p.set({ bpm: v }); }} />
                </div>
              </div>
            )}
            {sec.title === 'Reverb' && (
              <div className="rev-styles" onMouseEnter={() => p.setInfo('Ambiência pronta: escolhe tamanho, escurecimento, pré-atraso e volume do reverb de uma vez. Grande é o reverb da primeira versão do preset Travis Scott. Depois dá para ajustar nos knobs.')} onMouseLeave={() => p.setInfo(null)}>
                <Seg label="Ambiência pronta" value={revStyle || ''} onChange={(id) => { const st = REVERB_STYLES.find((x) => x.id === id); if (st) p.set({ ...st.v }, true); }}
                  options={REVERB_STYLES.map((st) => ({ value: st.id, label: st.label, title: st.hint }))} />
              </div>
            )}
            <div className="fx-knobs" style={{ gridTemplateColumns: `repeat(${sec.cols}, minmax(0, 1fr))` }}>{sec.keys.map(knob)}</div>
          </section>
        ))}
      </div>
    </div>
  );
}
