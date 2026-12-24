/*
 * Separa a voz de uma música com o Demucs (htdemucs), fora da tela para nada travar.
 * A música é cortada em pedaços de 7,8 s que se sobrepõem; só a voz é montada, porque o
 * instrumental é a música menos a voz (a mesa faz essa conta ao tocar).
 */
import { CONSTANTS, prepareModelInput, standaloneIspec } from 'demucs-web';
import { resample } from './resample';

const { TRAINING_SAMPLES: T, MODEL_SPEC_BINS: B, MODEL_SPEC_FRAMES: F, SAMPLE_RATE: SR } = CONSTANTS;
const STEP = Math.floor(T * 0.75), VOICE = 3;

interface Tensor { dims: number[]; data: Float32Array; dispose?: () => void }
interface Session { inputNames: string[]; outputNames: string[]; run(f: Record<string, unknown>): Promise<Record<string, Tensor>> }
interface Ort { env: { wasm: { numThreads: number; wasmPaths: { mjs: string; wasm: string } } }; Tensor: new (t: string, d: Float32Array, s: number[]) => unknown; InferenceSession: { create(b: ArrayBuffer, o: object): Promise<Session> } }

export interface StemJob { type: 'run'; L: Float32Array; R: Float32Array; sr: number; model: Blob | null; ort: string; threads: number; gpu: boolean }
export type StemReply =
  | { type: 'progress'; done: number; total: number; gpu: boolean }
  | { type: 'done'; L: Float32Array; R: Float32Array; gpu: boolean }
  | { type: 'error'; message: string; gpu: boolean };

const send = (m: StemReply, move: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, move);
let ort: Ort, session: Session | null = null, onGpu = false;

/** Placa de vídeo de verdade (o navegador pode oferecer uma imitação, bem mais lenta que o processador). */
async function hasGpu(): Promise<boolean> {
  type Info = { architecture?: string; description?: string; isFallbackAdapter?: boolean };
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(o: object): Promise<{ info?: Info; isFallbackAdapter?: boolean } | null> } }).gpu;
  const a = await gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  return !!a && !a.isFallbackAdapter && !a.info?.isFallbackAdapter && !/swiftshader|llvmpipe/i.test(`${a.info?.architecture} ${a.info?.description}`);
}

async function open(m: StemJob) {
  if (session) return;
  if (!m.model) throw new Error('sem modelo');
  onGpu = m.gpu && await hasGpu();
  send({ type: 'progress', done: 0, total: 0, gpu: onGpu });
  ort = await import(/* @vite-ignore */ m.ort + 'ort.webgpu.min.js') as Ort;
  ort.env.wasm.numThreads = m.threads;
  ort.env.wasm.wasmPaths = { mjs: m.ort + 'ort-wasm-simd-threaded.asyncify.js', wasm: m.ort + 'ort-wasm-simd-threaded.asyncify.wasm' };
  session = await ort.InferenceSession.create(await m.model.arrayBuffer(), { executionProviders: [onGpu ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'basic' });
}

const energy = (x: Float32Array) => { let e = 0; for (let i = 0; i < x.length; i++) e += x[i] * x[i]; return e; };

async function voice(L: Float32Array, R: Float32Array, check: boolean): Promise<{ left: Float32Array; right: Float32Array }> {
  const x = prepareModelInput(L, R), s = session!;
  const res = await s.run({
    [s.inputNames[0]]: new ort.Tensor('float32', x.waveform, [1, 2, T]),
    [s.inputNames[1]]: new ort.Tensor('float32', x.magSpec, [1, 4, B, F]),
  });
  const all = s.outputNames.map((n) => res[n]), time = all.find((t) => t.dims.length === 4)!.data, freq = all.find((t) => t.dims.length === 5)!.data;
  const part = (k: number) => {
    // só a parte `k`, lida direto da saída da IA (copiar tudo a cada pedaço enchia a memória)
    const n = B * F, ch = (c: number) => freq.subarray((4 * k + c) * n, (4 * k + c + 1) * n);
    const o = standaloneIspec({ leftReal: ch(0), leftImag: ch(1), rightReal: ch(2), rightImag: ch(3) }, T);
    for (let i = 0; i < T; i++) { o.left[i] += time[2 * k * T + i]; o.right[i] += time[(2 * k + 1) * T + i]; }
    return o;
  };
  const v = part(VOICE);
  if (!isFinite(energy(v.left))) throw new Error('a IA devolveu números inválidos');
  if (check) {
    // as quatro partes somadas têm de dar a música de volta: se não derem, a conta na placa de vídeo saiu errada
    const sum = v.left.slice();
    for (let k = 0; k < VOICE; k++) { const p = part(k).left; for (let i = 0; i < T; i++) sum[i] += p[i]; }
    for (let i = 0; i < T; i++) sum[i] -= L[i];
    const off = energy(sum) / energy(L);
    if (!(off < 0.2)) throw new Error(`a placa de vídeo errou a conta (${off.toFixed(2)})`);
  }
  for (const t of all) t.dispose?.();
  return v;
}

async function run(m: StemJob) {
  await open(m);
  const n0 = m.L.length, L = resample(m.L, m.sr, SR), R = resample(m.R, m.sr, SR), n = L.length;
  const total = Math.max(1, Math.ceil((n - T) / STEP) + 1);
  const oL = new Float32Array(n), oR = new Float32Array(n), w = new Float32Array(n), ramp = T - STEP;
  let checked = !onGpu;
  for (let k = 0; k < total; k++) {
    send({ type: 'progress', done: k, total, gpu: onGpu });
    const at = k * STEP, len = Math.min(T, n - at), a = new Float32Array(T), b = new Float32Array(T);
    a.set(L.subarray(at, at + len)); b.set(R.subarray(at, at + len));
    const loud = energy(a) + energy(b) > 1e-7 * T;
    const v = loud ? await voice(a, b, !checked && energy(a) > 1e-4 * T) : null;
    if (loud && energy(a) > 1e-4 * T) checked = true;
    for (let i = 0; i < len; i++) {
      const g = Math.min(1, (i + 1) / ramp, (T - i) / ramp);
      if (v) { oL[at + i] += v.left[i] * g; oR[at + i] += v.right[i] * g; }
      w[at + i] += g;
    }
  }
  for (let i = 0; i < n; i++) { oL[i] /= w[i]; oR[i] /= w[i]; }
  const outL = resample(oL, SR, m.sr, n0), outR = resample(oR, SR, m.sr, n0);
  send({ type: 'done', L: outL, R: outR, gpu: onGpu }, [outL.buffer, outR.buffer]);
}

self.onmessage = (e: MessageEvent<StemJob>) => {
  run(e.data).catch((x) => send({ type: 'error', message: x instanceof Error ? x.message : String(x), gpu: onGpu }));
};
