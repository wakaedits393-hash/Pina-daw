const CACHE_NAME = 'pina-daw-alpha-0.0.2';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './audio/engine.js',
  './audio/instruments.js',
  './audio/effects.js',
  './audio/recorder.js',
  './audio/waveform_webgl.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
});
