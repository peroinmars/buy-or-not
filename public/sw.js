/* 인터넷이 끊겨도 마지막 시세로 열리게 한다. 연결돼 있으면 늘 서버에 새 파일이 있는지 물어, 고친 판이 바로 보인다. 앱 파일을 바꾸면 V를 올린다. */
const V = 'vp-0.6.1';
const SHELL = ['./', 'app.css', 'app.js', 'manifest.webmanifest', 'fonts/nsr-r.woff2', 'fonts/nsr-eb.woff2', 'icons/icon-180.png', 'icons/icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('vp-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : u.pathname.endsWith('data.json') ? 'data.json' : e.request;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(V).then(x => x.put(key, c))); } return r; })
    .catch(() => caches.match(key).then(r => r || Response.error())));
});
