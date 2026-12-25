/* 인터넷이 끊겨도 마지막 시세로 열리게 한다. 연결돼 있으면 늘 서버에 새 파일이 있는지 물어, 고친 판이 바로 보인다. 앱 파일을 바꾸면 V를 올린다. */
const V = 'vp-1.0.3';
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
/* 시세 알림. iOS 18.4부터는 아이폰이 같은 내용을 스스로 띄우고, 그보다 낮으면 여기서 띄운다 */
self.addEventListener('push', e => {
  let n = {}; try { n = e.data.json().notification || {}; } catch { /* 내용을 읽지 못해도 알림은 띄워야 등록이 끊기지 않는다 */ }
  e.waitUntil(self.registration.showNotification(n.title || '살래말래', { body: n.body || '시세가 크게 움직였어요.', tag: n.tag, lang: 'ko', icon: 'icons/icon-192.png', data: { url: n.navigate || './' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const w = list.find(c => c.url.startsWith(self.registration.scope)); if (!w) return self.clients.openWindow(url);
    w.postMessage({ open: new URL(url).hash }); return w.focus();
  }));
});
