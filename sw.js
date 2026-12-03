// オフラインでも開けるように、アプリ本体を控えておく。
// 中身（パッチ・付箋）はブラウザの中に入っているので、通信はいりません。
//
// ★ 大事なところ
//   ・CACHE の名前は、アプリを作り直すたびに入れ替わります（下の BUILD の行）。
//     名前が変わると古い控えは捨てられるので、新しいアプリがちゃんと出ます。
//   ・読み込みは「まずネット、だめなら控え」です。
//     こうしないと、一度ひらいた端末が古いままになってしまいます。
const BUILD = '20261203-2316';
const CACHE = 'bgp-' + BUILD;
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

// 版をアプリ側へ知らせる
self.addEventListener('message', (e) => {
  if (e.data === 'build' && e.source) e.source.postMessage({ build: BUILD });
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  let url;
  try { url = new URL(e.request.url); } catch (err) { return; }
  if (url.origin !== location.origin) return;     // ほかのサイトのものは触らない
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
