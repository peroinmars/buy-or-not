// 공공데이터포털에서 채소 시세를 받아 public/data.json을 새로 쓴다.
// Node 20 이상이면 되고 따로 설치할 것은 없다.  실행: DATA_GO_KR_KEY=... node scripts/collect.mjs
//  - 청상추, 토마토, 키위: 한국농수산식품유통공사(aT) KAMIS 소매가와 도매가
//  - 양상추, 적채: KAMIS 조사 품목이 아니라서 가락시장 경매 정산 자료로 1kg 평균가를 계산
//  - 키위: 그린의 소매 조사가 쉬는 철에는 가락시장 경매가를 쓴다
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const BASE = process.env.API_BASE || 'https://apis.data.go.kr/B552845';
const KEY = (process.env.DATA_GO_KR_KEY || '').trim();
const DATA = new URL('../public/data.json', import.meta.url), CACHE = new URL('../cache/auction.json', import.meta.url);
const NOW = process.env.NOW ? Date.parse(process.env.NOW) : Date.now();
const WAIT = (process.env.RETRY_WAIT || '1500,5000,12000').split(',').map(Number); // 연결이 끊기면 이만큼씩(밀리초) 쉬었다가 다시 부른다
const MAX_CALLS = Number(process.env.MAX_CALLS || 4000), DEADLINE = Date.now() + Number(process.env.MAX_MINUTES || 24) * 6e4;

const SURVEY = [
  { id: 'lettuce', item: /^상추/, variety: [/청/], box: true }, // box: 상자째 사는 품목. 달마다의 흐름도 도매가로 모은다
  { id: 'tomato', item: /^토마토/, variety: [/^토마토$|일반|완숙/, /./], box: true },
  { id: 'kiwi', item: /^(참다래|키위)/, variety: [/국산|그린/, /./], show: true, days: 45 }, // 주스에 쓰는 그린을 먼저 찾는다. 철마다 국산과 수입이 번갈아 조사되어 45일 안의 값까지 쓴다
];
const AUCTION = [ // range: 1kg에 있을 법한 값(원). 총물량이 kg인지 상자 수인지 가려낼 때 쓴다
  { id: 'iceberg', names: ['양상추', '양상치', '결구상추'], like: /상추|상치/, range: [600, 13000] },
  { id: 'cabbage', names: ['적채', '적양배추', '붉은양배추', '빨간양배추'], like: /양배추|적채/, range: [250, 9000] },
  { id: 'kiwi', names: ['참다래', '키위'], like: /참다래|키위/, range: [500, 20000], variety: '그린', pool: 5, // 하루 거래가 적어 최근 5거래일을 거래량으로 가중해 평균한다
    pick: r => /^그린$|헤이워드|일반/.test(String(r.gds_sclsf_nm).trim()) && String(r.trd_se).trim() === '경매', note: '가락시장에서 경매된 그린과 일반 참다래의 1kg 평균가예요. 하루 거래가 적어서 최근 5거래일을 평균해요.' },
];
const SOURCE = {
  survey: [{ name: '한국농수산식품유통공사 KAMIS', url: 'https://www.kamis.or.kr/' }, { name: '공공데이터포털', url: 'https://www.data.go.kr/data/15156063/openapi.do' }],
  auction: [{ name: '전국 공영도매시장 정산정보(가락시장)', url: 'https://www.data.go.kr/data/15141809/openapi.do' }],
};
const SERVICE = { recent: '최근일자 도,소매가격정보 조회', perDay: '일별 도,소매 가격정보 조회', perYearMonth: '연월별 도,소매가격정보 조회', katSale: '전국 공영도매시장 정산정보', katCode: '농축수산물 표준코드' };

const kst = (t = NOW) => new Date(t + 9 * 36e5).toISOString().slice(0, 10);
const plus = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const monthAgo = iso => { const [y, m, d] = iso.split('-').map(Number), end = new Date(Date.UTC(y, m - 1, 0)); return end.toISOString().slice(0, 8) + String(Math.min(d, end.getUTCDate())).padStart(2, '0'); }; // 12월 31일의 한 달 전은 11월 30일
const gap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const digits = v => String(v ?? '').replace(/\D/g, '');
const iso = v => { const d = digits(v); return d.length >= 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null; };
const num = v => { const n = Number(String(v ?? '').replace(/,/g, '').trim()); return n > 0 ? n : null; };
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sleep = t => new Promise(r => setTimeout(r, t));
const SECRET = [KEY, encodeURIComponent(KEY), (() => { try { return decodeURIComponent(KEY); } catch { return ''; } })()].filter(Boolean);
const clean = t => SECRET.reduce((x, k) => x.split(k).join('(인증키)'), String(t)); // 이 기록은 공개 저장소에 남으므로 인증키가 섞이면 가린다
const log = t => console.log(clean(t));

/* ---------- 공공데이터포털 호출 ---------- */
class ApiError extends Error { constructor(m, fatal) { super(m); this.fatal = fatal; } }
let calls = 0;
function gate(text, name, status) { // 포털이 돌려주는 오류(JSON 또는 XML)를 알아볼 수 있는 말로 바꾼다. 인증키는 절대 찍지 않는다
  const code = text.match(/returnReasonCode["'>:\s]+(\d+)/)?.[1] || { 401: '30', 403: '20' }[status];
  if (!code) return null;
  const msg = text.match(/returnAuthMsg["'>:\s]+([^"<]+)/)?.[1] || text.match(/errMsg["'>:\s]+([^"<]+)/)?.[1] || '';
  const say = {
    12: `'${name}' 주소가 바뀌었거나 없어졌어요.`, 20: `'${name}' 활용신청이 빠져 있어요. 공공데이터포털에서 신청해 주세요.`, 22: '오늘 호출 한도를 넘었어요. 내일 다시 돼요.',
    29: '이 서버의 주소를 공공데이터포털이 막아 두었어요. 활용지원센터에 문의해 주세요.', 30: '인증키가 등록되지 않았어요. 키를 제대로 복사했는지 확인하고, 방금 신청했다면 조금 뒤에 다시 해 주세요.', 31: '인증키 기한이 지났어요. 공공데이터포털에서 연장해 주세요.',
  }[code] || `${name}: ${msg} (${code})`;
  return new ApiError(say, ['12', '20', '22', '29', '30', '31'].includes(code)); // 나머지(초당 한도, 일시 오류)는 잠시 뒤 다시 부른다
}
async function get(path, params, page) {
  const name = SERVICE[path.split('/')[0]] || path;
  const url = `${BASE}/${path}?serviceKey=${KEY.includes('%') ? KEY : encodeURIComponent(KEY)}&${new URLSearchParams({ pageNo: page, numOfRows: 1000, ...params })}`;
  let last;
  for (let i = 0; i <= WAIT.length; i++) {
    if (++calls > MAX_CALLS || Date.now() > DEADLINE) throw new ApiError('이번 실행에서 쓸 횟수나 시간을 다 썼어요. 나머지는 다음 실행에서 채워요.', true);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(25000) }), t = await r.text(), g = gate(t, name, r.status);
      if (g) throw g;
      if (!r.ok) throw new ApiError(`${name}: 서버 응답 ${r.status}`);
      const j = JSON.parse(t), q = j.response ?? j, code = String(q.header?.resultCode ?? '0');
      if (!/^0*3?$/.test(code) && !/NO.?DATA|없습니다|데이터.*없/i.test(q.header?.resultMsg || '')) throw new ApiError(`${name}: ${q.header?.resultMsg || code}`, code === '-10');
      return q.body ?? {};
    } catch (e) {
      last = e instanceof ApiError ? e : new ApiError(`${name}: ${e.name === 'TimeoutError' ? '응답이 늦어요' : e instanceof SyntaxError ? '알 수 없는 형식의 응답이에요' : '연결하지 못했어요'}`);
      if (last.fatal) break;
      if (i < WAIT.length) await sleep(WAIT[i]);
    }
  }
  throw last;
}
async function rows(path, params) {
  const out = [];
  for (let page = 1; page <= 40; page++) {
    const b = await get(path, params, page), v = b.items?.item ?? b.items ?? [], a = Array.isArray(v) ? v : v && Object.keys(v).length ? [v] : [];
    out.push(...a);
    if (!a.length || out.length >= (Number(b.totalCount) || 0)) break;
  }
  return out;
}
async function pool(list, n, fn) { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }

/* ---------- KAMIS 소매가·도매가 ---------- */
function unitOf(r) {
  const u = String(r.unit || '').trim(), z = num(r.unit_sz) ?? 1, own = u.match(/^([\d.]+)\s*(\D+)$/), q = own ? Number(own[1]) : z, n = (own ? own[2] : u).trim();
  const g = { kg: 1000, KG: 1000, Kg: 1000, g: 1, G: 1 }[n];
  return g ? { unit: `${q}${g === 1 ? 'g' : 'kg'}`, base: q * g, kind: 'g' } : { unit: `${q}${n}`, base: q, kind: 'ea' };
}
function toPrice(r, old) {
  const date = iso(r.exmn_ymd), price = num(r.exmn_dd_prc);
  if (!date || !price) return null;
  const u = unitOf(r), keep = old && old.unit === u.unit && (old.variety ?? r.vrty_nm) === r.vrty_nm ? old.series || [] : [];
  const dow = d => new Date(d).getUTCDay(), day1 = num(r.dd1_bfr_prc), early = []; // 모으기 시작한 첫 며칠은 함께 오는 하루 전, 일주일 전, 한 달 전 값으로 흐름을 채운다
  if (keep.length < 8) {
    for (const [d, v] of [[plus(date, -7), num(r.ww1_bfr_prc)], [monthAgo(date), num(r.mm1_bfr_prc)]]) if (v && dow(d) % 6) early.push([d, v]);
    if (day1 && keep.length < 3 && dow(date) > 1) early.push([plus(date, -1), day1]);
  }
  const series = [...new Map([...early, ...keep, [date, price]])].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-120);
  return { ...u, variety: r.vrty_nm, date, price, d1: num(r.dd1_bfr_prc), w1: num(r.ww1_bfr_prc), m1: num(r.mm1_bfr_prc), y1: num(r.yy1_bfr_prc), series };
}
let daily = true; // 일별 시세 활용신청이 없으면 이번 실행에서는 다시 부르지 않는다
async function fill(r, p, old, label) { // 최근 시세에는 하루 전, 일주일 전처럼 띄엄띄엄한 값만 있어서, 지난 두 달의 조사일은 일별 시세로 채운다
  if (old?.filled) p.filled = old.filled;
  if (!daily || (p.filled && gap(p.filled, kst()) < 7)) return;
  const from = plus(p.date, -60), q = { returnType: 'JSON', 'cond[se_cd::EQ]': r.se_cd, 'cond[ctgry_cd::EQ]': r.ctgry_cd, 'cond[item_cd::EQ]': r.item_cd, 'cond[vrty_cd::EQ]': r.vrty_cd, 'cond[grd_cd::EQ]': r.grd_cd };
  try {
    let got = await rows('perDay/price', { ...q, 'cond[exmn_ymd::GTE]': digits(from), 'cond[exmn_ymd::LTE]': digits(p.date) });
    if (!got.length) got = await rows('perDay/price', { ...q, 'cond[exmn_ymd::GTE]': from, 'cond[exmn_ymd::LTE]': p.date });
    const by = {}; // 조사일 → 도시 → 시장마다의 값
    for (const x of got) { const d = iso(x.exmn_ymd), v = num(x.exmn_dd_prc); if (d && v && unitOf(x).unit === p.unit) ((by[d] ||= {})[x.sgg_nm] ||= []).push(v); }
    const avg = f => Object.fromEntries(Object.entries(by).map(([d, c]) => [d, Math.round(f(c))])), known = p.series;
    const ways = [c => mean(Object.values(c).flat()), c => mean(Object.values(c).map(mean))].map(avg); // 시장마다 똑같이 치는 평균, 도시마다 똑같이 치는 평균
    const hit = s => known.filter(([d]) => s[d]), off = s => hit(s).length ? mean(hit(s).map(([d, v]) => Math.abs(s[d] / v - 1))) : 1;
    const s = off(ways[0]) <= off(ways[1]) ? ways[0] : ways[1], n = Object.keys(s).filter(d => !known.some(k => k[0] === d)).length;
    if (off(s) > .02) return log(`  ${label}: 일별 시세 ${got.length}줄의 평균이 발표된 평균과 달라서 쓰지 않았어요 (차이 ${(off(s) * 100).toFixed(1)}%)`);
    p.series = [...new Map([...Object.entries(s), ...known])].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-120); p.filled = kst(); // 이미 발표된 평균이 있는 날은 그 값을 둔다
    log(`  ${label}: 지난 조사일 ${n}일을 채웠어요 (발표된 평균 ${hit(s).length}일과 맞춰 보니 차이 ${(off(s) * 100).toFixed(1)}%)`);
  } catch (e) { // 다른 시세는 받았으니 여기서 막히는 까닭은 거의 이 API의 활용신청이다
    if (e.fatal) daily = false;
    log(e.fatal ? `  지난 조사일은 공공데이터포털에서 '${SERVICE.perDay}'를 활용신청하면 채워져요. https://www.data.go.kr/data/15156057/openapi.do (${e.message})` : `  ${label}: 지난 조사일은 다음에 채워요. ${e.message}`);
  }
}
async function seasonOf(r, kind) {
  const y = Number(kst().slice(0, 4)), p = { returnType: 'JSON', 'cond[se_cd::EQ]': r.se_cd, 'cond[ctgry_cd::EQ]': r.ctgry_cd, 'cond[item_cd::EQ]': r.item_cd, 'cond[vrty_cd::EQ]': r.vrty_cd, 'cond[grd_cd::EQ]': r.grd_cd };
  let got = await rows('perYearMonth/price', { ...p, 'cond[exmn_ym::GTE]': `${y - 4}01`, 'cond[exmn_ym::LTE]': `${y}12` });
  if (!got.length) got = await rows('perYearMonth/price', { ...p, 'cond[exmn_ym::GTE]': `${y - 4}-01`, 'cond[exmn_ym::LTE]': `${y}-12` });
  const by = {}; // 연월 → 도시별 평균가 (전국 평균 행이 따로 있으면 그것만)
  for (const x of got) { const k = digits(x.exmn_ym).slice(0, 6), v = num(x.pmm_avgprc); if (k.length === 6 && v) ((by[k] ||= { all: [], nat: [] })[/전국|평균|전체/.test(x.sgg_nm || '') ? 'nat' : 'all']).push(v); }
  const n = new Set(Object.keys(by).map(k => k.slice(0, 4))).size;
  return index(Object.entries(by).map(([k, v]) => [k, mean(v.nat.length ? v.nat : v.all)]), `${kind} 최근 ${n}년`);
}
function index(ym, label) { // [['202501', 값], ...] → 달마다 평소의 몇 %인지
  const m = Array.from({ length: 12 }, (_, i) => ym.filter(([k]) => Number(k.slice(4, 6)) === i + 1).map(x => x[1])), a = m.map(x => x.length ? mean(x) : null), has = a.filter(Boolean);
  if (has.length < 5) return null;
  const base = mean(has);
  return { label, idx: a.map(x => x ? Math.round(x / base * 100) : null), at: kst() };
}
async function survey(data) {
  const all = await rows('recent/price', { returnType: 'JSON' }), miss = [];
  log(`KAMIS 최근 시세 ${all.length}줄`);
  for (const w of SURVEY) {
    const it = data.items.find(x => x.id === w.id), mine = all.filter(r => w.item.test(String(r.item_nm).trim()) && num(r.exmn_dd_prc));
    const kind = r => String(r.vrty_nm).trim();
    const pick = (re, variety) => { // 소매 또는 도매에서 품종 순서대로, 상품 등급 먼저, 최근 날짜 먼저
      const c = mine.filter(r => re.test(r.se_nm)), top = c.map(r => iso(r.exmn_ymd)).sort().at(-1);
      for (const v of variety) { const f = c.filter(r => v.test(kind(r)) && (w.days ? gap(iso(r.exmn_ymd), kst()) <= w.days : gap(iso(r.exmn_ymd), top) <= 10)); if (f.length) { const day = f.map(r => iso(r.exmn_ymd)).sort().at(-1), g = w.days ? f.filter(r => iso(r.exmn_ymd) === day) : f; return g.find(r => /^상품?$/.test(String(r.grd_nm).trim())) || g[0]; } }
      return null;
    };
    if (w.show) log(`  ${it.name} 조사 목록: ${all.filter(r => w.item.test(String(r.item_nm).trim())).map(r => `${r.se_nm} ${kind(r)} ${r.grd_nm} ${iso(r.exmn_ymd)} ${num(r.exmn_dd_prc) ?? '값 없음'}`).join(', ')}`);
    const R = pick(/소매/, w.variety), W = pick(/도매/, w.show && R ? [{ test: k => k === kind(R) }] : w.variety), retail = R && toPrice(R, it.retail), whole = W && toPrice(W, it.wholesale);
    if (w.show && it.auction && gap(it.auction.date, kst()) <= 14 && !(R && /국산|그린/.test(kind(R)))) { delete it.retail; delete it.wholesale; log(`  ${it.name}: 그린 소매 자료가 없어 경매가를 써요`); continue; }
    if (!retail) { miss.push(it.name); log(`  ${it.name}: 오늘 소매 자료가 없어 지난 값을 둬요`); continue; }
    if (whole && w.box) {
      whole.season = it.wholesale?.season;
      if (!whole.season?.at || gap(whole.season.at, kst()) >= 7) try { whole.season = await seasonOf(W, '도매가') || whole.season; } catch (e) { log(`  ${it.name} 월별 도매 자료는 지난 값을 둬요. ${e.message}`); }
    }
    if (whole) await fill(W, whole, it.wholesale, `${it.name} 도매가`);
    await fill(R, retail, it.retail, `${it.name} 소매가`);
    it.retail = retail; if (whole) it.wholesale = whole; else delete it.wholesale;
    if (w.show) it.variety = retail.variety;
    if (!it.season?.at || gap(it.season.at, kst()) >= 7) try { it.season = await seasonOf(R, '소매가') || it.season; } catch (e) { log(`  ${it.name} 월별 자료는 지난 값을 둬요. ${e.message}`); }
    it.retail.sources = SOURCE.survey;
    log(`  ${it.name}: ${retail.date} 소매 ${retail.unit} ${retail.price}원${whole ? `, 도매 ${whole.unit} ${whole.price}원` : ''}`);
  }
  return miss;
}

/* ---------- 가락시장 경매 정산 ---------- */
async function codes(cache) {
  if (AUCTION.every(a => cache.codes?.[a.id])) return;
  const g = await rows('katCode/goods', { returnType: 'json' });
  cache.codes = {};
  for (const a of AUCTION) {
    const nm = v => String(v ?? '').replace(/\s/g, '');
    const hit = a.names.map(n => g.find(r => nm(r.gds_mclsf_nm).startsWith(n))).find(Boolean), small = !hit && a.names.map(n => g.find(r => nm(r.gds_sclsf_nm).startsWith(n))).find(Boolean), r = hit || small;
    if (r) cache.codes[a.id] = { l: r.gds_lclsf_cd, m: r.gds_mclsf_cd, ...(small ? { s: r.gds_sclsf_cd } : {}), name: small ? r.gds_sclsf_nm : r.gds_mclsf_nm };
    else log(`  ${a.names[0]} 품목코드가 없어요. 비슷한 이름: ${[...new Set(g.filter(r => a.like.test(r.gds_mclsf_nm + r.gds_sclsf_nm)).map(r => `${r.gds_mclsf_nm}/${r.gds_sclsf_nm}`))].slice(0, 20).join(', ') || '없음'}`);
  }
  let mk = null; try { mk = (await rows('katCode/wholesaleMarkets', { returnType: 'json' })).find(r => /가락/.test(r.whsl_mrkt_nm))?.whsl_mrkt_cd; } catch { /* 없으면 알려진 코드를 쓴다 */ }
  cache.market = mk || '110001';
  log(`경매 품목코드 ${JSON.stringify(cache.codes)} 시장 ${cache.market}`);
}
async function dayPrice(a, code, market, date) {
  const got = await rows('katSale/trades', { returnType: 'json', 'cond[trd_clcln_ymd::EQ]': date, 'cond[whsl_mrkt_cd::EQ]': market, 'cond[gds_lclsf_cd::EQ]': code.l, 'cond[gds_mclsf_cd::EQ]': code.m, ...(code.s ? { 'cond[gds_sclsf_cd::EQ]': code.s } : {}) });
  let won = 0, asKg = 0, asBox = 0;
  for (const r of got) {
    if (a.pick && !a.pick(r)) continue;
    const g = { kg: 1, g: .001, 톤: 1000, t: 1000 }[String(r.unit_nm ?? '').trim().toLowerCase()], q = num(r.unit_qty), tot = num(r.unit_tot_qty), sum = num(r.totprc);
    if (!g || !q || !tot || !sum) continue;
    won += sum; asKg += tot * g; asBox += tot * q * g;
  }
  return won ? [Math.round(won / asKg), Math.round(won / asBox), Math.round(asKg)] : null;
}
function settle(a, raw) { // 총물량이 kg인지 상자 수인지는 날마다가 아니라 모은 날 전체로 한 번에 정한다
  const v = Object.values(raw).filter(Boolean), hit = i => v.filter(p => p[i] >= a.range[0] && p[i] <= a.range[1]).length, i = hit(1) > hit(0) ? 1 : 0;
  return Object.fromEntries(Object.entries(raw).filter(([, p]) => p && p[i] >= a.range[0] && p[i] <= a.range[1]).map(([d, p]) => [d, p[i]]));
}
/* 거래량으로 가중한 평균. 거래일마다 들쭉날쭉한 품목에 쓴다 */
const weigh = (days, raw, list) => { const kg = list.reduce((t, x) => t + (raw[x][2] || 1), 0); return kg ? Math.round(list.reduce((t, x) => t + days[x] * (raw[x][2] || 1), 0) / kg) : null; };
const within = (days, target, n) => Object.keys(days).filter(x => gap(x, target) <= n);
function pooled(days, raw, n) { const d = Object.keys(days).sort(); return Object.fromEntries(d.map((x, i) => [x, weigh(days, raw, d.slice(Math.max(0, i - n + 1), i + 1).filter(y => gap(y, x) <= 12))])); }
function around(days, target, k = 5, far = 6) { // KAMIS처럼 그 무렵 거래일 5일 평균
  const d = Object.keys(days).sort(); if (!d.length) return null;
  const i = d.reduce((b, x, j) => gap(x, target) < gap(d[b], target) ? j : b, 0);
  const w = d.slice(Math.max(0, i - (k >> 1)), i + (k >> 1) + 1).filter(x => gap(x, target) <= far);
  return w.length ? Math.round(mean(w.map(x => days[x]))) : null;
}
async function auction(data, cache) {
  await codes(cache); const miss = [], now = kst(), list = [];
  for (const a of AUCTION) {
    const it = data.items.find(x => x.id === a.id), code = cache.codes[a.id];
    if (code) list.push({ a, it, code, raw: (cache.days ||= {})[a.id] ||= {} }); else { miss.push(it.name); log(`  ${it.name}: 품목코드를 찾지 못했어요`); }
  }
  const recent = Array.from({ length: 62 }, (_, i) => plus(now, -i)), past = Array.from({ length: 9 }, (_, i) => plus(now, -369 + i)); // 최근 두 달, 작년 이맘때
  for (let m = 1; m <= 24; m++) { // 지난 24개월에서 달마다 사흘씩
    const t = new Date(NOW + 9 * 36e5); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() - m);
    for (const n of [5, 15, 25]) { t.setUTCDate(n); const d = t.toISOString().slice(0, 10); past.push(new Date(d).getUTCDay() ? d : plus(d, 1)); }
  }
  let stop = null;
  for (const days of [recent, past]) for (const { a, it, code, raw } of list) { // 두 품목의 최근 값부터 채우고, 남는 시간에 지난 자료를 모은다
    await pool([...new Set(days)].filter(d => !(d in raw) && new Date(d).getUTCDay() !== 0), 4, async d => {
      if (stop) return;
      try { const p = await dayPrice(a, code, cache.market, d); if (p || gap(d, now) > 10) raw[d] = p; } // 최근 열흘의 빈 날은 정산이 늦은 것일 수 있어 다시 본다
      catch (e) { if (e.fatal) stop = e; else log(`  ${it.name} ${d}: ${e.message}`); }
    });
  }
  if (stop) log(`  ${stop.message}`);
  for (const { a, it, raw } of list) {
    const each = settle(a, raw), days = a.pool ? pooled(each, raw, a.pool) : each, d = Object.keys(days).sort(), last = d.at(-1), fresh = last && gap(last, now) <= 12;
    if (!fresh) { if (!it.retail) miss.push(it.name); log(`  ${it.name}: 최근 경매 자료가 없어요`); continue; }
    const w = d.filter(x => gap(x, plus(last, -7)) <= 3).sort((x, y) => gap(x, plus(last, -7)) - gap(y, plus(last, -7)))[0], back = n => a.pool ? weigh(each, raw, within(each, plus(last, -n), 4)) : around(days, plus(last, -n));
    const ym = {}; for (const x of d) if (gap(x, now) < 760) (ym[x.slice(0, 4) + x.slice(5, 7)] ||= []).push(x);
    const season = index(Object.entries(ym).map(([k, v]) => [k, a.pool ? weigh(each, raw, v) : median(v.map(x => days[x]))]), '경매가 최근 2년');
    it.auction = { unit: '1kg', base: 1000, kind: 'g', date: last, price: days[last], d1: days[d.at(-2)] ?? null, w1: days[w] ?? null, m1: back(30), y1: back(365), series: d.filter(x => gap(x, last) <= 60).map(x => [x, days[x]]),
      ...(a.variety ? { variety: a.variety } : {}), ...(a.pool ? { avg: a.pool } : {}), sources: SOURCE.auction, note: a.note || '가락시장에서 그날 거래된 모든 등급의 1kg 평균가예요.', season: season || it.auction?.season || it.season };
    if (a.variety) { it.variety = a.variety; if (it.retail && !/국산|그린/.test(it.retail.variety)) { delete it.retail; delete it.wholesale; } } // 그린 경매가가 있으면 골드 소매가는 쓰지 않는다
    log(`  ${it.name}: ${last} 경매 1kg ${days[last]}원 (모은 날 ${d.length}일, 일주일 전 ${it.auction.w1}원, 한 달 전 ${it.auction.m1}원, 작년 ${it.auction.y1}원)`);
  }
  if (stop && miss.length === AUCTION.length) throw stop;
  return miss;
}

/* ---------- 실행 ---------- */
if (!KEY) { console.error('DATA_GO_KR_KEY가 비어 있어요. GitHub 저장소의 Secrets에 인증키를 넣어 주세요.'); process.exit(1); }
const data = JSON.parse(await readFile(DATA, 'utf8')), cache = await readFile(CACHE, 'utf8').then(JSON.parse).catch(() => ({}));
const name = id => data.items.find(x => x.id === id).name, missed = [], failed = [];
for (const [label, run, ids] of [['KAMIS 시세', () => survey(data), SURVEY.map(x => x.id)], ['가락시장 경매', () => auction(data, cache), AUCTION.map(x => x.id)]]) {
  try { missed.push(...await run()); } catch (e) { failed.push(label); missed.push(...ids.filter(id => label.startsWith('KAMIS') || !data.items.find(x => x.id === id).retail).map(name)); log(`${label}를 받지 못했어요. ${e instanceof ApiError ? e.message : e.stack}`); }
}
await mkdir(new URL('.', CACHE), { recursive: true });
await writeFile(CACHE, JSON.stringify(cache));
if (failed.length < 2) {
  data.mode = 'live'; data.generatedAt = kst() + new Date(NOW + 9 * 36e5).toISOString().slice(10, 19) + '+09:00'; const kiwi = data.items.find(x => x.id === 'kiwi'), ok = s => s?.date && gap(s.date, kst()) <= 14;
  data.missed = [...new Set(missed)].filter(n => !(n === kiwi.name && (ok(kiwi.retail) || ok(kiwi.auction)))); // 키위는 소매와 경매 가운데 하나만 받아도 된다
  await writeFile(DATA, JSON.stringify(data));
}
/* 임시: 알림 기준을 맞추려고 지난 1년 남짓의 시세를 한 번 받아 둔다. 다음 판에서 지운다 */
try {
  const out = { at: kst() }, all = await rows('recent/price', { returnType: 'JSON' }), from = 430;
  for (const w of SURVEY.slice(0, 2)) for (const [k, re] of [['wholesale', /도매/], ['retail', /소매/]]) {
    const r = all.find(r => re.test(r.se_nm) && w.item.test(String(r.item_nm).trim()) && w.variety[0].test(String(r.vrty_nm).trim()) && /^상품?$/.test(String(r.grd_nm).trim()));
    const by = {}, reg = {};
    for (let i = 0; i * 62 < from; i++) for (const x of await rows('perDay/price', { returnType: 'JSON', 'cond[se_cd::EQ]': r.se_cd, 'cond[ctgry_cd::EQ]': r.ctgry_cd, 'cond[item_cd::EQ]': r.item_cd, 'cond[vrty_cd::EQ]': r.vrty_cd, 'cond[grd_cd::EQ]': r.grd_cd, 'cond[exmn_ymd::GTE]': digits(plus(kst(), -i * 62 - 61)), 'cond[exmn_ymd::LTE]': digits(plus(kst(), -i * 62)) })) {
      const d = iso(x.exmn_ymd), v = num(x.exmn_dd_prc); if (d && v) { (by[d] ||= []).push(v); const g = String(x.orgnl_reg_dt ?? ''); if (g > (reg[d] || '')) reg[d] = g; } }
    (out[w.id] ||= {})[k] = Object.entries(by).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([d, v]) => [d, Math.round(mean(v)), v.length, reg[d]]);
    log(`  1년 자료 ${w.id} ${k}: ${out[w.id][k].length}일`);
  }
  const raw = { ...cache.days?.iceberg }, days = Array.from({ length: from }, (_, i) => plus(kst(), -i)).filter(d => !(d in raw) && new Date(d).getUTCDay());
  await pool(days, 5, async d => { try { raw[d] = await dayPrice(AUCTION[0], cache.codes.iceberg, cache.market, d); } catch (e) { log(`  ${d} ${e.message}`); } });
  out.iceberg = Object.entries(settle(AUCTION[0], raw)).sort((a, b) => a[0] < b[0] ? -1 : 1); log(`  1년 자료 양상추 경매: ${out.iceberg.length}일`);
  await writeFile(new URL('study.json', CACHE), JSON.stringify(out));
} catch (e) { log(`  1년 자료를 받지 못했어요. ${e.message}`); }
log(`API 호출 ${calls}번. ${failed.length ? failed.join(', ') + ' 실패' : '모두 받았어요'}`);
if (failed.length === 1 && process.env.GITHUB_ACTIONS) log(`::warning::${failed[0]}를 받지 못해 지난 값을 그대로 뒀어요`);
process.exit(failed.length === 2 ? 1 : 0); // 둘 다 실패했을 때만 실행 실패로 남겨 GitHub가 메일로 알리게 한다
