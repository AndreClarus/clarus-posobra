// Service worker mínimo: permite instalar o sistema no celular.
// Páginas e scripts vêm sempre da rede (sem risco de versão velha presa no cache).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
