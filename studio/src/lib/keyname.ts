import { allowedNotes } from '../engine/dsp';
import type { TuneSettings } from './types';

/** Tom em português: "Lá menor", "Dó maior", "com todas as notas". */
export function keyNamePt(s: TuneSettings): string {
  if (s.scale === 'chromatic') return 'com todas as notas';
  if (s.scale === 'custom') return `com ${allowedNotes(s).filter(Boolean).length} notas`;
  const scale = s.scale === 'major' ? 'maior' : s.scale === 'minor' ? 'menor' : (SCALES[s.scale]?.label || '').toLowerCase();
  return `${NOTE_NAMES_PT[s.key]} ${scale}`;
}
