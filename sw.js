// App instalable: siempre busca lo más nuevo en internet; lo guardado solo se usa sin conexión.
// No guarda nada de Supabase (fotos, cuentas ni sesiones).
const C = 'seven-app-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('seven-app-') && k !== C) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  const clave = u.origin + u.pathname;
  e.respondWith((async () => {
    try {
      const x = await fetch(r.url, {cache: 'no-cache', credentials: 'same-origin'});
      if (x.ok) { const copia = x.clone(); e.waitUntil(caches.open(C).then(c => c.put(clave, copia))); }
      return x;
    } catch (err) {
      const g = await caches.match(clave); if (g) return g;
      throw err;
    }
  })());
});
