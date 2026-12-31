// Офлайн-режим. При изменении любого файла из FILES увеличьте ?v= здесь и в index.html.

self.addEventListener('install', () => self.skipWaiting());
// сначала сеть (чтобы приходили обновления), без интернета — из кэша
const FILES = ['./', 'index.html', 'style.css?v=25', 'ui.js?v=25', 'notes.js?v=25', 'cover.js?v=25', 'export.js?v=25', 'lock.js?v=25', 'kinship.js?v=25', 'merge.js?v=25', 'book.js?v=25', 'docs.js?v=25', 'gedcom.js?v=25', 'app.js?v=25', 'fan.js?v=25', 'tree.js?v=25', 'privacy.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'img/welcome.webp', 'img/male.webp', 'img/female.webp', 'img/unknown.webp', 'img/empty.webp'];
self.addEventListener('install', e => e.waitUntil(caches.open('v1').then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open('v1').then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
