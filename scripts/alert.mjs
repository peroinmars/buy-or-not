// 도매가가 크게 움직이면 폰으로 알림을 보낸다. collect.mjs가 시세를 받은 뒤에 부른다.
//  - 폰 등록: 앱의 '알림 받기'가 알림 주소를 잠가 공개 전달 서비스(MAIL)에 맡기면(12시간 뒤 지워진다) 여기서 찾아와 연다
//  - 열쇠: 따로 저장하지 않고 공공데이터포털 인증키에서 만들어 쓴다. 거꾸로 인증키를 알아낼 수는 없다
//  - 발송: 웹 푸시 표준(RFC 8291, 8292). 따로 설치할 것은 없다
import { createCipheriv, createDecipheriv, createECDH, createHash, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

/* 알림 기준. 2025년 12월부터 1년 치 시세에 대 보고 정했다.
   jump: 하루 변화, run: 세 번 넘게 연속으로 움직인 폭의 합, again: 같은 방향으로 이만큼 더 움직이면 다시 알린다
   양상추 경매가는 하루에도 10%씩 출렁여서 최근 사흘 평균을 그 앞 사흘과 견준다(mean) */
export const RULES = {
  lettuce: { from: 'wholesale', jump: .15, run: .20, again: .40 },
  tomato: { from: 'wholesale', jump: .10, run: .10, again: .15 },
  iceberg: { from: 'auction', mean: .30, again: .30, unit: '6통', times: 5 }, // 6통은 5kg쯤이라 1kg 값에 5를 곱한다
};
/* 맡아 주는 곳. 한 곳이 멈춰도 되게 세 곳에 함께 맡긴다. ntfy.sh는 2026년 12월 17일부터 다른 웹사이트에서 보내는 글을 막아서 쓸 수 없다 */
const MAIL = (process.env.NTFY || 'https://ntfy.hostux.net,https://ntfy.adminforge.de,https://ntfy.envs.net').split(','), REPO = process.env.GITHUB_REPOSITORY || 'peroinmars/buy-or-not';
const SITE = process.env.SITE || `https://${REPO.split('/')[0]}.github.io/${REPO.split('/')[1]}/`;
const PUSH = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//; // 알려진 알림 서버로만 보낸다
const ended = r => r.status === 404 || r.status === 410 || /BadDeviceToken|Unregistered/i.test(r.why); // 알림을 껐거나 앱을 지운 폰, 없는 폰
const MAX = 10, days = (a, b) => (Date.parse(a) - Date.parse(b)) / 864e5, mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const b64 = b => Buffer.from(b).toString('base64url'), hash = t => createHash('sha256').update(t).digest('hex').slice(0, 16);
const hk = (ikm, salt, info, n) => Buffer.from(hkdfSync('sha256', ikm, salt, info, n));

/* ---------- 언제 알릴지 ---------- */
export function replay(s, r) { // 지난 시세를 차례로 훑어 알렸을 날을 모두 찾는다. 어디까지 알렸는지 따로 적어 두지 않아도 된다
  const out = []; let last = null;
  for (let i = r.mean ? 5 : 1; i < s.length; i++) {
    const [date, v] = s[i]; let hit = null;
    if (r.mean) {
      const a = mean(s.slice(i - 2, i + 1).map(x => x[1])), g = a / mean(s.slice(i - 5, i - 2).map(x => x[1])) - 1;
      if (Math.abs(g) >= r.mean) hit = { how: 'mean', g, price: a };
    } else {
      const g = v / s[i - 1][1] - 1; let n = 1, j = i;
      while (j > 1 && (s[j - 1][1] - s[j - 2][1]) * (v - s[i - 1][1]) > 0) { n++; j--; }
      const sum = v / s[j - 1][1] - 1;
      hit = Math.abs(g) >= r.jump ? { how: 'jump', g, price: v, gap: days(date, s[i - 1][0]) } : n >= 3 && Math.abs(sum) >= r.run ? { how: 'run', g: sum, price: v, n } : null;
    }
    if (!hit || (last && last.g * hit.g > 0 && Math.abs(hit.price / last.price - 1) < r.again && days(date, last.date) <= 14)) continue;
    out.push(last = { date, ...hit });
  }
  return out;
}
const NUM = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
export function words(name, r, h, unit) { // 알림 문구
  const up = h.g > 0, p = Math.round(Math.abs(h.g) * 100), what = r.from === 'auction' ? '경매가' : '도매가', to = `${unit}에 ${Math.round(h.price * (r.times || 1)).toLocaleString('ko-KR')}원`;
  const since = h.gap === 3 && new Date(h.date).getUTCDay() === 1 ? '주말 새' : `${['', '하루', '이틀', '사흘', '나흘'][h.gap] || `${h.gap}일`} 새`, fold = `${+(h.g + 1).toFixed(1)}배`;
  const moved = h.g >= 1 ? `${fold}가 됐어요` : `${p}% ${up ? '올랐어요' : '내렸어요'}`, then = `마트 값도 며칠 안에 ${up ? '오를' : '내릴'} 수 있어요.`;
  if (h.how === 'jump') return [`${name} ${what}가 ${since} ${moved}`, `${to}이에요. ${then}`];
  if (h.how === 'run') return [`${name} ${what}가 ${NUM[h.n] || h.n} 번 연속 ${up ? '올랐어요' : '내렸어요'}`, `그사이 ${h.g >= 1 ? `${fold}가 되어` : `${p}% ${up ? '올라' : '내려'}`} ${to}이에요. ${then}`];
  return [`${name} ${what}가 며칠 새 ${moved}`, `최근 사흘 평균이 ${to}이에요. ${then}`];
}

/* ---------- 열쇠와 잠금 ---------- */
export function pair(secret, use) { // 인증키에서 P-256 열쇠 한 쌍을 만든다. 같은 인증키면 늘 같은 열쇠가 나온다
  const n = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n, d = BigInt('0x' + hk(secret, 'sallaemallae', use, 48).toString('hex')) % (n - 1n) + 1n;
  const e = createECDH('prime256v1'), raw = Buffer.from(d.toString(16).padStart(64, '0'), 'hex'); e.setPrivateKey(raw);
  const pub = e.getPublicKey(), key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: b64(raw), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } });
  return { pub, key, meet: other => e.computeSecret(other) };
}
export function unseal(text, box) { // 앱이 잠근 등록 글: 임시 공개키 65바이트, iv 12바이트, 잠긴 내용
  const b = Buffer.from(String(text).trim(), 'base64url'); if (b.length < 150 || b.length > 3000) throw new Error('길이가 맞지 않아요');
  const eph = b.subarray(0, 65), d = createDecipheriv('aes-256-gcm', hk(box.meet(eph), Buffer.concat([eph, box.pub]), 'sallaemallae phone', 32), b.subarray(65, 77)); d.setAuthTag(b.subarray(-16));
  const { e, p, a } = JSON.parse(Buffer.concat([d.update(b.subarray(77, -16)), d.final()]).toString());
  if (!PUSH.test(e) && !(process.env.PUSH_TEST && e.startsWith(process.env.PUSH_TEST))) throw new Error('모르는 알림 서버예요');
  if (Buffer.from(p, 'base64url').length !== 65 || Buffer.from(a, 'base64url').length !== 16) throw new Error('열쇠 길이가 맞지 않아요');
  return { e, p, a };
}
export function encrypt(text, p, a, as = null, salt = randomBytes(16)) { // RFC 8291 (aes128gcm)
  const ua = Buffer.from(p, 'base64url'), me = as || createECDH('prime256v1'); if (!as) me.generateKeys();
  const pub = me.getPublicKey(), ikm = hk(me.computeSecret(ua), Buffer.from(a, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), ua, pub]), 32);
  const c = createCipheriv('aes-128-gcm', hk(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hk(ikm, salt, 'Content-Encoding: nonce\0', 12)), head = Buffer.alloc(5);
  head.writeUInt32BE(4096); head[4] = 65;
  return Buffer.concat([salt, head, pub, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}
async function send(phone, [title, body], id, sender) {
  const msg = JSON.stringify({ web_push: 8030, notification: { title, body, lang: 'ko', navigate: SITE + (id ? '#' + id : ''), tag: id || 'hello', silent: false } });
  const part = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64(JSON.stringify({ aud: new URL(phone.e).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: SITE }));
  const jwt = part + '.' + b64(sign('sha256', Buffer.from(part), { key: sender.key, dsaEncoding: 'ieee-p1363' }));
  let last = { status: 0, why: '연결하지 못했어요' };
  for (const wait of [0, 2000, 6000]) {
    if (wait) await new Promise(r => setTimeout(r, wait));
    try {
      const r = await fetch(phone.e, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000), body: encrypt(msg, phone.p, phone.a), headers: { TTL: '86400', Urgency: 'high', 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', Authorization: `vapid t=${jwt}, k=${b64(sender.pub)}` } });
      last = { status: r.status, why: r.ok ? '' : (await r.text()).replace(/\s+/g, ' ').slice(0, 100) };
      if (r.status < 500 && r.status !== 429) break;
    } catch { /* 잠시 뒤 다시 보낸다 */ }
  }
  return last;
}

/* ---------- 한 번의 실행 ---------- */
export async function alerts({ data, key, now, log, root }) {
  const at = f => new URL(f, root), read = (f, d) => readFile(at(f), 'utf8').then(JSON.parse).catch(() => d), t = new Date(now + 9 * 36e5), today = t.toISOString().slice(0, 10), hour = t.getUTCHours();
  const secret = key.includes('%') ? decodeURIComponent(key) : key, sender = pair(secret, 'send'), box = pair(secret, 'phone'), topic = 'sallaemallae-' + hash(box.pub);
  const old = await read('cache/phones.json', {}), gone = Object.fromEntries(Object.entries(old.gone || {}).filter(([, d]) => days(today, d) <= 2)), phones = [];
  for (const x of old.list || []) try { phones.push({ ...unseal(x.box, box), ...x }); } catch { /* 인증키가 바뀌면 옛 등록은 열리지 않는다. 앱을 열면 새 열쇠로 다시 등록된다 */ }
  const drop = (x, r) => { phones.splice(phones.indexOf(x), 1); gone[x.id] = today; log(`  폰 ${x.id.slice(0, 6)}: 알림을 껐거나 지워져서 뺐어요 (${r.status})`); };
  let sent = 0; const deaf = [];
  const mail = await Promise.all(MAIL.map(async u => {
    try {
      const r = await fetch(`${u}/${topic}/json?poll=1&since=all`, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`응답 ${r.status}`);
      return (await r.text()).split('\n').flatMap(l => { try { const m = JSON.parse(l); return m.event === 'message' && typeof m.message === 'string' ? [m.message] : []; } catch { return []; } }).slice(-60);
    } catch (e) { deaf.push(`${new URL(u).host} ${e.message}`); return []; }
  }));
  if (deaf.length) log(`  전달 서비스 ${MAIL.length}곳 중 ${deaf.length}곳을 읽지 못했어요 (${deaf.join(', ')})`);
  for (const m of new Set(mail.flat())) {
    let x; try { x = { ...unseal(m, box), box: m.trim(), at: today }; } catch { continue; } // 남이 넣은 글은 열리지 않는다
    x.id = hash(x.e); if (phones.some(y => y.id === x.id) || gone[x.id]) continue;
    if (phones.length >= MAX) { log('  등록한 폰이 너무 많아 더 받지 않았어요'); break; }
    const r = await send(x, ['알림이 켜졌어요', `${watch(data).join(', ')} 시세가 크게 움직이면 알려 드릴게요.`], '', sender); // 확인 알림이 들어간 폰만 등록한다
    if (r.status >= 200 && r.status < 300) { phones.push(x); log(`  폰 ${x.id.slice(0, 6)}: 확인 알림을 보내고 등록했어요 (${r.status})`); }
    else { if (ended(r)) gone[x.id] = today; log(`  폰 ${x.id.slice(0, 6)}: 확인 알림이 들어가지 않아 등록하지 못했어요 (${r.status} ${r.why})`); }
  }

  const done = await read('cache/alerts.json', {}), was = JSON.stringify(done), night = hour < 7 || hour >= 22; done.last ||= {}; done.log ||= [];
  for (const [id, r] of Object.entries(RULES)) {
    const it = data.items.find(x => x.id === id), s = it?.[r.from]; if (!s?.series?.length) continue;
    const h = replay(s.series, r).at(-1); if (!h || h.date <= (done.last[id] || '') || h.date < s.series.at(-2)?.[0] || days(today, h.date) > 3) continue; // 새 값이 두 번 더 나왔거나 사흘 넘게 지난 일은 알리지 않는다
    const w = words(it.name, r, h, r.unit || s.unit);
    if (night) { log(`  밤이라 아침 7시가 지나면 보내요: ${w[0]}`); continue; }
    let ok = 0;
    for (const x of [...phones]) { const q = await send(x, w, id, sender); if (q.status >= 200 && q.status < 300) ok++; else if (ended(q)) drop(x, q); else log(`  폰 ${x.id.slice(0, 6)}: 보내지 못했어요 (${q.status} ${q.why})`); }
    if (phones.length && !ok) continue; // 하나도 못 보냈으면 다음 실행에서 다시 보낸다
    done.last[id] = h.date; done.log = [{ at: `${today} ${String(hour).padStart(2, '0')}시`, id, title: w[0], body: w[1], phones: ok }, ...done.log].slice(0, 40); sent += ok; log(`  알림: ${w[0]}. ${w[1]} (폰 ${ok}대)`);
  }
  if (JSON.stringify(done) !== was) await writeFile(at('cache/alerts.json'), JSON.stringify(done, null, 1));
  const list = phones.map(({ id, at, box }) => ({ id, at, box })), next = JSON.stringify({ list, gone });
  if (next !== JSON.stringify({ list: old.list || [], gone: old.gone || {} })) await writeFile(at('cache/phones.json'), next);
  const open = JSON.stringify({ key: b64(sender.pub), box: b64(box.pub), mail: `${MAIL[0]}/${topic}`, mails: MAIL.map(u => `${u}/${topic}`), watch: watch(data), on: list.map(x => x.id) }); // 앱이 읽는 공개 정보
  if (open !== await readFile(at('public/push.json'), 'utf8').catch(() => '')) await writeFile(at('public/push.json'), open);
  log(`알림 받는 폰 ${phones.length}대, 보낸 알림 ${sent}건`);
}
const watch = data => Object.keys(RULES).map(id => data.items.find(x => x.id === id)?.name).filter(Boolean);
