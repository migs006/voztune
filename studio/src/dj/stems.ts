/*
 * Separação de voz e instrumental da mesa de DJ: baixa a IA uma vez, separa uma música por vez
 * (stems.worker.ts) e guarda o resultado no navegador, para cada música ser separada uma vez só.
 * No IndexedDB: 'm_htdemucs' é a IA e 's_' + id do áudio é a voz daquela música.
 */
import { loadBuffer } from '../lib/media';
import { actions, flushSave, getState } from '../store/store';
import { blobs } from '../store/idb';
import { resample } from './resample';
import type { StemJob, StemReply } from './stems.worker';

const MODEL = {
  url: 'https://huggingface.co/timcsy/demucs-web-onnx/resolve/92e33df61cfc9eb820272aaa62d2ef6dcf4d950d/htdemucs_embedded.onnx',
  size: 180534758, sha: 'e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077', key: 'm_htdemucs',
};
export const MODEL_MB = Math.round(MODEL.size / 1e7) * 10;
export const STEM_MAX_MIN = 10;             // minutos: acima disso não cabe na memória com folga
const GPU_WAIT = 90e3;                      // ms sem avanço na placa de vídeo: desiste dela e usa o processador
const VOLTA = 'youtune.dj.volta', ISOLOU = 'youtune.dj.isolou';

export interface Voice { L: Float32Array; R: Float32Array }
export type StemStatus = { kind: 'queue' } | { kind: 'down' | 'work'; pct: number; left: number | null } | { kind: 'error'; message: string };

/** Celular e tablet: a IA pede de 3 a 5 GB de memória e quase sempre derruba a página. */
export const weakDevice = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));

// --------------------------------------------------------------- arquivo da voz: cabeçalho + 16 bits
const HEAD = 16, MAGIC = 0x31535459;        // "YTS1"
export function pack(v: Voice, sr: number): Blob {
  const n = v.L.length;
  let top = 1;
  for (const c of [v.L, v.R]) for (let i = 0; i < n; i++) { const a = Math.abs(c[i]); if (a > top) top = a; }
  const buf = new ArrayBuffer(HEAD + n * 4), h = new DataView(buf), k = 32767 / top;
  h.setUint32(0, MAGIC, true); h.setUint32(4, sr, true); h.setUint32(8, n, true); h.setFloat32(12, top, true);
  const x = new Int16Array(buf, HEAD);
  for (let i = 0; i < n; i++) { x[i] = Math.round(v.L[i] * k); x[n + i] = Math.round(v.R[i] * k); }
  return new Blob([buf], { type: 'application/octet-stream' });
}
/** Abre na taxa e no tamanho pedidos (o navegador pode ler a música em outra taxa noutro dia). */
export async function unpack(b: Blob, sr: number, len: number): Promise<Voice | null> {
  const buf = await b.arrayBuffer(), h = new DataView(buf);
  if (buf.byteLength < HEAD || h.getUint32(0, true) !== MAGIC) return null;
  const sr0 = h.getUint32(4, true), n = h.getUint32(8, true), k = h.getFloat32(12, true) / 32767;
  if (buf.byteLength !== HEAD + n * 4 || Math.abs(n / sr0 - len / sr) > 0.05) return null;
  const x = new Int16Array(buf, HEAD);
  const ch = (at: number) => { const f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = x[at + i] * k; return resample(f, sr0, sr, len); };
  return { L: ch(0), R: ch(n) };
}

class Stems {
  /** A mesa: recebe a voz pronta, diz quais músicas ainda interessam e redesenha a tela. */
  onReady: (id: string, v: Voice, sr: number) => void = () => {};
  wanted: (id: string) => boolean = () => true;
  onChange: () => void = () => {};
  onNotice: (text: string) => void = () => {};

  private queue: string[] = [];
  private now: string | null = null;
  private st = new Map<string, StemStatus>();
  private worker: Worker | null = null;
  private stop: (() => void) | null = null;
  private model: Blob | null = null;
  private noGpu = false;
  gpu = false;

  status(id: string | null): StemStatus | null { return (id && this.st.get(id)) || null; }
  busy() { return this.now !== null; }
  private set(id: string, s: StemStatus | null) { if (s) this.st.set(id, s); else this.st.delete(id); this.onChange(); }

  /** A voz guardada desta música, se já foi separada. */
  async saved(id: string, sr: number, len: number): Promise<Voice | null> {
    try { const b = await blobs.get('s_' + id); return b ? await unpack(b, sr, len) : null; } catch (e) { console.warn('YouTune: não li a voz guardada', e); return null; }
  }

  add(id: string) {
    if (this.now === id || this.queue.includes(id)) return;
    this.queue.push(id);
    this.set(id, { kind: 'queue' });
    void this.next();
  }

  /** Tira da fila o que não está mais em nenhum deck, inclusive o que estiver sendo separado. */
  prune() {
    for (const id of this.queue.filter((x) => !this.wanted(x))) { this.queue.splice(this.queue.indexOf(id), 1); this.set(id, null); }
    if (this.now && !this.wanted(this.now)) this.stop?.();
  }
  cancelAll() {
    for (const id of this.queue.splice(0)) this.set(id, null);
    this.stop?.();
  }

  private async next() {
    if (this.now) return;
    const id = this.queue.shift();
    if (!id) { this.worker?.terminate(); this.worker = null; this.model = null; return; }   // devolve a memória
    this.now = id;
    const abort = new AbortController();
    this.stop = () => { abort.abort(); };
    try {
      const model = await this.getModel(id, abort.signal);
      const buf = await loadBuffer(id), L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
      abort.signal.throwIfAborted();
      const v = await this.separate(id, L, R, buf.sampleRate, model, abort.signal);
      const blob = pack(v, buf.sampleRate);
      if (getState().data.audio.some((a) => a.id === id)) {
        await blobs.put('s_' + id, blob).catch((e) => { console.warn('YouTune: a voz separada não foi guardada', e); this.onNotice('A separação ficou pronta, mas o navegador está sem espaço para guardá-la. Ela vale até você trocar a música.'); });
      }
      this.set(id, null);
      this.onReady(id, v, buf.sampleRate);
    } catch (e) {
      if (abort.signal.aborted) this.set(id, null);
      else {
        console.warn('YouTune: a separação falhou', e);
        const message = e instanceof Error ? e.message : String(e);
        this.set(id, { kind: 'error', message });
        this.onNotice(message);
      }
    } finally { this.now = null; this.stop = null; }
    void this.next();
  }

  private async getModel(id: string, signal: AbortSignal): Promise<Blob> {
    if (this.model) return this.model;
    let b = await blobs.get(MODEL.key).catch(() => undefined);
    if (b && b.size !== MODEL.size) b = undefined;
    if (!b) {
      this.set(id, { kind: 'down', pct: 0, left: null });
      const fail = 'Não consegui baixar a IA. Confira a internet e clique em Acapella para tentar de novo.';
      let buf: Uint8Array;
      try {
        const r = await fetch(MODEL.url, { signal });
        if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
        buf = new Uint8Array(MODEL.size);
        const rd = r.body.getReader(), t0 = performance.now();
        let n = 0, shown = 0;
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          if (n + value.length > MODEL.size) throw new Error('arquivo maior que o esperado');
          buf.set(value, n); n += value.length;
          if (n / MODEL.size - shown >= 0.01) { shown = n / MODEL.size; this.set(id, { kind: 'down', pct: shown * 100, left: ((performance.now() - t0) / 1000) * (1 / shown - 1) }); }
        }
        const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((x) => x.toString(16).padStart(2, '0')).join('');
        if (n !== MODEL.size || sha !== MODEL.sha) throw new Error('arquivo incompleto ou trocado');
      } catch (e) { if (!signal.aborted) console.warn('YouTune: download da IA', e); throw new Error(fail); }
      b = new Blob([buf]);
      await blobs.put(MODEL.key, b).catch((e) => console.warn('YouTune: a IA não coube no navegador; será baixada de novo na próxima vez', e));
    }
    signal.throwIfAborted();
    return (this.model = b);
  }

  private separate(id: string, L: Float32Array, R: Float32Array, sr: number, model: Blob, signal: AbortSignal): Promise<Voice> {
    return new Promise<Voice>((resolve, reject) => {
      const fresh = !this.worker, w = this.worker || (this.worker = new Worker(new URL('./stems.worker.ts', import.meta.url), { type: 'module' }));
      let timer = 0, t0 = 0, gpu = false;
      const end = () => { clearTimeout(timer); signal.removeEventListener('abort', aborted); w.onmessage = w.onerror = null; };
      const kill = () => { end(); w.terminate(); this.worker = null; };
      const aborted = () => { kill(); reject(new Error('cancelado')); };
      const failed = (why: string) => {
        kill();
        if (gpu && !this.noGpu) {
          console.warn('YouTune: a placa de vídeo não serviu para a separação, vai pelo processador:', why);
          this.noGpu = true;
          this.separate(id, L, R, sr, model, signal).then(resolve, reject);
        } else reject(new Error(/memory|alloc|RangeError|Aborted/i.test(why) ? 'Faltou memória para separar esta música. Feche outras abas e programas e tente de novo.' : 'Não consegui separar esta música. Clique em Acapella para tentar de novo.'));
      };
      signal.addEventListener('abort', aborted);
      w.onmessage = (e: MessageEvent<StemReply>) => {
        const m = e.data;
        gpu = this.gpu = m.gpu;
        if (m.type === 'progress') {
          clearTimeout(timer);
          if (gpu) timer = window.setTimeout(() => failed('sem resposta'), GPU_WAIT);
          if (m.total && !m.done) t0 = performance.now();
          this.set(id, { kind: 'work', pct: m.total ? (100 * m.done) / m.total : 0, left: m.done ? ((performance.now() - t0) / 1000 / m.done) * (m.total - m.done) : null });
        } else if (m.type === 'done') { end(); resolve({ L: m.L, R: m.R }); } else { console.warn('YouTune: separação:', m.message); failed(m.message); }
      };
      w.onerror = (e) => { e.preventDefault(); failed(e.message || 'o trabalhador não abriu'); };
      this.set(id, { kind: 'work', pct: 0, left: null });
      const job: StemJob = {
        type: 'run', L: L.slice(), R: R.slice(), sr, model: fresh ? model : null, gpu: !this.noGpu,
        ort: new URL('./js/vendor/ort/', document.baseURI).href,
        // sobra um núcleo para o som e a tela
        threads: self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1,
      };
      w.postMessage(job, [job.L.buffer, job.R.buffer]);
    });
  }

  /** Quanto a IA e as vozes guardadas ocupam. */
  async usage(): Promise<{ songs: number; mb: number }> {
    let songs = 0, n = 0;
    for (const k of await blobs.keys()) if (k === MODEL.key || k.startsWith('s_')) { n += (await blobs.get(k))?.size || 0; if (k !== MODEL.key) songs++; }
    return { songs, mb: Math.round(n / 1e6) };
  }
  /** Apaga a IA e as separações (as músicas ficam). */
  async wipe() {
    this.cancelAll();
    for (const k of await blobs.keys()) if (k === MODEL.key || k.startsWith('s_')) await blobs.del(k);
    this.st.clear();
    actions.setPrefs({ stems: 'no' });
    const r = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
    await r?.unregister();
  }
}
export const stems = new Stems();

/**
 * Com o sw.js a página pode usar vários núcleos do processador, mas isso só vale depois de recarregar.
 * Recarrega sozinha uma vez, lembrando as músicas dos decks. Devolve false se não precisa ou não dá.
 */
export async function isolate(decks: (string | null)[]): Promise<boolean> {
  if (self.crossOriginIsolated || !navigator.serviceWorker || !import.meta.env.PROD) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(ISOLOU) || 0) < 30e3) return false;   // acabou de tentar: não fica em círculo
    await navigator.serviceWorker.register('./sw.js');
    const ok = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 5000))]);
    if (!ok) return false;
    sessionStorage.setItem(ISOLOU, String(Date.now()));
    sessionStorage.setItem(VOLTA, JSON.stringify(decks));
    await flushSave();
    location.reload();
    return true;
  } catch (e) { console.warn('YouTune: a separação vai usar um núcleo só', e); return false; }
}
/** Músicas que estavam nos decks antes de recarregar. */
export function comeback(): (string | null)[] {
  try { const v = JSON.parse(sessionStorage.getItem(VOLTA) || '[]'); sessionStorage.removeItem(VOLTA); return Array.isArray(v) ? v : []; } catch { return []; }
}
