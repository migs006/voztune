import { useState } from 'react';
import { MenuButton, Power, Seg, type MenuItem } from '../components/Controls';
import { Modal } from '../components/Controls';
import { Icon } from '../components/Icon';
import { Knob } from '../components/Knob';
import { allowedNotes } from '../engine/dsp';
import { CONTROLS, INFO, type NumKey } from '../lib/controls';
import type { TuneSettings, UserPreset, VoiceRange } from '../lib/types';
import { cx } from '../lib/util';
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
  detectKey: () => void;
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

/** Diz em português comum de onde veio o tom que está valendo. */
function keyWhy(p: RackProps): string {
  if (!p.autoKey) return 'Escolhido por você';
  if (p.keyFrom === 'beat') return 'Achado pelo seu beat';
  if (p.keyFrom === 'voz') return 'Achado pela sua voz';
  if (p.keyFrom === 'preset') return 'O da música original';
  return p.listening ? 'Ouvindo sua voz…' : 'Cante e o app acha sozinho';
}

export function TuneRack(p: RackProps) {
  const [sources, setSources] = useState(false);
  const factory = FACTORY_PRESETS.find((f) => f.id === p.presetId);
  const user = p.userPresets.find((u) => u.id === p.presetId);
  const presetLabel = factory?.name || user?.name || 'Personalizado';

  const knob = (k: NumKey, size: number, large = false) => (
    <Knob id={'k-' + k} def={CONTROLS[k]!} value={p.s[k] as number} defaultValue={p.defaults[k] as number}
      onChange={(v, d) => p.set({ [k]: v } as Partial<TuneSettings>, d)} size={size} large={large} onInfo={p.setInfo} />
  );

  const items: MenuItem[] = [
    { head: 'Estilos' },
    ...FACTORY_PRESETS.map((f): MenuItem => ({
      className: 'preset-opt',
      checked: f.id === p.presetId,
      onSelect: () => p.applyPreset(f.id),
      label: (
        <span className="po-main">
          <span className="po-name">{f.name}</span>
          <span className="po-desc">{f.desc}</span>
        </span>
      ),
    })),
    ...(p.userPresets.length ? [{ sep: true }, { head: 'Meus presets' }] as MenuItem[] : []),
    ...p.userPresets.map((u): MenuItem => ({ label: u.name, checked: u.id === p.presetId, onSelect: () => p.applyPreset(u.id) })),
    { sep: true },
    { label: 'Salvar ajustes atuais como preset…', icon: 'save', onSelect: p.savePreset },
    ...(user ? [{ label: `Apagar o preset "${user.name}"`, icon: 'trash', danger: true, onSelect: () => p.deletePreset(user) }] as MenuItem[] : []),
  ];

  return (
    <div className="module">
      <div className="module-head">
        <Power on={p.autotuneOn} onChange={p.setAutotuneOn} label={p.autotuneOn ? 'Ligado' : 'Desligado'} title={INFO.power} />
        <MenuButton className="preset-btn" label={`Preset: ${presetLabel}`} items={items} width={320} align="end">
          <span className="preset-btn-text">
            <span className="dim">Preset</span>
            <span className="preset-btn-name">{presetLabel}{p.modified && <i className="mod" title="Modificado" />}</span>
          </span>
          <Icon name="chevronDown" size={16} />
        </MenuButton>
        <button type="button" className="icon-btn" title="Restaurar parâmetros do preset" aria-label="Restaurar parâmetros do preset"
          onClick={p.reset} onMouseEnter={() => p.setInfo('Restaurar: volta todos os controles para os valores do preset escolhido. Ctrl+Z desfaz.')} onMouseLeave={() => p.setInfo(null)}>
          <Icon name="reset" size={17} />
        </button>
      </div>

      {factory && (
        <div className="preset-meta">
          <span className={cx('tag', BASIS[factory.basis].cls)}>{BASIS[factory.basis].label}</span>
          <button type="button" className="link-btn" onClick={() => setSources(true)}>De onde vêm esses valores?</button>
        </div>
      )}

      <Readout active={p.liveActive} autotuneOn={p.autotuneOn} />

      <div className={cx('module-body', !p.autotuneOn && 'off')}>
        <div className="key-block">
          <div className="key-head">
            <span className="field-label">Tom</span>
            <span className="key-name">{keyName(p.s)}</span>
            <button type="button" className="btn btn-sm" onClick={p.detectKey}
              onMouseEnter={() => p.setInfo('Detectar: o app acha o tom sozinho, pelo beat ou pela sua voz. Use este botão se você mudou o tom à mão e quer voltar para o automático.')} onMouseLeave={() => p.setInfo(null)}>
              <Icon name="target" size={14} /> Detectar
            </button>
          </div>
          <div className="key-from">
            <span aria-live="polite">{keyWhy(p)}</span>
            {p.tryOtherKey && <button type="button" className="link-btn" onClick={p.tryOtherKey} title="Se a voz estiver indo para notas estranhas, experimente o próximo tom mais provável">Tentar outro tom</button>}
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
          {p.s.harmMode === 3 && (
            <p className="harm-hint">Segure as notas do acorde no <strong>teclado do coro</strong>, embaixo do gráfico (ou nas letras A a Ç do computador), e cante. Cada nota vira uma cópia da sua voz.</p>
          )}
          {p.s.harmMode === 4 && (
            <p className="harm-hint">Cante a melodia e as outras 4 vozes entram sozinhas: o <strong>grave</strong> segue os acordes do refrão, a <strong>terça</strong> fica logo abaixo de você, o <strong>pedal</strong> segura a nota principal do tom e a voz <strong>crunchy</strong> raspa por cima. Para ficar igual à música, o tom deve ser <strong>A#</strong> com a escala <strong>Menor natural</strong>; em outro tom as vozes vão junto.
              {(p.s.key !== 10 || p.s.scale !== 'minor') && (
                <> <button type="button" className="btn btn-sm" onClick={() => p.set({ key: 10, scale: 'minor' }, true)}>Usar o tom da música</button></>
              )}</p>
          )}
        </div>
      </div>

      {sources && factory && (
        <Modal title={`${factory.name}: de onde vêm os valores`} onClose={() => setSources(false)}>
          <p className="muted" style={{ lineHeight: 1.6 }}>{factory.sourced}</p>
          {factory.sources.length > 0 && (
            <ul className="src-list">
              {factory.sources.map((s) => (
                <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label} <Icon name="external" size={13} /></a></li>
              ))}
            </ul>
          )}
          <p className="field-hint">São aproximações de timbre, não configurações oficiais dos artistas. Tom e escala dependem da música e não mudam com o preset.</p>
        </Modal>
      )}
    </div>
  );
}

/** Nome do tom como aparece no painel: "A menor natural". */
export function keyName(s: TuneSettings) {
  if (s.scale === 'chromatic') return 'Todas as notas';
  if (s.scale === 'custom') return allowedNotes(s).filter(Boolean).length + ' notas';
  return `${NOTE_NAMES[s.key]} ${SCALES[s.scale]?.label.toLowerCase() || ''}`;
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
