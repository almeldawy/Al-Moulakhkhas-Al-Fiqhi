/* Service worker : lecture hors ligne du site Al-Moulakhkhas Al-Fiqhi.
   - les fichiers du site sont servis depuis le cache puis mis à jour en arrière-plan ;
   - toutes les pages listées dans assets/sommaire.js sont téléchargées pour la lecture hors ligne
     (automatiquement à la première visite, puis une fois par jour, ou via le bouton de l'accueil). */
const VERSION = 'fiqh-v10';         // à changer pour forcer la mise à jour du service worker
const CACHE = 'fiqh-pages';        // cache stable : survit aux mises à jour, les pages ne sont jamais perdues
const BASE = new URL('./', self.location).href;
let running = false;

const CORE = ['./', 'index.html', 'fonts/fonts.css', 'assets/site.css', 'assets/app.js', 'assets/sommaire.js', 'assets/logo.png', 'manifest.webmanifest', 'offline.html', 'favicon.ico', 'assets/favicon-32.png', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/icon-maskable-192.png', 'assets/icon-maskable-512.png', 'assets/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    try { // polices citées par le CSS
      const css = await (await cache.match('fonts/fonts.css')).text();
      const fonts = [...new Set([...css.matchAll(/url\(([^)"']+\.woff2)\)/g)].map((m) => m[1]))];
      await Promise.all(fonts.map((f) => cache.add(new Request('fonts/' + f)).catch(() => {})));
    } catch (err) {}
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // almeldawy.github.io est partagé entre plusieurs sites : ne supprimer que les anciens caches de celui-ci.
    for (const k of await caches.keys()) if (k.startsWith('fiqh-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
    cacheAll();
  })());
});

async function notify(msg) {
  for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(msg);
}

async function pageUrls() {
  const urls = [BASE + 'index.html'];
  try {
    const txt = await (await fetch(BASE + 'assets/sommaire.js', { cache: 'reload' })).text();
    const w = {}; new Function('window', txt)(w);
    (w.SOMMAIRE || []).forEach((b) => {
      urls.push(BASE + 'kitab-' + b.id + '/index.html');
      b.chapters.forEach((c) => urls.push(BASE + 'kitab-' + b.id + '/sub-' + c.id + '.html'));
    });
  } catch (err) {}
  return urls;
}

async function cacheAll() {
  if (running) return; running = true;
  try {
    const cache = await caches.open(CACHE);
    const urls = await pageUrls();
    let done = 0, cached = 0, i = 0;
    await notify({ type: 'cache-progress', done, total: urls.length });
    const worker = async () => {
      while (i < urls.length) {
        const u = urls[i++];
        try {
          const r = await fetch(u, { cache: 'reload' });
          if (r.ok) { await cache.put(u, r); cached++; }
        } catch (err) {}
        done++;
        if (done % 10 === 0 || done === urls.length) await notify({ type: 'cache-progress', done, total: urls.length });
      }
    };
    await Promise.all([worker(), worker(), worker(), worker(), worker()]);
    await notify({ type: 'cache-progress', done: urls.length, total: urls.length, cached, finished: true });
  } finally { running = false; }
}

self.addEventListener('message', (e) => { if (e.data && e.data.type === 'cache-all') e.waitUntil(cacheAll()); });


self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(BASE)) return;
  if (req.method === 'HEAD') { // test de disponibilité : répondre depuis le cache d'abord
    e.respondWith((async () => {
      if (await caches.match(req.url, { ignoreMethod: true, ignoreSearch: true })) return new Response(null, { status: 200 });
      return fetch(req).catch(() => Response.error());
    })());
    return;
  }
  if (req.method !== 'GET') return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    let hit = await cache.match(req, { ignoreSearch: true });
    if (!hit && req.mode === 'navigate') { // adresses de dossier (…/kitab-1/ ou …/kitab-1) -> index.html
      const u = new URL(url.href); u.search = ''; u.hash = '';
      const p = u.pathname.replace(/\/+$/, '');
      hit = await cache.match(u.origin + p + '/index.html') || (p + '/' === new URL(BASE).pathname ? await cache.match(BASE + 'index.html') : null);
    }
    const net = fetch(req).then((r) => { if (r && r.ok) cache.put(req, r.clone()); return r; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const r = await net;
    if (r) return r;
    if (req.mode === 'navigate') return (await cache.match(BASE + 'offline.html')) || new Response('Hors ligne', { status: 503 });
    return Response.error();
  })());
});
