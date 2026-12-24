/*
 * Só para a separação de voz da mesa de DJ (studio/src/dj/stems.ts registra este arquivo quando a pessoa
 * liga a separação). O navegador só deixa a IA usar vários núcleos do processador se a página vier com estes
 * dois cabeçalhos, e o GitHub Pages não deixa configurar cabeçalhos. Não guarda nada em cache.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin || (r.mode !== 'navigate' && r.destination !== 'worker')) return;
  e.respondWith(fetch(r).then((x) => {
    if (!x.ok) return x;
    const h = new Headers(x.headers);
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    h.set('Cross-Origin-Embedder-Policy', 'require-corp');
    return new Response(x.body, { status: x.status, statusText: x.statusText, headers: h });
  }));
});
