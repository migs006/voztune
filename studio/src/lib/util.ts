export const uid = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function fmtClock(s: number, decimals = 0): string {
  if (!isFinite(s) || s < 0) s = 0;
  const scale = 10 ** decimals;
  const units = Math.floor(s * scale + 1e-6);          // trunca sem erro de ponto flutuante
  const whole = Math.floor(units / scale);
  const m = Math.floor(whole / 60);
  let out = m + ':' + String(whole - m * 60).padStart(2, '0');
  if (decimals > 0) out += '.' + String(units - whole * scale).padStart(decimals, '0');
  return out;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2).replace('.', ',') + ' GB';
}

const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
export function fmtAgo(t: number, now = Date.now()): string {
  const s = Math.round((t - now) / 1000);
  const a = Math.abs(s);
  if (a < 45) return 'agora';
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (a < 86400 * 7) return rtf.format(Math.round(s / 86400), 'day');
  return new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtDate(t: number): string {
  return new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h < 5) return 'Boa noite';
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function safeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'youtune';
}

/** Picos absolutos em `n` faixas (para miniaturas). */
export function computePeaks(data: Float32Array, n: number): number[] {
  const out: number[] = [];
  const step = data.length / n;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step));
    let p = 0;
    for (let j = a; j < b && j < data.length; j += 4) { const v = Math.abs(data[j]); if (v > p) p = v; }
    out.push(p);
    if (p > max) max = p;
  }
  return out.map((v) => Math.round((max > 0 ? v / max : 0) * 1000) / 1000);
}

/** Id que veio do endereço da página; '' se estiver malformado (um "%" solto faz decodeURIComponent falhar). */
export function decodeId(s: string): string {
  try { return decodeURIComponent(s); } catch { return ''; }
}
