/*
 * Notas do gráfico para editar (arrastar para cima ou para baixo, como no Melodyne).
 * Cada nota é um trecho em que a escala escolhe a mesma nota-alvo; as edições são trechos
 * de tempo com a nota nova (o worklet aplica em js/dsp-worklet.js, editAt).
 */
import type { PitchCurve } from '../engine/offline';
import type { NoteEdit } from './types';

export interface NoteBlob {
  t0: number;      // s (tempo do áudio)
  t1: number;
  auto: number;    // nota que a escala escolhe (MIDI, sem o Pitch)
  n: number;       // nota que vai sair: a editada ou a automática
  edited: boolean;
}

const MIN_DUR = 0.05;    // trechos menores que isso não viram nota
const MAX_GAP = 2;       // pontos sem voz tolerados dentro de uma nota

/** Notas a partir da curva analisada, divididas também nas bordas das edições. */
export function noteBlobs(c: PitchCurve | null, edits: NoteEdit[]): NoteBlob[] {
  if (!c || !c.auto) return [];
  const out: NoteBlob[] = [];
  const h = c.hop;
  let cur: { t0: number; t1: number; auto: number } | null = null, gap = 0;
  const flush = () => {
    if (cur && cur.t1 - cur.t0 >= MIN_DUR) out.push(...splitByEdits(cur, edits));
    cur = null;
  };
  for (let i = 0; i < c.auto.length; i++) {
    const a = c.auto[i];
    const t = c.t0 + i * h;
    if (!(a === a)) {
      if (cur && ++gap > MAX_GAP) flush();
      continue;
    }
    if (cur && cur.auto === a) { cur.t1 = t + h / 2; gap = 0; continue; }
    flush();
    cur = { t0: Math.max(0, t - h / 2), t1: t + h / 2, auto: a };
    gap = 0;
  }
  flush();
  return out;
}

function splitByEdits(b: { t0: number; t1: number; auto: number }, edits: NoteEdit[]): NoteBlob[] {
  const cuts = [b.t0, b.t1];
  for (const e of edits) {
    if (e.t0 > b.t0 && e.t0 < b.t1) cuts.push(e.t0);
    if (e.t1 > b.t0 && e.t1 < b.t1) cuts.push(e.t1);
  }
  cuts.sort((x, y) => x - y);
  const res: NoteBlob[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const t0 = cuts[k], t1 = cuts[k + 1];
    if (t1 - t0 < 1e-6) continue;
    const mid = (t0 + t1) / 2;
    const e = edits.find((x) => mid >= x.t0 && mid < x.t1);
    const n = e ? e.to : b.auto, edited = n !== b.auto;
    // pedaços seguidos que vão para a mesma nota viram um só
    const prev = res[res.length - 1];
    if (prev && prev.n === n && prev.edited === edited) { prev.t1 = t1; continue; }
    res.push({ t0, t1, auto: b.auto, n, edited });
  }
  return res;
}

/**
 * Move a nota `b` para `to`. As edições que cobrem o trecho são cortadas fora dele; voltar
 * para a nota da escala apenas apaga a edição do trecho.
 */
export function moveNote(edits: NoteEdit[], b: { t0: number; t1: number; auto: number }, to: number): NoteEdit[] {
  const next: NoteEdit[] = [];
  for (const e of edits) {
    if (e.t1 <= b.t0 || e.t0 >= b.t1) { next.push(e); continue; }
    if (e.t0 < b.t0) next.push({ ...e, t1: b.t0 });
    if (e.t1 > b.t1) next.push({ ...e, t0: b.t1 });
  }
  if (to !== b.auto) next.push({ t0: b.t0, t1: b.t1, to });
  return next.filter((e) => e.t1 - e.t0 > 1e-4).sort((x, y) => x.t0 - y.t0);
}
