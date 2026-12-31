// sw.js
const CACHE_NAME = 'pina-daw-alpha-0.0.4-v1';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './audio/engine.js',
  './audio/recorder.js',
  './audio/effects.js',
  './audio/instruments.js',
  './audio/pina_dsp.js',
  './audio/pina_dsp.wasm',
  './audio/waveform_webgl.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        CORE_ASSETS.map(async (url) => {
          try {
            const res = await fetch(url, { cache: 'no-store' });
            if (res.ok) {
              await cache.put(url, res);
            }
          } catch (_) {
            // Si algún archivo opcional aún no existe, no bloquea la instalación
          }
        })
      );
      await self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, clone).catch(() => {});
          });
        }
        return networkResponse;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return new Response('Sin conexión y sin caché disponible.', {
          status: 503,
          statusText: 'Service Unavailable'
        });
      })
  );
});
