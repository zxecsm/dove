/**
 * dove Service Worker
 * - 导航请求：网络优先，离线时回退到缓存的应用外壳
 * - CSS / JS / manifest：网络优先，保证升级后立即拿到新版本
 * - 图片：缓存优先
 * - /r 与 /healthz 永远走网络，绝不缓存信件内容
 */

const CACHE_NAME = 'dove-shell-v3';
const APP_SHELL = '/';

const PRECACHE = [
  '/',
  '/index.html',
  '/css/index.css?v=3',
  '/css/iconfont.css?v=3',
  '/css/consolas.ttf',
  '/css/iconfont.woff2?t=1696461913015',
  '/css/iconfont.woff?t=1696461913015',
  '/js/index.js?v=3',
  '/js/api.js?v=3',
  '/js/ui.js?v=3',
  '/js/crypto.js?v=3',
  '/js/theme-init.js?v=3',
  '/img/logo.png',
  '/img/icon-192.png',
  '/img/icon-512.png',
  '/img/apple-touch-icon.png',
  '/manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        PRECACHE.map((url) => cache.add(url).catch(() => undefined))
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

  // 信件接口与健康检查不缓存
  if (url.pathname === '/r' || url.pathname === '/healthz') return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, APP_SHELL));
    return;
  }

  if (
    /^\/(?:css|js)\//.test(url.pathname) ||
    url.pathname === '/manifest.webmanifest'
  ) {
    event.respondWith(networkFirst(request));
    return;
  }

  if (/^\/img\//.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});

async function networkFirst(request, cacheKey = request) {
  const cache = await caches.open(CACHE_NAME);

  try {
    const response = await fetch(request);
    if (response.ok) {
      cache.put(cacheKey, response.clone());
    }
    return response;
  } catch {
    return (
      (await cache.match(request)) ||
      (await cache.match(cacheKey)) ||
      Response.error()
    );
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return Response.error();
  }
}
