// オフラインでも開けるように、アプリ本体を控えておく。
// 中身（パッチ・付箋）はブラウザの中に入っているので、通信はいりません。
const CACHE = 'bgp-v2';
const FILES = [
  './',
  './index.html',
  './css/app.css',
  './js/app.js',
  './js/boot.js',
  './js/phonefix.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './tools/event_editor.html',
  './tools/kit/event_editor.js',
  './tools/kit/kit.css',
  './tools/kit/phone-fix.css',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => hit))
  );
});
