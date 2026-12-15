/*
 * Usar a voz processada em chamadas (Discord, Meet, Zoom...).
 * O navegador não cria microfones no sistema; por isso o som processado vai para um
 * "cabo de áudio virtual" (VB-CABLE no Windows, BlackHole no Mac), e o programa da
 * chamada usa a outra ponta desse cabo como microfone.
 */
import { useCallback, useEffect, useState } from 'react';
import { Modal, Switch } from '../components/Controls';
import { Icon } from '../components/Icon';
import { toast } from '../components/Toasts';
import { engine } from '../engine/engine';
import { actions, useStore } from '../store/store';
import { useEngine } from './Transport';

const VIRTUAL = /cable|blackhole|vb-audio|voicemeeter|virtual|loopback|soundflower/i;

export const isVirtual = (label: string) => VIRTUAL.test(label);

/** Nome da outra ponta do cabo, que é o que se escolhe como microfone no Discord/Meet. */
function micSideName(label: string) {
  if (/blackhole/i.test(label)) return label.replace(/\s*\(.*\)\s*$/, '');
  if (/cable/i.test(label)) return 'CABLE Output';
  if (/voicemeeter/i.test(label)) return 'Voicemeeter Output';
  return 'a outra ponta desse cabo';
}

export function CallDialog({ onClose, onStartMic }: { onClose: () => void; onStartMic: () => Promise<void> }) {
  useEngine();
  const savedId = useStore((s) => s.prefs.callDeviceId);
  const [outs, setOuts] = useState<MediaDeviceInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [os] = useState<'win' | 'mac' | 'other'>(() => /Mac/i.test(navigator.platform) ? 'mac' : /Win/i.test(navigator.platform) ? 'win' : 'other');

  const scan = useCallback(async () => {
    const list = await engine.outputDevices().catch(() => []);
    setOuts(list);
    return list;
  }, []);

  useEffect(() => { scan(); }, [scan, engine.micOn]);

  const named = (outs || []).filter((d) => d.label);
  const virtual = named.filter((d) => isVirtual(d.label));
  // dispositivo selecionado: o salvo (se ainda existe), senão o primeiro cabo virtual encontrado
  const selected = named.find((d) => d.deviceId === savedId) ? savedId : (virtual[0]?.deviceId ?? savedId);
  const selLabel = named.find((d) => d.deviceId === selected)?.label || '';
  const selIsVirtual = isVirtual(selLabel);
  const noLabels = outs !== null && outs.length > 0 && named.length === 0;

  const choose = async (id: string) => {
    actions.setPrefs({ callDeviceId: id });
    if (engine.callOn) {
      try { await engine.startCall(id); } catch (e) { toast((e as Error).message, 'error', 8000); }
    }
  };

  const toggle = async (on: boolean) => {
    if (!on) { engine.stopCall(); return; }
    setBusy(true);
    try {
      if (!engine.micOn) await onStartMic();
      await engine.startCall(selected);
      if (selected !== savedId) actions.setPrefs({ callDeviceId: selected });
      toast(selIsVirtual ? `Voz com efeito saindo em "${selLabel}".` : 'Voz com efeito saindo na saída escolhida.', 'ok');
    } catch (e) {
      const err = e as DOMException;
      let msg = 'Não foi possível enviar para a chamada: ' + err.message;
      if (err.name === 'NotFoundError') msg = 'Essa saída de som não existe mais. Clique em "Procurar de novo" e escolha outra.';
      if (err.name === 'NotAllowedError') msg = 'O navegador bloqueou a troca de saída de som. Clique no botão de novo.';
      toast(msg, 'error', 8000);
    } finally { setBusy(false); }
  };

  const supported = engine.callSupported;

  return (
    <Modal title="Usar a voz em chamadas" onClose={onClose} wide
      footer={<button type="button" className="btn" onClick={onClose}>Fechar</button>}>
      <div className="call">
        <p className="call-lead">
          Faz o Discord, o Meet ou o Zoom receberem sua voz <strong>com o Auto-Tune e os efeitos</strong>.
          O navegador não consegue criar um microfone novo no computador, então isso usa um
          <strong> cabo de áudio virtual</strong> gratuito: o VozTune manda o som para uma ponta e o programa da chamada ouve a outra ponta como se fosse um microfone.
        </p>

        {!supported && (
          <div className="call-warn"><Icon name="info" size={16} /> Este navegador não permite escolher a saída de som. Use o <strong>Chrome</strong> ou o <strong>Edge</strong> no computador.</div>
        )}

        <ol className="call-steps">
          <li>
            <span className="call-n mono">1</span>
            <div>
              <strong>Instale o cabo virtual (só na primeira vez)</strong>
              <p>
                {os !== 'mac' && <>Windows: <a href="https://vb-audio.com/Cable/" target="_blank" rel="noreferrer">VB-CABLE <Icon name="external" size={12} /></a> (grátis). Instale como administrador e reinicie o computador. </>}
                {os !== 'win' && <>Mac: <a href="https://existential.audio/blackhole/" target="_blank" rel="noreferrer">BlackHole 2ch <Icon name="external" size={12} /></a> (grátis). </>}
                Depois, feche e abra o navegador de novo.
              </p>
            </div>
          </li>
          <li>
            <span className="call-n mono">2</span>
            <div className="call-grow">
              <strong>Mande a voz do VozTune para o cabo</strong>
              <div className="call-pick">
                <select className="select" aria-label="Saída para a chamada" value={selected} disabled={!supported}
                  onChange={(e) => choose(e.target.value)}>
                  {!named.length && <option value="">Saída padrão do sistema</option>}
                  {named.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}{isVirtual(d.label) ? '  (cabo virtual)' : ''}</option>)}
                </select>
                <button type="button" className="btn" onClick={async () => {
                  const l = await scan();
                  toast(l.some((d) => isVirtual(d.label)) ? 'Cabo virtual encontrado.' : 'Nenhum cabo virtual encontrado ainda.', l.some((d) => isVirtual(d.label)) ? 'ok' : 'info');
                }}><Icon name="reset" size={15} /> Procurar de novo</button>
              </div>
              {noLabels && <p className="field-hint">Os nomes das saídas aparecem depois que você liga o microfone.</p>}
              {!noLabels && outs !== null && virtual.length === 0 && (
                <p className="call-note warn">Nenhum cabo virtual encontrado. Instale pelo passo 1, reabra o navegador e clique em "Procurar de novo".</p>
              )}
              {selLabel && !selIsVirtual && virtual.length > 0 && (
                <p className="call-note warn">Essa saída não é um cabo virtual: o som vai sair nas caixas ou no fone, não na chamada.</p>
              )}
              <div className="call-toggle">
                <Switch checked={engine.callOn} disabled={!supported || busy} onChange={toggle}
                  label={<><Icon name="call" size={16} /> {engine.callOn ? 'Enviando a voz para a chamada' : 'Enviar a voz para a chamada'}</>} />
                {engine.callOn && <span className="tag signal">{engine.micOn ? 'Ao vivo' : 'Microfone desligado'}</span>}
              </div>
            </div>
          </li>
          <li>
            <span className="call-n mono">3</span>
            <div>
              <strong>No Discord, Meet ou Zoom, escolha o cabo como microfone</strong>
              <p>Microfone (dispositivo de entrada): <span className="kbd">{selIsVirtual ? micSideName(selLabel) : os === 'mac' ? 'BlackHole 2ch' : 'CABLE Output'}</span></p>
              <p>
                No Discord, em <em>Configurações → Voz e vídeo</em>, desligue <strong>Supressão de ruído</strong>, <strong>Cancelamento de eco</strong> e
                <strong> Controle automático de ganho</strong>: eles tratam o Auto-Tune como ruído e cortam o efeito.
              </p>
            </div>
          </li>
          <li>
            <span className="call-n mono">4</span>
            <div>
              <strong>Use fone de ouvido e deixe esta tela aberta</strong>
              <p>
                Sem fone, o som da chamada volta para o microfone. A aba pode ficar em segundo plano, mas sair do editor desliga o microfone.
                O efeito acrescenta uns 50 a 80 ms de atraso, o que não atrapalha numa conversa.
              </p>
            </div>
          </li>
        </ol>
      </div>
    </Modal>
  );
}
