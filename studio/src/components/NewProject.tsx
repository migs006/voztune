import { startFromAudio, setUI } from '../lib/ui';
import { fmtClock } from '../lib/util';
import { useStore } from '../store/store';
import { MiniWave, Modal } from './Controls';
import { Dropzone } from './Dropzone';
import { Icon } from './Icon';

export function NewProjectModal() {
  const audio = useStore((s) => s.data.audio);
  return (
    <Modal title="Novo projeto" onClose={() => setUI({ newProject: false })} wide>
      <Dropzone compact />
      {audio.length > 0 && (
        <div className="section">
          <div className="section-head"><h2 style={{ fontSize: 13 }}>Ou comece com um áudio da biblioteca</h2></div>
          <div className="pick-list">
            {audio.slice(0, 6).map((a) => (
              <button key={a.id} type="button" className="pick" onClick={() => startFromAudio(a.id)}>
                <MiniWave peaks={a.peaks} width={56} height={26} />
                <span className="pick-text">
                  <span className="cell-title">{a.name}</span>
                  <span className="cell-sub mono">{fmtClock(a.duration)}</span>
                </span>
                <Icon name="chevronRight" size={16} className="dim" />
              </button>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
