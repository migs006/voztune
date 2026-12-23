import { useEffect, useState } from 'react';
import { engine } from '../engine/engine';
import { CONTROLS } from '../lib/controls';
import { Pill } from '../lib/motion';
import { go } from '../lib/router';
import { setUI } from '../lib/ui';
import { cx, fmtBytes, initials } from '../lib/util';
import { actions, isSaved, useStore } from '../store/store';
import { HSlider, Modal, Seg, Switch } from './Controls';
import { confirmDialog } from './Dialogs';
import { Icon, type IconName } from './Icon';
import { toast } from './Toasts';

type Tab = 'perfil' | 'aparencia' | 'audio' | 'editor' | 'export' | 'dados';
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'perfil', label: 'Perfil', icon: 'user' },
  { id: 'aparencia', label: 'Aparência', icon: 'sun' },
  { id: 'audio', label: 'Áudio e microfone', icon: 'mic' },
  { id: 'editor', label: 'Editor', icon: 'sliders' },
  { id: 'export', label: 'Exportação', icon: 'download' },
  { id: 'dados', label: 'Armazenamento', icon: 'save' },
];

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-text">
        <span className="set-title">{title}</span>
        {hint && <span className="field-hint">{hint}</span>}
      </div>
      <div className="set-ctl">{children}</div>
    </div>
  );
}

export function SettingsModal() {
  const [tab, setTab] = useState<Tab>('perfil');
  const prefs = useStore((s) => s.prefs);
  const data = useStore((s) => s.data);
  const userPresets = data.userPresets;
  const [name, setName] = useState(prefs.userName);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const close = () => setUI({ settings: false });

  useEffect(() => {
    if (tab === 'audio') engine.devices().then(setDevices).catch(() => setDevices([]));
    if (tab === 'dados') navigator.storage?.estimate?.().then((e) => setUsage({ used: e.usage || 0, quota: e.quota || 0 })).catch(() => setUsage(null));
  }, [tab]);

  const saveName = () => {
    const v = name.trim() || 'Convidado';
    if (v !== prefs.userName) { actions.setPrefs({ userName: v }); toast('Nome atualizado.'); }
    setName(v);
  };

  return (
    <Modal title="Configurações" onClose={() => { saveName(); close(); }} wide>
      <div className="settings">
        <nav className="set-nav" aria-label="Seções">
          {TABS.map((t) => (
            <button key={t.id} type="button" className={cx('set-tab', tab === t.id && 'active')} aria-current={tab === t.id} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} size={16} /> {t.label}
            </button>
          ))}
          <Pill active=".active" value={tab} />
        </nav>
        <div className="set-body">
          {tab === 'perfil' && (
            <>
              <div className="profile">
                <span className="avatar lg">{initials(name || 'Convidado')}</span>
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor="set-name">Seu nome ou nome artístico</label>
                  <input id="set-name" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)}
                    onBlur={saveName} onKeyDown={(e) => { if (e.key === 'Enter') saveName(); }} />
                  <span className="field-hint">Aparece na saudação e na barra lateral.</span>
                </div>
              </div>
              <p className="field-hint">Seus projetos e áudios ficam salvos só neste navegador, neste computador. Nada é enviado para servidor nenhum.</p>
            </>
          )}

          {tab === 'aparencia' && (
            <>
              <Row title="Tema" hint="O modo Sistema segue o tema claro ou escuro do seu computador ou celular.">
                <Seg label="Tema" value={prefs.theme} onChange={(v) => actions.setPrefs({ theme: v })}
                  options={[{ value: 'dark', label: 'Escuro' }, { value: 'light', label: 'Claro' }, { value: 'system', label: 'Sistema' }]} />
              </Row>
            </>
          )}

          {tab === 'audio' && (
            <>
              <Row title="Microfone padrão" hint="Usado quando você liga o microfone no editor.">
                <select className="select" value={prefs.deviceId} onChange={(e) => actions.setPrefs({ deviceId: e.target.value })} aria-label="Microfone padrão">
                  <option value="">Padrão do sistema</option>
                  {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microfone ${i + 1}`}</option>)}
                </select>
              </Row>
              {devices.length > 0 && !devices.some((d) => d.label) && (
                <p className="field-hint">Os nomes dos microfones aparecem depois que você liga o microfone pela primeira vez.</p>
              )}
              <Row title="Ouvir a voz no fone enquanto canta" hint="Use fone de ouvido para não dar microfonia.">
                <Switch checked={prefs.monitor} onChange={(v) => { actions.setPrefs({ monitor: v }); engine.setMonitorMic(v); }} />
              </Row>
              <div className="set-row col">
                <HSlider id="set-gain" def={CONTROLS.inputGain!} value={prefs.inputGain} defaultValue={0}
                  onChange={(v) => { actions.setPrefs({ inputGain: v }); engine.setInputGain(v); }} />
                <span className="field-hint">{CONTROLS.inputGain!.help}</span>
              </div>
            </>
          )}

          {tab === 'editor' && (
            <>
              <Row title="Preset para projetos novos" hint="Ponto de partida de cada projeto criado.">
                <select className="select" value={prefs.defaultPreset} onChange={(e) => actions.setPrefs({ defaultPreset: e.target.value })} aria-label="Preset padrão">
                  <optgroup label="Estilos">
                    {FACTORY_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </optgroup>
                  {userPresets.length > 0 && (
                    <optgroup label="Meus presets">
                      {userPresets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </optgroup>
                  )}
                </select>
              </Row>
              <Row title="Painel de ajuda no editor" hint="Mostra o que cada controle faz quando você passa o mouse por cima.">
                <Switch checked={prefs.showInfo} onChange={(v) => actions.setPrefs({ showInfo: v })} />
              </Row>
              <Row title="Acompanhar o cursor de reprodução" hint="Rola a linha do tempo sozinha enquanto toca.">
                <Switch checked={prefs.followPlayhead} onChange={(v) => actions.setPrefs({ followPlayhead: v })} />
              </Row>
              <div className="set-row col">
                <span className="set-title">Atalhos</span>
                <dl className="shortcuts">
                  <dt><span className="kbd">Espaço</span></dt><dd>Tocar / pausar</dd>
                  <dt><span className="kbd">B</span></dt><dd>Comparar original e processado</dd>
                  <dt><span className="kbd">Home</span></dt><dd>Voltar ao início</dd>
                  <dt><span className="kbd">Ctrl</span> <span className="kbd">Z</span></dt><dd>Desfazer ajuste</dd>
                  <dt><span className="kbd">Ctrl</span> <span className="kbd">Shift</span> <span className="kbd">Z</span></dt><dd>Refazer</dd>
                  <dt><span className="kbd">Ctrl</span> + roda</dt><dd>Zoom na linha do tempo</dd>
                </dl>
              </div>
            </>
          )}

          {tab === 'export' && (
            <>
              <Row title="Formato padrão" hint="WAV tem qualidade máxima. MP3 (320 kbps) é bem menor e toca em qualquer lugar.">
                <Seg label="Formato" value={prefs.exportFormat} onChange={(v) => actions.setPrefs({ exportFormat: v })}
                  options={[{ value: 'wav', label: 'WAV' }, { value: 'mp3', label: 'MP3' }]} />
              </Row>
              <Row title="Incluir a cauda do eco e do reverb" hint="Acrescenta até 3 s no fim para o efeito sumir naturalmente, sem corte seco.">
                <Switch checked={prefs.reverbTail} onChange={(v) => actions.setPrefs({ reverbTail: v })} />
              </Row>
            </>
          )}

          {tab === 'dados' && (
            <>
              <div className="stats">
                <div><span className="stat-n mono">{data.projects.filter(isSaved).length}</span><span className="dim">projetos</span></div>
                <div><span className="stat-n mono">{data.audio.length}</span><span className="dim">áudios</span></div>
                <div><span className="stat-n mono">{data.history.length}</span><span className="dim">exportações</span></div>
                <div><span className="stat-n mono">{userPresets.length}</span><span className="dim">presets seus</span></div>
              </div>
              {usage && (
                <div className="field">
                  <span className="field-label">Espaço usado neste navegador</span>
                  <div className="progress"><i style={{ width: Math.min(100, (usage.used / Math.max(1, usage.quota)) * 100) + '%' }} /></div>
                  <span className="field-hint mono">{fmtBytes(usage.used)} de {fmtBytes(usage.quota)}</span>
                </div>
              )}
              <Row title="Apagar tudo" hint="Remove projetos, áudios, exportações e presets deste navegador. Não dá para desfazer.">
                <button type="button" className="btn btn-danger" onClick={async () => {
                  if (await confirmDialog('Apagar todos os dados?', 'Todos os projetos, áudios importados, gravações, exportações e presets salvos neste navegador serão apagados. Não dá para desfazer.', 'Apagar tudo', true)) {
                    const ok = await actions.clearAll();
                    close();
                    go({ page: 'home' });
                    toast(ok ? 'Tudo apagado.' : 'Projetos e listas apagados. Alguns arquivos de áudio só serão apagados na próxima vez que você abrir o site.', ok ? 'ok' : 'info', ok ? 4200 : 7000);
                  }
                }}><Icon name="trash" size={16} /> Apagar tudo</button>
              </Row>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
