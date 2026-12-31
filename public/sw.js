const CACHE_VERSION = '__BUILD_VERSION__';
const CACHE_NAME = `gesture-music-studio-${CACHE_VERSION}`;

const APP_SHELL_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  .../*__VITE_PRECACHE_ASSETS__*/[]
];

// Local MediaPipe WASM and model assets bundled in public/mediapipe/
const OPTIONAL_OFFLINE_ASSETS = [
  './mediapipe/models/hand_landmarker.task',
  './mediapipe/wasm/vision_wasm_internal.js',
  './mediapipe/wasm/vision_wasm_internal.wasm',
  './mediapipe/wasm/vision_wasm_module_internal.js',
  './mediapipe/wasm/vision_wasm_module_internal.wasm',
  './mediapipe/wasm/vision_wasm_nosimd_internal.js',
  './mediapipe/wasm/vision_wasm_nosimd_internal.wasm'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.allSettled(
        APP_SHELL_URLS.map(async (url) => {
          const response = await fetch(url, { cache: 'no-cache' });
          if (response.ok) {
            await cache.put(url, response);
          }
        })
      );
      await Promise.allSettled(
        OPTIONAL_OFFLINE_ASSETS.map(async (url) => {
          const response = await fetch(url, { cache: 'no-cache' });
          if (response.ok) {
            await cache.put(url, response);
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation = request.mode === 'navigate';
  const isImmutableAsset =
    url.pathname.includes('/assets/') ||
    url.pathname.includes('/mediapipe/') ||
    /\.(?:wasm|task)$/i.test(url.pathname);
  const isStaticAsset = /\.(?:js|css|wasm|task|svg|png|jpg|jpeg|webp|webmanifest|json)$/i.test(
    url.pathname
  );

  if (isNavigation) {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            const cache = await caches.open(CACHE_NAME);
            cache.put('./index.html', networkResponse.clone());
          }
          return networkResponse;
        } catch {
          const cached = await caches.match('./index.html');
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  if (isImmutableAsset) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            const cache = await caches.open(CACHE_NAME);
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          return Response.error();
        }
      })()
    );
    return;
  }

  if (isStaticAsset) {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            const cache = await caches.open(CACHE_NAME);
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          const cached = await caches.match(request);
          return cached || Response.error();
        }
      })()
    );
  }
});
