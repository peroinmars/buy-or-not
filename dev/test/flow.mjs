// 알림 등록부터 발송까지: 가짜 전달 서비스와 가짜 알림 서버를 띄우고, 실제 앱 화면(크롬)과 실제 수집기 코드를 이어서 돌린다.
// 진짜 서비스의 정책까지는 알 수 없다. 전달 서비스나 애플에 보내는 형식을 바꾸면 진짜 아이폰으로도 확인한다
import http from 'node:http'; import { createECDH, randomBytes, createPublicKey, verify } from 'node:crypto'; import { mkdtempSync, mkdirSync, cpSync, readFileSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { pathToFileURL } from 'node:url';
import * as ece from 'http_ece'; import { browser, ok, finish, shot } from './browser.mjs';
// 가짜 ntfy
const box = {}; let ntfyDown = false; const cors = { 'Access-Control-Allow-Origin': '*' };
const ntfy = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'), t = u.pathname.split('/')[1]; if (ntfyDown) { r.writeHead(503); return r.end(); }
  if (q.method === 'POST') { let b = ''; q.on('data', c => b += c); q.on('end', () => { (box[t] ||= []).push(b); r.writeHead(200, cors); r.end(JSON.stringify({ event: 'message', message: b })); }); }
  else { r.writeHead(200, cors); r.end((box[t] || []).map((m, i) => JSON.stringify({ id: 'm' + i, time: 1, event: 'message', topic: t, message: m })).join('\n') + '\n'); } }).listen(8301);
let refusals = 0; const refuse = http.createServer((q, r) => { if (q.headers.origin) { refusals++; r.writeHead(403, { 'Content-Type': 'application/json' }); return r.end('{"code":40399,"http":403,"error":"blocked"}'); } r.writeHead(200); r.end(''); }).listen(8304);
// 가짜 알림 서버: 받은 글을 폰의 열쇠로 풀고 서명을 확인한다
const phones = {}, inbox = []; let reply = {};
const push = http.createServer((q, r) => { const id = q.url.split('/').at(-1), c = []; q.on('data', x => c.push(x)); q.on('end', () => { const p = phones[id], st = reply[id] || 201; if (!p) { r.writeHead(404); return r.end(); }
  const [, jwt, k] = q.headers.authorization.match(/^vapid t=(.+), k=(.+)$/), [h, b, s] = jwt.split('.'), pub = Buffer.from(k, 'base64url'), claim = JSON.parse(Buffer.from(b, 'base64url'));
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  const sig = verify('sha256', Buffer.from(h + '.' + b), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
  const text = JSON.parse(ece.decrypt(Buffer.concat(c), { version: 'aes128gcm', privateKey: p.ua, authSecret: p.auth }).toString());
  if (st === 201) inbox.push({ id, sig, aud: claim.aud, sub: claim.sub, exp: claim.exp - Date.now() / 1000, k, topic: q.headers.topic, ttl: q.headers.ttl, ...text.notification, magic: text.web_push }); r.writeHead(st); r.end(st === 201 ? '' : '{"reason":"test"}'); }); }).listen(8302);
process.env.NTFY = 'http://localhost:8304,http://localhost:8301'; process.env.PUSH_TEST = 'http://localhost:8302/'; process.env.GITHUB_REPOSITORY = 'peroinmars/buy-or-not';
const { alerts } = await import('../../scripts/alert.mjs');
const root = mkdtempSync(tmpdir() + '/bell-'); mkdirSync(root + '/cache'); cpSync(new URL('../../public/', import.meta.url), root + '/public', { recursive: true }); cpSync(new URL('data.json', import.meta.url), root + '/public/data.json');
const url = pathToFileURL(root + '/'), live = JSON.parse(readFileSync(root + '/public/data.json')), J = f => JSON.parse(readFileSync(root + '/' + f)); let lines = [];
const run = async (when, data = live) => { lines = []; const n = inbox.length; await alerts({ data, key: 'good+key/==', now: Date.parse(when), log: t => lines.push(t), root: url }); return inbox.slice(n); };
const cut = (id, k, upto, add = []) => { const d = structuredClone(live), s = d.items.find(x => x.id === id)[k]; s.series = [...s.series.filter(x => x[0] <= upto), ...add]; return d; };
// 1. 폰이 없을 때
await run('2026-12-25T23:40:00+09:00'); ok('공개 정보 만들어짐', J('public/push.json').key.length === 87 && J('public/push.json').on.length === 0, lines.at(-1));
// 2. 앱 화면에서 등록
const web = http.createServer((q, r) => { let f = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (f === '/') f = '/index.html'; const p = root + '/public' + f; if (!existsSync(p)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', woff2: 'font/woff2', png: 'image/png', webmanifest: 'application/manifest+json' }[p.split('.').at(-1)] || 'text/plain', 'Cache-Control': 'no-store' }); r.end(readFileSync(p)); }).listen(8303);
const b = await browser();
async function phone(id, allow = 'granted') {
  const ua = createECDH('prime256v1'); ua.generateKeys(); phones[id] = { ua, auth: randomBytes(16) };
  const c = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' }); 
  await c.addInitScript(({ id, p, a, allow }) => { // 진짜 알림 서버 대신 가짜 주소를 돌려준다
    const S = () => { try { return JSON.parse(localStorage.fake || '{}'); } catch { return {}; } }, W = o => { localStorage.fake = JSON.stringify({ ...S(), ...o }); };
    Object.defineProperty(window, 'Notification', { configurable: true, value: class { static get permission() { return S().perm || 'default'; } static async requestPermission() { W({ perm: allow }); return allow; } } });
    const make = k => ({ endpoint: `http://localhost:8302/push/${id}`, options: { applicationServerKey: Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)).buffer }, toJSON: () => ({ endpoint: `http://localhost:8302/push/${id}`, keys: { p256dh: p, auth: a } }), unsubscribe: async () => { W({ key: null }); return true; } });
    PushManager.prototype.getSubscription = async () => S().key ? make(S().key) : null;
    PushManager.prototype.subscribe = async o => { if (!o.userVisibleOnly) throw new Error('userVisibleOnly'); const k = btoa(String.fromCharCode(...new Uint8Array(o.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); W({ key: k, n: (S().n || 0) + 1 }); return make(k); };
  }, { id, p: ua.getPublicKey().toString('base64url'), a: phones[id].auth.toString('base64url'), allow });
  const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await p.goto('http://localhost:8303/', { waitUntil: 'networkidle' }); await p.waitForTimeout(200); return p;
}
const bell = async p => (await p.locator('#bell').innerText()).replace(/\n+/g, ' | ');
const A = await phone('phoneA'), B = await phone('phoneB'), N = await phone('phoneN', 'denied');
ok('처음 화면', /알려 드릴까요/.test(await bell(A)), await bell(A)); await A.locator('#bell').scrollIntoViewIfNeeded(); await shot(A, 'bell-ask');
await A.tap('#bell button'); await A.waitForTimeout(500); ok('누르면 기다림', /거의 다 됐어요/.test(await bell(A)), await bell(A)); await shot(A, 'bell-wait');
await N.tap('#bell button'); await N.waitForTimeout(300); ok('허용 안 함', /막혀 있어요/.test(await bell(N)), await bell(N));
ok('거절하는 곳이 있어도 다른 곳에 맡김', refusals >= 1 && Object.values(box)[0].length === 1, `거절 ${refusals}번`);
{ const X = await phone('phoneX'); ntfyDown = true; await X.tap('#bell button'); await X.waitForTimeout(600); ok('모두 거절하면 실패라고 나옴', /등록하지 못했어요/.test(await bell(X)) && /전달에서 멈춤/.test(await bell(X)), await bell(X)); await X.locator('#bell').scrollIntoViewIfNeeded(); await shot(X, 'bell-fail'); ntfyDown = false; await X.tap('#bell button'); await X.waitForTimeout(600); ok('다시 하기를 누르면 됨', /거의 다 됐어요/.test(await bell(X)), await bell(X)); Object.values(box)[0].pop(); await X.context().close(); }
const topic = Object.keys(box)[0], sealed = box[topic][0]; ok('맡긴 글은 잠겨 있음', !/localhost|push/.test(Buffer.from(sealed, 'base64url').toString('latin1')) && sealed.length < 4096, sealed.length + '자');
// 3. 수집기가 등록하고 확인 알림을 보냄 (한밤에도 바로)
box[topic].push('아무 글', 'AAAA', randomBytes(400).toString('base64url')); // 남이 넣은 글
let got = await run('2026-12-25T23:50:00+09:00'); ok('확인 알림', got.length === 1 && got[0].title === '알림이 켜졌어요' && got[0].sig && got[0].magic === 8030, JSON.stringify(got[0] && { t: got[0].title, b: got[0].body, nav: got[0].navigate, topic: got[0].topic, ttl: got[0].ttl, aud: got[0].aud, sub: got[0].sub }));
ok('등록됨', J('cache/phones.json').list.length === 1 && J('public/push.json').on.length === 1, lines.join(' / ')); ok('저장소에 주소가 드러나지 않음', !/localhost/.test(JSON.stringify(J('cache/phones.json').list) + JSON.stringify(J('public/push.json').on)));
got = await run('2026-12-26T00:17:00+09:00'); ok('다시 돌려도 확인 알림은 한 번', got.length === 0);
await A.reload({ waitUntil: 'networkidle' }); await A.waitForTimeout(300); ok('켜짐 표시', /켜져 있어요/.test(await bell(A)), await bell(A)); await A.locator('#bell').scrollIntoViewIfNeeded(); await shot(A, 'bell-on');
await B.tap('#bell button'); await B.waitForTimeout(500); got = await run('2026-12-26T01:17:00+09:00'); ok('둘째 폰 등록', got.length === 1 && got[0].id === 'phoneB' && J('public/push.json').on.length === 2);
// 4. 시세 알림: 12월 14일을 다시 살아 본다
const d14 = cut('lettuce', 'wholesale', '2026-12-14');
for (const x of ['tomato', 'iceberg']) { const k = x === 'tomato' ? 'wholesale' : 'auction', s = d14.items.find(i => i.id === x)[k]; s.series = s.series.filter(v => v[0] <= '2026-12-14'); }
got = await run('2026-12-14T23:17:00+09:00', d14); ok('밤에는 보내지 않음', got.length === 0 && lines.some(l => /아침 7시/.test(l)), lines.find(l => /밤/.test(l)));
got = await run('2026-12-15T07:17:00+09:00', d14); ok('아침에 두 폰 모두', got.length === 2 && got.every(x => /세 번 연속 올랐어요/.test(x.title) && x.sig && x.navigate.endsWith('#lettuce')), got[0] && got[0].title + ' | ' + got[0].body);
got = await run('2026-12-15T08:17:00+09:00', d14); ok('같은 일은 한 번만', got.length === 0);
// 5. 한 폰이 지워짐(410), 잠깐 막힘(500)
const d16 = cut('lettuce', 'wholesale', '2026-12-16'); d16.items.find(i => i.id === 'tomato').wholesale.series = d14.items.find(i => i.id === 'tomato').wholesale.series; d16.items.find(i => i.id === 'iceberg').auction.series = d14.items.find(i => i.id === 'iceberg').auction.series;
reply = { phoneB: 410 }; got = await run('2026-12-16T16:17:00+09:00', d16); ok('지워진 폰은 빼고 나머지에 보냄', got.length === 1 && got[0].id === 'phoneA' && /하루 새 17% 올랐어요/.test(got[0].title) && J('cache/phones.json').list.length === 1, lines.join(' / ')); reply = {};
got = await run('2026-12-16T17:17:00+09:00', d16); ok('지운 폰이 다시 등록되지 않음', got.length === 0 && J('cache/phones.json').list.length === 1);
box[topic] = []; /* ntfy는 12시간 뒤 지운다 */ reply = { phoneA: 500 }; const d22 = structuredClone(d16); d22.items.find(i => i.id === 'lettuce').wholesale.series = live.items.find(i => i.id === 'lettuce').wholesale.series.filter(x => x[0] <= '2026-12-22');
got = await run('2026-12-22T16:17:00+09:00', d22); ok('막히면 남겨 둠', got.length === 0 && lines.some(l => /보내지 못했어요 \(500/.test(l)), lines.find(l => /보내지 못/.test(l))); reply = {};
ntfyDown = true; got = await run('2026-12-22T17:17:00+09:00', d22); ok('다음 실행에서 보내고, ntfy가 막혀도 보냄', got.length === 1 && /23% 올랐어요/.test(got[0].title), lines.join(' / ')); ntfyDown = false;
// 6. 여러 번 떨어진 경우와 양상추, 토마토 문구
const fall = cut('tomato', 'wholesale', '2026-12-24', [['2026-12-28', 15100]]); fall.items.find(i => i.id === 'lettuce').wholesale.series = d22.items.find(i => i.id === 'lettuce').wholesale.series; got = await run('2026-12-28T16:17:00+09:00', fall); ok('토마토 내림', got.length === 1 && /토마토 도매가가 4일 새|토마토 도매가가 나흘 새 12% 내렸어요/.test(got[0].title), got[0] && got[0].title + ' | ' + got[0].body);
// 7. 앱에서 끄기
await A.reload({ waitUntil: 'networkidle' }); await A.waitForTimeout(300); await A.tap('#bell button'); await A.waitForTimeout(200); ok('끄기', /알려 드릴까요/.test(await bell(A)), await bell(A)); await A.reload({ waitUntil: 'networkidle' }); await A.waitForTimeout(200); ok('꺼진 채로 남음', /알려 드릴까요/.test(await bell(A)));
// 8. 인증키가 바뀌면 새 열쇠로 다시 등록
await B.evaluate(() => { localStorage['vp.bell'] = 'true'; }); lines = []; await alerts({ data: live, key: 'new-key', now: Date.parse('2026-12-29T10:17:00+09:00'), log: t => lines.push(t), root: url }); ok('옛 등록은 비움', J('public/push.json').on.length === 0);
await B.reload({ waitUntil: 'networkidle' }); await B.waitForTimeout(500); ok('열면 알아서 다시 맡김', /거의 다 됐어요/.test(await bell(B)) && Object.keys(box).length === 2 && await B.evaluate(() => JSON.parse(localStorage.fake).n) === 2, await bell(B));
{ const n = inbox.length; lines = []; await alerts({ data: live, key: 'new-key', now: Date.parse('2026-12-29T11:17:00+09:00'), log: t => lines.push(t), root: url }); ok('새 열쇠로 등록', inbox.length === n + 1, lines.join(' / ')); }
ok('화면 오류 없음', ![A, B, N].some(p => p.errs.length), JSON.stringify([A, B, N].map(p => p.errs)));
finish(); await b.close(); for (const s of [ntfy, refuse, push, web]) s.close();
