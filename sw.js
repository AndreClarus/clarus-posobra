// Service worker: permite instalar o sistema e receber arquivos do "Compartilhar" do Android.
// Páginas e scripts vêm sempre da rede (sem risco de versão velha presa no cache).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

function guardar(item) {
  return new Promise((ok, erro) => {
    const req = indexedDB.open('posobra', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('recebidos');
    req.onerror = () => erro(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('recebidos', 'readwrite');
      tx.objectStore('recebidos').put(item, 'ultimo');
      tx.oncomplete = () => ok();
      tx.onerror = () => erro(tx.error);
    };
  });
}

self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method === 'POST' && url.pathname.endsWith('/compartilhar')) {
    ev.respondWith((async () => {
      const dados = await ev.request.formData();
      const texto = [dados.get('title'), dados.get('text'), dados.get('url')].filter(Boolean).join('\n').trim();
      const arquivos = dados.getAll('arquivos').filter((f) => f && f.size);
      await guardar({ texto, arquivos, quando: Date.now() });
      return Response.redirect(new URL('./#/recebido', self.registration.scope).href, 303);
    })());
    return;
  }
  // Arquivos do próprio sistema (telas, estilos, scripts): sempre confere com o servidor,
  // para o celular nunca ficar preso numa versão antiga depois de uma atualização.
  if (ev.request.method === 'GET' && url.origin === self.location.origin) {
    ev.respondWith(fetch(ev.request, { cache: 'no-cache' }).catch(() => fetch(ev.request)));
  }
});
// versão 2026-12-12b
