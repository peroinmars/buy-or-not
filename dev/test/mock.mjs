// 공공데이터포털 명세(Swagger)대로 답하는 시험 서버. MODE로 상황을 바꾼다.
import http from 'node:http';
import { readFileSync } from 'node:fs';
const MODE = process.env.MODE || 'ok', port = +process.env.PORT || 8200; let hits = {};
const xmlErr = c => `<?xml version="1.0" encoding="UTF-8"?><OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>SERVICE_ACCESS_DENIED_ERROR</returnAuthMsg><returnReasonCode>${c}</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`;
const jsonErr = (c, m) => JSON.stringify({ OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg: m, returnAuthMsg: '등록되지 않은 서비스키', returnReasonCode: String(c) } } });
const page = (all, q, wrap) => { const n = +q.get('numOfRows') || 10, p = +q.get('pageNo') || 1, item = all.slice((p - 1) * n, p * n); const b = { header: { resultCode: '0', resultMsg: '정상' }, body: { dataType: 'JSON', numOfRows: n, pageNo: p, totalCount: all.length, items: { item } } }; return JSON.stringify(wrap ? { response: b } : b); };
const R = (se, ctg, item, itemNm, v, vNm, g, gNm, unit, sz, p, d1, w1, m1, y1, day = '20261228') => ({ exmn_ymd: day, se_cd: se, se_nm: se === '01' ? '소매' : '중도매', ctgry_cd: ctg, ctgry_nm: '채소류', item_cd: item, item_nm: itemNm, vrty_cd: v, vrty_nm: vNm, grd_cd: g, grd_nm: gNm, unit, unit_sz: sz, exmn_dd_prc: String(p), exmn_dd_cnvs_prc: '0', dd1_bfr_prc: String(d1), dd1_bfr_cnvs_prc: '0', ww1_bfr_prc: String(w1), mm1_bfr_prc: String(m1), yy1_bfr_prc: String(y1) });
const recent = [
  R('01', '200', '211', '배추', '03', '가을', '04', '상품', '포기', '1', 3000, 3000, 3000, 3000, 3000),
  R('01', '200', '214', '상추', '01', '적', '04', '상품', 'g', '100', 2010, 1872, 1500, 1200, 988),
  R('01', '200', '214', '상추', '02', '청', '04', '상품', 'g', '100', 2105, 1953, 1545, 1190, 1110),
  R('02', '200', '214', '상추', '02', '청', '05', '중품', 'kg', '4', 43000, 43000, 30000, 16000, 12000),
  R('02', '200', '214', '상추', '02', '청', '04', '상품', 'kg', '4', 61000, 65425, 55000, 23200, 18700),
  R('01', '200', '225', '토마토', '00', '토마토', '04', '상품', 'kg', '1', '4,250', '4303', '3,741', 4100, 6300),
  R('02', '200', '225', '토마토', '00', '토마토', '04', '상품', 'kg', '5', 17000, 17140, 16120, 17300, 19400),
  R('01', '200', '422', '방울토마토', '01', '대추방울토마토', '04', '상품', 'kg', '1', 9999, 0, 0, 0, 0),
  R('01', '400', '419', '참다래', '01', '국산', '04', '상품', '개', '10', 10120, 10090, 10010, 9900, 9640),
  R('01', '400', '419', '참다래', '02', '그린 뉴질랜드', '04', '상품', '개', '10', 11800, 11800, 11800, 11700, 10900, '20261120'),
  R('02', '400', '419', '참다래', '02', '그린 뉴질랜드', '04', '상품', 'kg', '10', 57000, 57000, 57000, 57000, 54000),
];
const cities = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '수원', '춘천', '강릉', '청주', '전주', '포항', '제주', '의정부', '순천', '안동', '창원', '용인', '세종', '성남', '고양', '천안', '김해'];
const goods = [...Array.from({ length: 2100 }, (_, i) => ({ gds_lclsf_cd: '01', gds_lclsf_nm: '미곡류', gds_mclsf_cd: '01', gds_mclsf_nm: '벼', gds_sclsf_cd: String(i), gds_sclsf_nm: '벼' + i })),
  { gds_lclsf_cd: '10', gds_lclsf_nm: '엽경채류', gds_mclsf_cd: '05', gds_mclsf_nm: '상추', gds_sclsf_cd: '01', gds_sclsf_nm: '청상추' },
  { gds_lclsf_cd: '13', gds_lclsf_nm: '양채류', gds_mclsf_cd: '01', gds_mclsf_nm: '양상추', gds_sclsf_cd: '00', gds_sclsf_nm: '양상추' },
  { gds_lclsf_cd: '13', gds_lclsf_nm: '양채류', gds_mclsf_cd: '05', gds_mclsf_nm: '적채', gds_sclsf_cd: '00', gds_sclsf_nm: '적채' },
  ...[['01', '참다래(키위) (일반)'], ['02', '골드키위'], ['03', '그린'], ['98', '키위(수입)']].map(([c, n]) => ({ gds_lclsf_cd: '06', gds_lclsf_nm: '과실류', gds_mclsf_cd: '11', gds_mclsf_nm: '참다래(키위)', gds_sclsf_cd: c, gds_sclsf_nm: n }))];
const seed = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), P = u.searchParams, path = u.pathname.replace('/B552845/', ''); hits[path] = (hits[path] || 0) + 1;
  const send = (t, type = 'application/json') => { s.writeHead(200, { 'content-type': type }); s.end(t); };
  if (path === '__hits') return send(JSON.stringify(hits));
  if (P.get('serviceKey') !== 'good+key/==') return send(jsonErr(30, 'SERVICE_KEY_IS_NOT_REGISTERED_ERROR'));
  if (MODE === 'denied' && path.startsWith('kat')) return send(xmlErr(20), 'application/xml');
  if (MODE === 'nomonth' && path.startsWith('perYear')) { s.writeHead(403); return s.end('Forbidden'); }
  if (MODE === 'down') { s.writeHead(503); return s.end('upstream'); }
  if (path === 'recent/price' && (MODE === 'gold' || MODE === 'green')) return send(page([...recent.filter(r => r.item_nm !== '참다래'),
    R('01', '400', '419', '참다래', '01', '국산', '04', '상품', '개', '10', 10261, 10261, 10310, 10268, 8736, '20260430'),
    R('01', '400', '419', '참다래', '02', '그린 뉴질랜드', '05', '중품', '개', '10', 10900, 0, 0, 0, 0, '20261127'),
    R('01', '400', '419', '참다래', '02', '그린 뉴질랜드', '04', '상품', '개', '10', 11800, 11790, 11700, 11650, 10900, MODE === 'green' ? '20261127' : '20261020'),
    R('01', '400', '419', '참다래', '03', '골드', '04', '상품', '개', '10', 15956, 14866, 14754, 14355, 0, '20261210'),
    R('02', '400', '419', '참다래', '03', '골드', '04', '상품', 'kg', '6', 43000, 41650, 41800, 41200, 0, '20261210')].filter(r => MODE === 'green' || r.vrty_nm !== '그린 뉴질랜드' || r.grd_nm === '상품'), P));
  if (path === 'recent/price') return send(page(MODE === 'nolettuce' ? recent.filter(r => r.item_nm !== '상추') : recent, P));
  if (path === 'perDay/price') { // 시장마다 한 줄. 평균은 recent의 값과 맞아야 한다
    if (MODE !== 'daily' && MODE !== 'dayoff' && MODE !== 'daydash') return send(jsonErr(20, 'SERVICE_ACCESS_DENIED_ERROR'));
    const a = P.get('cond[exmn_ymd::GTE]'), b = P.get('cond[exmn_ymd::LTE]'); if (a.includes('-') !== (MODE === 'daydash')) return send(page([], P));
    const hit = recent.find(r => r.se_cd === P.get('cond[se_cd::EQ]') && r.item_cd === P.get('cond[item_cd::EQ]') && r.vrty_cd === P.get('cond[vrty_cd::EQ]') && r.grd_cd === P.get('cond[grd_cd::EQ]')), all = [], n = x => +String(x).replace(/,/g, '');
    const real = JSON.parse(readFileSync(new URL('data.json', import.meta.url))).items.find(i => i.id === { 214: 'lettuce', 225: 'tomato' }[hit.item_cd])?.[hit.se_cd === '02' ? 'wholesale' : 'retail'], was = new Map((real?.series || []).map(([d, v]) => [d.replace(/-/g, ''), v]));
    const D = x => +new Date(x.includes('-') ? x : x.slice(0, 4) + '-' + x.slice(4, 6) + '-' + x.slice(6)), list = hit.se_cd === '02' ? cities.slice(0, 5) : cities;
    for (let x = D(a); x <= D(b); x += 864e5) { const d = new Date(x), k = d.toISOString().slice(0, 10).replace(/-/g, ''); if (!(d.getUTCDay() % 6)) continue;
      const base = was.has(k) ? was.get(k) : k === '20261228' ? n(hit.exmn_dd_prc) : k === '20261227' ? n(hit.dd1_bfr_prc) : k === '20261221' ? n(hit.ww1_bfr_prc) : n(hit.mm1_bfr_prc) + (seed(k) % 9) * n(hit.mm1_bfr_prc) / 100, w = MODE === 'dayoff' ? 1.2 : 1;
      list.forEach((c, i) => { const each = base * w * (1 + (i - (list.length - 1) / 2) / 100); for (let m = 0; m < (hit.se_cd === '01' ? 1 + i % 3 : 1); m++) all.push({ exmn_ymd: k, se_cd: hit.se_cd, item_cd: hit.item_cd, sgg_cd: String(1100 + i), sgg_nm: c, mrkt_nm: c + m, unit: hit.unit, unit_sz: hit.unit_sz, exmn_dd_prc: String(Math.round(each)) }); }); }
    return send(page(all, P));
  }
  if (path === 'perYearMonth/price') { const a = +P.get('cond[exmn_ym::GTE]').slice(0, 4), all = []; if (P.get('cond[exmn_ym::GTE]').includes('-') !== (MODE === 'hyphen')) return send(page([], P));
    for (let y = a; y <= 2026; y++) for (let m = 1; m <= 12; m++) { if (P.get('cond[item_cd::EQ]') === '419' && m >= 6 && m <= 10) continue; for (const [i, c] of cities.entries()) all.push({ exmn_ym: `${y}${String(m).padStart(2, '0')}`, sgg_cd: String(i), sgg_nm: c, pmm_avgprc: String(Math.round((1000 + (m === 9 ? 900 : m === 8 ? 850 : m === 4 ? -350 : 0)) * (1 + i / 200))) }); } return send(page(all, P)); }
  if (path === 'katCode/goods' && MODE === 'names') return send(page(goods.map(g => g.gds_mclsf_nm === '양상추' ? { ...g, gds_mclsf_nm: '양상추(양상치)' } : g.gds_mclsf_nm === '적채' ? { ...g, gds_mclsf_nm: '양배추', gds_sclsf_nm: '적채(빨간양배추)' } : g), P, true));
  if (path === 'katCode/goods' && MODE === 'noname') return send(page(goods.map(g => g.gds_mclsf_nm === '적채' ? { ...g, gds_mclsf_nm: '양배추', gds_sclsf_nm: '레드캐비지' } : g), P, true));
  if (path === 'katCode/goods') return send(page(goods, P, true));
  if (path === 'katCode/wholesaleMarkets') return send(page([{ whsl_mrkt_cd: '110008', whsl_mrkt_nm: '서울강서도매' }, { whsl_mrkt_cd: '110001', whsl_mrkt_nm: '서울가락도매' }], P, true));
  if (path === 'katSale/trades') {
    const d = P.get('cond[trd_clcln_ymd::EQ]'), m = P.get('cond[gds_mclsf_cd::EQ]'); if (P.get('cond[whsl_mrkt_cd::EQ]') !== '110001') return send(page([], P, true));
    const holiday = ['2026-10-05', '2025-12-25'].includes(d) || d > '2026-12-26'; if (holiday) return send(page([], P, true));
    if (m === '11') { const mo = +d.slice(5, 7), out = [], base = d < '2026-06' ? 3500 : 2300, row = (n, t, kg, per) => out.push({ gds_sclsf_nm: n, trd_se: t, unit_qty: '10.000', unit_nm: 'kg', unit_tot_qty: String(kg), totprc: String(Math.round(kg * per)), plor_nm: '제주' });
      row('키위(수입)', '정가수의', 9000, 5600); if (mo >= 11 || mo <= 5) { row('골드키위', '경매', 400, 9000); row('그린', '정가수의', 3000, 3900); if (seed(d) % 7) { row('그린', '경매', 1000 + seed(d) % 6000, base * (.7 + seed(d + 'a') % 60 / 100)); row('참다래(키위) (일반)', '경매', 500 + seed(d + 'b') % 3000, base * (.7 + seed(d + 'c') % 60 / 100)); } } return send(page(out, P, true)); }
    const mon = +d.slice(5, 7), base = m === '01' ? 1800 + (mon === 8 ? 1500 : 0) + (d.startsWith('2025') ? 200 : 0) : 1200 + (mon <= 2 ? 900 : 0), out = [];
    for (let i = 0; i < 40; i++) { const kgp = i % 3 ? 8 : 10, per = base * (.7 + (seed(d + i) % 60) / 100), box = 3 + seed(i + d) % 40; out.push({ avgprc: String(Math.round(per * kgp)), trd_clcln_ymd: d, whsl_mrkt_cd: '110001', gds_mclsf_cd: m, unit_qty: kgp + '.000', unit_cd: '12', unit_nm: 'kg', grd_nm: '상', unit_tot_qty: String(MODE === 'boxes' ? box : box * kgp), totprc: String(Math.round(per * kgp * box)), lwprc: '1', hgprc: '2' }); }
    out.push({ unit_qty: '1', unit_nm: '개', unit_tot_qty: '50', totprc: '50000', avgprc: '1000' }); return send(page(out, P, true));
  }
  s.writeHead(404); s.end();
}).listen(port, () => console.log('mock', MODE, port));
