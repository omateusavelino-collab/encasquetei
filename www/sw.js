const CACHE_NAME = 'escasquetei-v13';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './tokens.css',
  './base.css',
  './cards.js',
  './board3d.js',
  './qr.js',
  './rede.js',
  './leitor.js',
  './app.js',
  './celulares.js',
  './manifest.webmanifest',
  './icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // servidores de conexão dos celulares e outros domínios: nunca passam pelo cache
  if (new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    // rede primeiro: versões novas publicadas chegam na hora; o cache só serve offline
    fetch(event.request).then((res) => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE_NAME).then((c) => c.put(event.request, copy)); }
      return res;
    }).catch(() => caches.match(event.request))
  );
});
