import { useEffect, useState } from 'react';
import { flushSave, useSaveStatus } from '../store/store';
import { toast } from './Toasts';

/**
 * Aviso fixo quando os projetos não puderam ser salvos no localStorage. Fica na tela até
 * o salvamento voltar a funcionar (ele tenta de novo a cada mudança e pelo botão).
 */
export function SaveNotice() {
  const st = useSaveStatus();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (st.state === 'ok' && st.recovered) {
      toast('As últimas mudanças que não couberam no navegador foram recuperadas da cópia de segurança.', 'info', 7000);
    }
  }, [st]);
  if (st.state === 'ok' || st.state === 'pending') return null;
  const why = st.problem === 'quota'
    ? 'o espaço do navegador para este site acabou'
    : st.problem === 'blocked'
      ? 'o navegador está bloqueando o armazenamento deste site'
      : 'o navegador recusou a gravação';
  const retry = async () => {
    setBusy(true);
    const r = await flushSave();
    setBusy(false);
    if (r === 'saved') toast('Tudo salvo de novo no navegador.');
    else toast('Ainda não foi possível salvar no navegador.', 'error');
  };
  return (
    <div className={'save-notice ' + st.state} role="alert">
      <p>
        {st.state === 'backup' ? (
          <><strong>Salvamento com problema:</strong> {why}. Suas mudanças estão numa cópia de segurança
          e voltam ao abrir o site de novo, mas libere espaço (apague exportações ou áudios antigos na Biblioteca).</>
        ) : (
          <><strong>As últimas mudanças não foram salvas:</strong> {why}. Elas existem só nesta aba; não feche o site.
          Libere espaço (apague exportações ou áudios antigos na Biblioteca) e tente de novo.</>
        )}
      </p>
      <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void retry()}>Tentar de novo</button>
    </div>
  );
}
