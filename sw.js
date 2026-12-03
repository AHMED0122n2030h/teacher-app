// Offline shell + runtime cache for Firebase SDK modules and fonts. Data offline comes from Firestore's persistent cache.
const V = 'tp-v1';
const SHELL = ['./', './index.html', './app.js', './firebase-config.js', './manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  // never cache Firestore/Auth network calls
  if (/googleapis\.com$/.test(u.hostname) && !/fonts\./.test(u.hostname)) return;
  if (u.hostname.includes('firestore') || u.hostname.includes('identitytoolkit') || u.hostname.includes('securetoken')) return;
  e.respondWith(
    caches.match(r).then(hit => {
      const net = fetch(r).then(res => { if (res && (res.ok || res.type === 'opaque')) { const c = res.clone(); caches.open(V).then(ch => ch.put(r, c)); } return res; }).catch(() => hit);
      return hit || net;
    })
  );
});
