// Кешируется только оболочка приложения и хешированные ресурсы. Данные (/api) — никогда.
const CACHE = 'logihelp-shell-v1';
const SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/android-chrome-192x192.png',
  '/android-chrome-512x512.png',
];
const MAX_ENTRIES = 40;

async function put(key, response) {
  const cache = await caches.open(CACHE);
  await cache.put(key, response);
  const assets = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith('/assets/'));
  await Promise.all(assets.slice(0, -MAX_ENTRIES).map((r) => cache.delete(r)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(async (cache) => {
        await cache.addAll(SHELL);
        // Скрипт и стили текущей сборки — сразу, не дожидаясь второго захода.
        const html = await (await cache.match('/')).text();
        await cache.addAll([...html.matchAll(/\/assets\/[^"]+/g)].map((m) => m[0]));
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    // Любая страница — это один и тот же index.html; кладём его только под «/»,
    // чтобы адреса (в том числе с токеном водителя) не оставались в кеше.
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
            event.waitUntil(put('/', response.clone()));
          }
          return response;
        })
        .catch(async () => (await caches.match('/')) ?? Response.error()),
    );
    return;
  }

  if (!url.pathname.startsWith('/assets/') && !SHELL.includes(url.pathname)) return;
  event.respondWith(
    caches.match(url.pathname).then(
      (hit) =>
        hit ??
        fetch(request).then((response) => {
          if (response.ok) event.waitUntil(put(url.pathname, response.clone()));
          return response;
        }),
    ),
  );
});
