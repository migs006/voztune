/*
 * Tom automático ao vivo: junta as notas cantadas no microfone e diz qual tom combina com elas.
 * Só muda de ideia quando o tom novo ganha com folga por alguns segundos seguidos, para a
 * correção não ficar pulando de tom no meio da música.
 */
import type { PitchFrame } from '../engine/engine';

const FIRST = 3;        // s de voz antes do primeiro palpite
const EVERY = 0.75;     // s de voz entre uma conta e outra
const HOLD = 4;         // contas seguidas com o mesmo tom novo para trocar
const MARGIN = 0.25;    // folga mínima para trocar
const HALF_LIFE = 45;   // s de voz até o que foi cantado pesar metade

export class LiveKey {
  private hist: number[] = new Array(12).fill(0);
  private last: number[] = [];
  private voiced = 0;
  private next = FIRST;
  private rival: RankedKey | null = null;
  private wins = 0;
  ranked: RankedKey[] | null = null;

  /** Devolve true quando o tom escolhido muda. */
  push(f: PitchFrame, hop: number): boolean {
    if (!f.voiced) { this.last = []; return false; }
    this.last.push(f.midiIn);
    if (this.last.length > 5) this.last.shift();
    // escorregões e notas de passagem pesam menos que notas seguras
    const slope = this.last.length > 1 ? Math.abs(f.midiIn - this.last[0]!) : 1;
    const keep = Math.pow(0.5, hop / HALF_LIFE);
    for (let i = 0; i < 12; i++) this.hist[i]! *= keep;
    addPitch(this.hist, f.midiIn, 1 / (1 + (slope / 0.5) ** 2));
    this.voiced += hop;
    if (this.voiced < this.next) return false;
    this.next = this.voiced + EVERY;
    const r = rankKeys(this.hist);
    if (!r.length) return false;
    if (!this.ranked) { this.ranked = r; return true; }
    const cur = this.ranked[0]!, top = r[0]!;
    if (sameNotes(cur.key, cur.mode, top.key, top.mode) || top.confidence < MARGIN) { this.rival = null; this.wins = 0; return false; }
    if (this.rival && sameNotes(this.rival.key, this.rival.mode, top.key, top.mode)) this.wins++;
    else { this.rival = top; this.wins = 1; }
    if (this.wins < HOLD) return false;
    this.ranked = r; this.rival = null; this.wins = 0;
    return true;
  }
}

/** Próximo tom para experimentar: os 4 mais prováveis em roda, começando depois do atual. */
export function nextKey(ranked: RankedKey[], key: number, scale: string): RankedKey {
  const top = ranked.slice(0, 4);
  const i = top.findIndex((r) => sameNotes(r.key, r.mode, key, scale));
  return top[(i + 1) % top.length]!;
}
