'use strict';
{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const won = n => Math.round(n).toLocaleString('ko-KR') + '원';
const pct = x => Math.round(Math.abs(x) * 100);
const josa = (w, a, b) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return w + (c >= 0 && c < 11172 && c % 28 ? a : b); };
const names = a => a.length === 2 ? josa(a[0], '과', '와') + ' ' + a[1] : a.join(', ');
const day = iso => { const [, m, d] = iso.split('-').map(Number); return `${m}월 ${d}일`; };
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const ms = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const store = {
  get(k, f) { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const tri = up => `<svg width="11" height="10" viewBox="0 0 11 10" aria-hidden="true" style="margin-left:5px"><path fill="currentColor" d="${up ? 'M5.5 0 11 10H0z' : 'M5.5 10 0 0h11z'}"/></svg>`;
const cross = n => `<svg width="${n}" height="${n}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M3 3l14 14M17 3 3 17"/></svg>`;
/* 화면에 보여 줄 단위와 그 무게(g). 100g이나 1kg으로 조사된 값을 마트에서 사는 단위로 환산한다.
   한 통의 무게는 가락시장에 가장 많이 들어오는 상자로 잡았다. 양상추는 10kg에 12통, 적채는 8kg에 6통 */
const UNIT = { // box: 상자째 사는 품목이라 소매가보다 도매가를 먼저 보여 준다
  lettuce: { unit: '4kg', g: 4000, box: true },
  iceberg: { unit: '6통', n: 6, head: 10000 / 12, from: '10kg 상자에 12통' },
  tomato: { unit: '5kg', g: 5000, box: true },
  cabbage: { unit: '1통', n: 1, head: 8000 / 6, from: '8kg 상자에 6통' },
};
/* 마트에서 흔히 파는 양. [버튼 글자, 양(kg, 통 또는 개)] */
const PACK = {
  lettuce: [['4kg', 4], ['8kg', 8], ['2kg', 2]],
  iceberg: [['6통', 6], ['12통', 12], ['1통', 1]],
  tomato: [['5kg', 5], ['10kg', 10], ['1kg', 1]],
  cabbage: [['1통', 1], ['2통', 2], ['6통', 6]],
  kiwi: [['10개', 10], ['30개', 30], ['100개', 100]],
  kiwiKg: [['10개, 약 1kg', 1], ['5kg', 5], ['10kg', 10]],
};
function present(d) { // 받은 자료를 보여 줄 단위로 바꾼 사본을 만든다
  const c = JSON.parse(JSON.stringify(d));
  for (const it of c.items) for (const k of ['retail', 'wholesale', 'auction']) {
    const s = it[k], u = UNIT[it.id]; if (s?.kind !== 'g') continue;
    s.g = s.base; if (!u) continue; // g: 보여 주는 단위 하나의 무게
    const g = u.g || u.n * u.head, f = g / s.base;
    s.from = { unit: s.unit, price: s.price };
    for (const x of ['price', 'd1', 'w1', 'm1', 'y1']) if (s[x]) s[x] *= f;
    s.series = (s.series || []).map(([a, b]) => [a, b * f]);
    Object.assign(s, { unit: u.unit, g, base: u.n || g, kind: u.n ? 'ea' : 'g' });
  }
  return c;
}

let data = null, cur = null, lastFetch = 0, gone = null, homeY = 0;
let view = {}, draft = {}, log = store.get('vp.log.v1', {});
const home = $('#home'), detail = $('#detail'), wide = matchMedia('(min-width:900px)');
const main = it => UNIT[it.id]?.box && it.wholesale && !late(it.wholesale) ? it.wholesale : it.auction && (!it.retail || late(it.retail)) ? it.auction : it.retail || it.auction; // 소매 조사가 쉬는 철에는 경매가를 쓴다
const several = (it, s) => UNIT[it.id]?.n > 1 ? `1통 ${won(s.price / UNIT[it.id].n)}` : ''; // 상자 값 옆에 보여 줄 한 통 값
const both = it => it.retail && it.wholesale && main(it) !== it.auction; // 도매가와 소매가를 바꿔 볼 수 있는지
const shown = it => both(it) && it[view[it.id]] || main(it);
const packs = it => PACK[it.id === 'kiwi' && counted(main(it).unit) === 'kg' ? 'kiwiKg' : it.id];
const blank = it => ({ won: '', qty: String(packs(it)[0][1]) }); // 늘 사는 양을 미리 채워 두어 가격만 넣으면 되게 한다
const counted = u => /(개|통)$/.exec(u)?.[1] || 'kg'; // 양을 무엇으로 세는지
const wrote = (it, x) => counted(x.u || (it.id === 'kiwi' ? '10개' : '1kg')); // 산 가격을 적을 때 센 단위
function logPer(it, x) { // 예전에 적은 가격을 지금 보여 주는 단위의 값으로 바꾼다. 무게를 모르는 개수는 개수끼리만 견준다
  const s = main(it), c = wrote(it, x), g = c === 'kg' ? x.q * 1000 : c === '통' ? x.q * UNIT[it.id].head : 0;
  return g && s.g ? x.w / g * s.g : c === '개' && counted(s.unit) === '개' ? x.w / x.q * s.base : null;
}
const kindName = (it, s) => s === it.auction ? '경매가' : s === it.wholesale ? '도매가' : '소매가';

/* 작년 값이 없으면 나누지 않고 0으로 둔다. 0이면 별도 배수도 보여 주지 않는다 */
const ratio = s => s?.price > 0 && s.y1 > 0 ? s.price / s.y1 : 0;
const newest = () => data.items.flatMap(it => [it.retail?.date, it.auction?.date]).filter(Boolean).sort().at(-1);
const late = s => !!s.date && ms(newest()) - ms(s.date) > 7 * 864e5; // 다른 품목보다 일주일 넘게 묵은 값
const sort = (it, s = main(it)) => it.variety ? (s.variety || it.variety).replace(/\(.*?\)|뉴질랜드/g, '').trim() : ''; // 키위 품종: 국산, 그린, 골드
/* 작년 대비를 말로 */
function versus(r) {
  if (!(r > 0)) return { k: '', chip: '작년 자료 없음', say: '작년 자료가 아직 없어요' };
  if (r >= 1.5) return { k: 'up', chip: `작년의 ${r.toFixed(1)}배`, say: `작년의 ${r.toFixed(1)}배예요` };
  if (r >= 1.1) return { k: 'up', chip: `작년보다 ${pct(r - 1)}% 비쌈`, say: `작년보다 ${pct(r - 1)}% 비싸요` };
  if (r > .9) return { k: '', chip: '작년과 비슷', say: '작년과 비슷해요' };
  return { k: 'down', chip: `작년보다 ${pct(1 - r)}% 쌈`, say: `작년보다 ${pct(1 - r)}% 싸요` };
}
/* 별점은 작년 이맘때와 비교한 값으로만 매기고, 오르내리는 흐름은 섞지 않고 옆에 따로 보여 준다 */
const rate = r => !(r > 0) ? 0 : r <= .75 ? 5 : r <= .9 ? 4 : r < 1.1 ? 3 : r < 1.3 ? 2 : 1;
const stars = (r, n = 18) => rate(r) ? `<svg class="stars" width="${n * 5}" height="${n}" viewBox="0 0 100 20" role="img" aria-label="별 5개 중 ${rate(r)}개">${[0, 1, 2, 3, 4].map(i => `<path transform="translate(${i * 20} 0)" d="M10 2l2.4 5 5.5.8-4 3.9 1 5.5-4.9-2.6-4.9 2.6 1-5.5-4-3.9 5.5-.8z"${i < rate(r) ? '' : ' opacity=".26"'}/>`).join('')}</svg>` : '<span></span>';
const season = it => shown(it).season || it.season;
/* 요즘 흐름: 최근 조사한 닷새 평균을 그 앞 닷새와 견준다. 모은 날이 모자라면 일주일 전 값과 견준다 */
function move(s) {
  if (!s || s.span === 'year') return null;
  if (s.avg && s.series?.length > s.avg) return kind(s.price / s.series.at(-1 - s.avg)[1] - 1); // 이미 여러 날을 평균한 값은 겹치지 않는 날끼리 견준다
  const P = (s.series || []).filter(p => ms(s.series.at(-1)[0]) - ms(p[0]) < 21 * 864e5), avg = a => a.reduce((t, p) => t + p[1], 0) / a.length;
  const g = P.length >= 8 ? avg(P.slice(-5)) / avg(P.slice(-10, -5)) - 1 : s.w1 ? s.price / s.w1 - 1 : null;
  return g === null ? null : kind(g);
}
const kind = g => ({ g, k: g >= .05 ? 'up' : g <= -.05 ? 'down' : '' });
const lead = it => [it.auction, it.wholesale, it.retail].find(s => s && !late(s) && move(s)); // 마트 값보다 먼저 움직이는 경매가와 도매가부터 본다
const moving = m => `<b>${{ up: '오르는 중', down: '내리는 중' }[m.k] || '큰 변화 없음'}</b>${m.k ? tri(m.k === 'up') : ''}`;
function trend(s) {
  if (s.span === 'year') return '올해 평균값이에요';
  if (late(s)) return `${day(s.date)}에 조사한 값이에요`;
  if (!s.w1) return '';
  const w = s.price / s.w1 - 1;
  return pct(w) < 3 ? '일주일 전과 비슷해요' : `일주일 새 ${pct(w)}% ${w > 0 ? '올랐어요' : '내렸어요'}`;
}

function renderHome() {
  const its = data.items.filter(it => main(it)?.price);
  const rs = its.map(it => ({ n: it.name, r: ratio(main(it)) })).filter(x => x.r > 0);
  const hi = rs.filter(x => x.r >= 1.1).sort((a, b) => b.r - a.r), lo = rs.filter(x => x.r <= .9).sort((a, b) => a.r - b.r);
  const top = hi[0] || lo[0];
  $('#finding').innerHTML = (top ? [josa(top.n, '이', '가'), versus(top.r).say] : ['오늘은 모두', '작년과 비슷해요']).map(t => `<span>${esc(t)}</span>`).join(' ');
  const more = hi.slice(1).map(x => x.n), cheap = (hi[0] ? lo : lo.slice(1)).map(x => x.n);
  $('#tip').textContent = more.length && cheap.length ? `${names(more)}도 비싸고, ${josa(names(cheap), '은', '는')} 싸요.`
    : cheap.length ? `${josa(names(cheap), hi[0] ? '은' : '도', hi[0] ? '는' : '도')} 작년보다 싸요.` : more.length ? `${names(more)}도 작년보다 비싸요.` : '';
  const last = newest();
  $('#asof').textContent = last ? `${day(last)}까지 모은 시세` : '';
  const layer = it => {
    const s = main(it), r = ratio(s), m = move(lead(it));
    const h = Math.round(Math.min(180, Math.max(82, 97 * (r > 0 ? r : 1) ** .68)));
    return `<a class="layer i-${esc(it.id)}" href="#${esc(it.id)}" style="--h:${h}px"${it.id === cur ? ' aria-current="true"' : ''}>
      <span class="nm">${esc(it.name)}<small>${esc(sort(it))} ${kindName(it, s)}</small></span>${stars(r)}
      <span class="pr">${won(s.price)}<small>/${esc(s.unit)}</small></span>${several(it, s) ? `<span class="sb">${several(it, s)}</span>` : ''}<span class="tr">${versus(r).chip}<br>${late(s) ? `${day(s.date)} 값` : m ? moving(m) : s.span === 'year' ? '올해 평균값' : ''}</span></a>`;
  };
  $('#layers').innerHTML = its.filter(it => it.id !== 'kiwi').map(layer).join('');
  $('#juice').innerHTML = its.filter(it => it.id === 'kiwi').map(layer).join('');
  $('#juice').hidden = !its.some(it => it.id === 'kiwi');
  const g = new Date(data.generatedAt), idle = (Date.now() - g) / 36e5, old = last ? Math.floor((Date.now() - ms(last)) / 864e5) : 0;
  $('#status').textContent = data.mode === 'seed' ? '설치 전에 미리 넣어 둔 시세예요. 설치하면 매일 새 시세로 바뀌어요.'
    : idle >= 24 ? `자동 수집이 ${idle < 48 ? '하루' : `${Math.floor(idle / 24)}일`} 넘게 멈춰 있어요. 다시 돌 때까지는 알림도 오지 않아요.`
    : old > 5 ? `시세가 ${old}일째 그대로예요. 자동 수집이 멈췄는지 확인해 주세요.`
    : `마지막 수집 ${g.getMonth() + 1}월 ${g.getDate()}일 ${g.getHours()}시 ${String(g.getMinutes()).padStart(2, '0')}분.${data.missed?.length ? ` ${josa(names(data.missed), '은', '는')} 새로 받지 못해 지난 값이에요.` : ''}`;
}

function renderDetail() {
  const it = data.items.find(x => x.id === cur);
  if (!it) return;
  const s = shown(it), year = s.span === 'year', kn = kindName(it, s), old = late(s), v = versus(ratio(s));
  const rows = (year ? [['올해 평균', s.price], ['작년 평균', s.y1]] : [[old ? day(s.date) : '지금', s.price], ['일주일 전', s.w1], ['한 달 전', s.m1], ['작년 이맘때', s.y1]]).filter(x => x[1]);
  const max = Math.max(...rows.map(x => x[1])), L = lead(it), m = move(L);
  const d = draft[it.id] ||= blank(it), cu = counted(main(it).unit);
  const idx = season(it)?.idx, ok = idx ? idx.map((x, i) => [x, i + 1]).filter(x => x[0]) : [];
  const mx = ok.length && ok.reduce((a, b) => b[0] > a[0] ? b : a), mn = ok.length && ok.reduce((a, b) => b[0] < a[0] ? b : a);
  detail.className = 'i-' + it.id;
  detail.innerHTML = `
  <div class="head"><h2>${esc(it.name)}${it.variety ? ` <span style="font-weight:400;font-size:16px">${esc(sort(it, s))}</span>` : ''}</h2><button class="x" id="close" aria-label="닫기">${cross(20)}</button>
    <p class="big">${won(s.price)}<small>${esc(s.unit)} ${kn}${several(it, s) ? `, ${several(it, s)}` : ''}</small></p><p class="rate">${stars(ratio(s), 24)}${m ? `<span>${kindName(it, L)} ${moving(m)}</span>` : ''}</p><p class="say">${(year || old ? [trend(s), v.say] : [v.say, trend(s)]).filter(Boolean).join('. ')}</p></div>
  <div class="body">
    <section><h3>${year ? '올해와 작년' : '지금과 그때'}</h3>
      ${both(it) ? `<div class="seg" style="margin-top:12px">${(main(it) === it.wholesale ? ['wholesale', 'retail'] : ['retail', 'wholesale']).map(k => `<button data-v="${k}" aria-pressed="${s === it[k]}">${kindName(it, it[k])}</button>`).join('')}</div>` : ''}
      <dl class="cmp">${rows.map(([n, x], i) => `<dt class="${i ? '' : 'now'}">${n}</dt><dd><i style="width:${(x / max * 66).toFixed(1)}%"></i><b>${won(x)}</b></dd>`).join('')}</dl>
      ${hints(it)}</section>
    <section class="calc"><h3>마트 가격 비교</h3>
      <div class="chips">${packs(it).map(([n, q]) => `<button data-q="${q}" aria-pressed="${+d.qty === q}">${n}</button>`).join('')}</div>
      <div class="fields"><label>마트 가격<span><input id="f-won" inputmode="numeric" autocomplete="off" value="${esc(d.won)}"><em>원</em></span></label>
        <label>양<span><input id="f-qty" inputmode="decimal" autocomplete="off" value="${esc(d.qty)}"><em>${cu}</em></span></label></div>
      <div class="res" id="res" aria-live="polite" aria-atomic="true"></div>
      <button class="save" id="save">이 가격 기록하기</button><div id="logs"></div></section>
    ${s.series?.length > 2 ? `<section><div class="row"><h3>최근 ${kn} 흐름</h3><output id="o-line"></output></div><svg class="plot" id="line" role="img" aria-label="${esc(it.name)} 최근 ${kn}. ${day(s.series[0][0])} ${won(s.series[0][1])}에서 ${day(s.series.at(-1)[0])} ${won(s.series.at(-1)[1])}"></svg>${s.series.length < 10 ? `<p class="few">아직 ${s.series.length}일 치예요. 조사하는 날마다 하나씩 늘어나요.</p>` : ''}</section>` : ''}
    ${ok.length ? `<section><h3>${mx[0] / mn[0] < 1.2 ? `${ok.length < 12 ? '자료가 있는 달끼리는' : '달마다'} 큰 차이가 없어요` : `${mx[1]}월이 가장 비싸고 ${mn[1]}월이 가장 싼 편이에요`}</h3>
      <div class="mon" id="mon">${idx.map((x, i) => `<button data-m="${i}" class="${i === new Date().getMonth() ? 'cur' : ''}${x ? '' : ' none'}" aria-label="${i + 1}월 ${x ? `평소의 ${(x / 100).toFixed(1)}배` : '자료 없음'}"><i style="height:${x ? (x / mx[0] * 100).toFixed(1) : 0}%"></i>${i + 1}</button>`).join('')}</div>
      <div class="row" style="margin-top:8px"><output id="o-mon"></output></div></section>` : ''}
    <section class="src"><p>${main(it) === it.auction ? `${it.variety ? '지금은 그린 키위의 정부 소매 조사가 쉬는 때라' : '정부 소매 조사에 없는 품목이라'} 도매시장 경매가를 보여 줘요. 마트 값은 보통 이보다 비싸요.` : s === it.wholesale ? '도매가는 도매시장 중도매인이 소상인에게 파는 값을 조사한 평균이에요. 마트 값은 보통 이보다 비싸요.' : '소매가는 전국 전통시장과 대형마트를 조사한 평균이에요. 식자재 마트 값과는 차이가 날 수 있어요.'}${main(it).note || it.note ? ' ' + esc(main(it).note || it.note) : ''}</p>
      ${s.from && s.from.unit !== s.unit ? `<p>${esc(s.from.unit)}에 ${won(s.from.price)}으로 ${s === it.auction ? '거래된' : '조사된'} 값을 ${esc(s.unit)}으로 환산했어요.${UNIT[it.id].head ? ` 가락시장에 가장 많이 들어오는 크기(${UNIT[it.id].from})로 계산해서 한 통은 ${UNIT[it.id].head < 1000 ? `${Math.round(UNIT[it.id].head)}g` : `${(UNIT[it.id].head / 1000).toFixed(1)}kg`}이에요.` : ''}</p>` : ''}
      <p>별은 작년 이맘때와 비교해 매겨요. 비슷하면 셋, 10% 넘게 싸면 넷, 25% 넘게 싸면 다섯이에요. 10% 넘게 비싸면 둘, 30% 넘게 비싸면 하나예요. 흐름은 최근 닷새 평균을 그 앞 닷새와 비교해요.</p>
      <p>자료: ${(main(it).sources || it.sources).map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>`).join(', ')}</p></section>
  </div>`;
  calc(); logs();
  if ($('#line')) line(s);
  if ($('#mon')) month(new Date().getMonth());
}

function hints(it) {
  const out = [], R = both(it) && it.retail, W = it.wholesale;
  if (R?.m1 && W?.m1) {
    const a = W.price / W.m1, b = R.price / R.m1;
    if (a >= 1.2 && a / b >= 1.25) out.push(`도매가는 한 달 새 ${a.toFixed(1)}배, 소매가는 ${b.toFixed(1)}배가 됐어요. 마트 값이 더 오를 수 있어요.`);
    else if (a <= .85 && b / a >= 1.2) out.push(`도매가는 한 달 새 ${pct(1 - a)}% 내렸어요. 마트 값도 더 내릴 수 있어요.`);
  }
  const k = rate(ratio(main(it))), m = move(lead(it));
  if (!out.length && k && m?.k) out.push(m.k === 'up'
    ? (k > 3 ? '작년보다 싼데 오르는 중이에요. 더 오르기 전에 사 두는 편이 나아요.' : k < 3 ? '비싼데 더 오르는 중이에요. 꼭 쓸 만큼은 미루지 않는 편이 나아요.' : '작년과 비슷하지만 오르는 중이에요.')
    : (k > 3 ? '작년보다 싸고 요즘은 내리는 중이에요. 서두르지 않아도 돼요.' : k < 3 ? '비싸지만 내리는 중이에요. 급하지 않으면 며칠 기다려 볼 만해요.' : '작년과 비슷하고 내리는 중이에요.'));
  if (it.id === 'lettuce') {
    const o = data.items.find(x => x.id === 'iceberg'), a = ratio(main(it)), b = ratio(o && main(o));
    if (a >= 1.3 && b && b < a - .1) out.push(`대신 쓸 <a href="#iceberg">양상추</a>는 ${b >= 1.1 ? `작년의 ${b.toFixed(1)}배로 덜 올랐어요` : versus(b).say}.`);
  }
  return out.map(t => `<p class="hint">${t}</p>`).join('');
}

/* 마트 가격을 공식 시세 단위로 바꿔 비교한다 */
function read(it) {
  const d = draft[it.id], w = Number(String(d.won).replace(/[^\d.]/g, '')), q = Number(String(d.qty).replace(',', '.').replace(/[^\d.]/g, '')), s = main(it);
  if (!(w > 0 && q > 0)) return null;
  return { w, q, per: w / (s.kind === 'ea' ? q / s.base : q * 1000 / s.base) }; // 보여 주는 단위 하나의 값
}
function calc() {
  const it = data.items.find(x => x.id === cur), s = main(it), c = read(it), box = $('#res');
  $('#save').hidden = !c;
  if (!c) { box.innerHTML = `<p>마트 가격표의 가격과 양을 넣으면 ${s === it.auction ? '경매가와' : s === it.wholesale ? '도매가와' : '소매 평균과'} 비교해 드려요.</p>`; return; }
  const r = c.per / s.price, a = [];
  a.push(`${esc(s.unit)}에 ${won(c.per)}꼴이에요.`);
  let b;
  if (s === it.auction) { b = `${sort(it)} 경매가의 ${r.toFixed(1)}배예요`.trim(); }
  else {
    const than = (o, x, t) => { const n = o === it.wholesale ? '도매가' : `${sort(it)} 소매 평균`.trim(); return pct(x - 1) < 3 ? `${josa(n, '과', '와')} 비슷해요` : `${n}보다${t} ${pct(x - 1)}% ${x < 1 ? '싸요' : '비싸요'}`; };
    b = than(s, r, '');
    const o = both(it) && (s === it.wholesale ? it.retail : it.wholesale);
    if (o?.g && s.g) a.push(than(o, c.per / s.g / (o.price / o.g), '는') + '.');
  }
  const p = (log[it.id] || []).find(x => logPer(it, x));
  if (p) { const g = c.per / logPer(it, p) - 1; a.push(pct(g) < 1 ? `지난번(${day(p.d)})과 같아요.` : `지난번(${day(p.d)})보다 ${pct(g)}% ${g < 0 ? '싸요' : '비싸요'}.`); }
  box.innerHTML = `<b>${b}</b><p>${a.join(' ')}</p>`;
}
function logs() {
  const it = data.items.find(x => x.id === cur), L = log[it.id] || [], u = main(it).unit;
  $('#logs').innerHTML = (L.length ? `<ul class="log">${L.slice(0, 8).map((x, i) => `<li><span>${day(x.d)}</span><div><b>${won(x.w)}</b> ${esc(x.q)}${wrote(it, x)}<br><span>${logPer(it, x) ? `${esc(u)}에 ${won(logPer(it, x))}` : `${esc(x.u || '10개')}에 ${won(x.per)}`}</span></div><button data-del="${i}" aria-label="${day(x.d)} 기록 지우기">${cross(14)}</button></li>`).join('')}</ul>` : '')
    + (gone?.id === it.id ? '<div class="chips" style="margin-top:10px"><button id="undo">지운 기록 되돌리기</button></div>' : '');
}

/* 최근 흐름: 선 하나, 손가락으로 짚으면 그날 값 */
function line(s) {
  const svg = $('#line'), out = $('#o-line'), P = s.series;
  const draw = () => {
    const w = svg.clientWidth, h = 170, l = 2, r = 10, t = 14, b = 26; if (!w) return;
    const v = P.map(p => p[1]), lo = Math.min(...v), hi = Math.max(...v), pad = (hi - lo) * .12 || hi * .1, y0 = lo - pad, y1 = hi + pad;
    const t0 = ms(P[0][0]), t1 = ms(P.at(-1)[0]), X = i => l + (ms(P[i][0]) - t0) / (t1 - t0 || 1) * (w - l - r), Y = n => t + (y1 - n) / (y1 - y0) * (h - t - b);
    const at = i => { out.textContent = `${day(P[i][0])} ${won(P[i][1])}`; svg.querySelector('.c').setAttribute('transform', `translate(${X(i)},${Y(P[i][1])})`); svg.querySelector('.v').setAttribute('d', `M${X(i)} ${t - 6}V${h - b}`); };
    svg.innerHTML = `<g stroke="var(--line)" stroke-width="1"><path d="M0 ${Y(hi)}H${w}M0 ${Y(lo)}H${w}"/></g><path class="v" stroke="var(--soft)" stroke-width="1"/>
      <path d="M${P.map((p, i) => `${X(i).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('L')}" fill="none" stroke="var(--mark)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>${P.length < 10 ? P.map((p, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="4" fill="var(--mark)"/>`).join('') : ''}
      <circle class="c" r="6" fill="var(--mark)" stroke="var(--bg)" stroke-width="2.5"/>
      <g stroke="var(--bg)" stroke-width="4" paint-order="stroke"><text x="2" y="${Y(hi) - 5}">${won(hi)}</text><text x="2" y="${Y(lo) + 15}">${won(lo)}</text></g>
      <text x="0" y="${h - 4}">${day(P[0][0])}</text><text x="${w}" y="${h - 4}" text-anchor="end">${day(P.at(-1)[0])}</text>`;
    at(P.length - 1);
    svg.onpointermove = svg.onpointerdown = e => { const x = e.clientX - svg.getBoundingClientRect().left; let k = 0; P.forEach((_, i) => { if (Math.abs(X(i) - x) < Math.abs(X(k) - x)) k = i; }); at(k); };
    svg.onpointerleave = e => { if (e.pointerType === 'mouse') at(P.length - 1); }; // 손가락으로 짚은 날은 떼어도 남긴다
  };
  draw(); line.ro?.disconnect(); line.ro = new ResizeObserver(draw); line.ro.observe(svg);
}
function month(i) {
  const it = data.items.find(x => x.id === cur), x = season(it).idx[i], w = x && (x >= 95 && x <= 105 ? '평소 수준이에요' : `평소보다 ${pct(x / 100 - 1)}% ${x > 100 ? '비싼 달이에요' : '싼 달이에요'}`);
  $('#o-mon').textContent = `${i + 1}월은 ${x ? w : '자료가 없는 달이에요'}. (${season(it).label})`;
  detail.querySelectorAll('#mon button').forEach((b, k) => b.setAttribute('aria-pressed', k === i));
}

function route(user) {
  if (!data) return;
  const id = location.hash.slice(1), hit = data.items.some(x => x.id === id && main(x)?.price);
  const was = cur;
  cur = hit ? id : wide.matches ? (cur || data.items.map(x => [x.id, ratio(main(x))]).sort((a, b) => b[1] - a[1])[0][0]) : null;
  if (cur !== was) gone = null;
  detail.hidden = !cur;
  const over = !!cur && !wide.matches;
  if (over && !was) homeY = scrollY;
  home.inert = over; document.documentElement.style.overflow = over ? 'hidden' : '';
  if (cur) { renderDetail(); if (cur !== was) detail.scrollTop = 0; if (over && user) detail.focus({ preventScroll: true }); }
  document.querySelectorAll('.layer').forEach(a => a.toggleAttribute('aria-current', false) || (a.hash === '#' + cur && a.setAttribute('aria-current', 'true')));
  if (!over && was && user) { scrollTo(0, homeY); document.querySelector(`.layer[href="#${was}"]`)?.focus({ preventScroll: true }); }
}
const render = () => { renderHome(); route(false); };

detail.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const it = data.items.find(x => x.id === cur);
  if (b.id === 'close') { location.hash = ''; }
  else if (b.dataset.v) { view[cur] = b.dataset.v; const y = detail.scrollTop; renderDetail(); detail.scrollTop = y; detail.querySelector(`[data-v="${view[cur]}"]`).focus({ preventScroll: true }); }
  else if (b.dataset.q) { draft[cur].qty = $('#f-qty').value = b.dataset.q; press(); calc(); if (!draft[cur].won) $('#f-won').focus(); }
  else if (b.dataset.m) month(+b.dataset.m);
  else if (b.id === 'save') {
    const c = read(it); if (!c) return;
    (log[cur] ||= []).unshift({ d: today(), w: c.w, q: c.q, per: Math.round(c.per), u: main(it).unit });
    const ok = store.set('vp.log.v1', log); draft[cur] = blank(it); gone = null;
    $('#f-won').value = ''; $('#f-qty').value = draft[cur].qty; press(); logs(); calc();
    $('#res').innerHTML = `<b>${ok ? '기록했어요' : '이번에만 보여요'}</b><p>${ok ? '다음에 가격을 넣으면 이번 값과도 비교해 드려요. 기록은 이 기기에만 남아요.' : '이 브라우저가 저장을 막아 두어서, 닫으면 기록이 사라져요.'}</p>`;
  }
  else if (b.dataset.del) { gone = { id: cur, i: +b.dataset.del, x: log[cur].splice(+b.dataset.del, 1)[0] }; store.set('vp.log.v1', log); logs(); calc(); }
  else if (b.id === 'undo') { log[cur].splice(gone.i, 0, gone.x); gone = null; store.set('vp.log.v1', log); logs(); calc(); }
});
const press = () => detail.querySelectorAll('[data-q]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.q === +draft[cur].qty));
detail.addEventListener('input', e => {
  if (e.target.id === 'f-won') { const n = e.target.value.replace(/\D/g, ''); e.target.value = n ? Number(n).toLocaleString('ko-KR') : ''; draft[cur].won = e.target.value; }
  if (e.target.id === 'f-qty') { draft[cur].qty = e.target.value; press(); }
  calc();
});
addEventListener('keydown', e => { if (e.key === 'Escape' && cur && !wide.matches) location.hash = ''; });
addEventListener('hashchange', () => route(true));
wide.addEventListener('change', () => route(false));

async function load() {
  lastFetch = Date.now();
  try {
    const r = await fetch('data.json', { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    if (!data || d.generatedAt !== data.generatedAt) { data = present(d); store.set('vp.data.v1', d); render(); }
  } catch {
    const old = store.get('vp.data.v1', null); if (!data && old) { data = present(old); render(); }
    if (!data) { $('#asof').textContent = ''; $('#finding').textContent = '시세를 불러오지 못했어요'; $('#tip').textContent = '인터넷 연결을 확인하고 다시 열어 주세요.'; }
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastFetch > 6e5) load(); });

const start = d => { if (d?.view) { view = d.view; draft = d.draft || {}; } load(); };
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ view, draft }));
hot?.ready ? hot.ready(start) : start(hot?.data);

/* ---------- 시세 알림 ----------
   '알림 받기'를 누르면 이 폰의 알림 주소를 수집기만 열 수 있게 잠가서 맡긴다(push.json의 mails). 수집기가 찾아가 확인 알림을 보내면 등록이 끝난다 */
const bell = $('#bell'), app = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
let post = null, sub = null, ring = '', sentAt = 0, at = ''; // at: 등록이 어디까지 갔는지. 실패하면 화면에 적는다
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const raw = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const bytes = t => new TextEncoder().encode(t), join = (...a) => new Uint8Array(a.flatMap(x => [...new Uint8Array(x)]));
const idOf = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(t)))].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
async function seal(o) { // scripts/alert.mjs의 unseal과 짝
  const C = crypto.subtle, P = { name: 'ECDH', namedCurve: 'P-256' }, box = raw(post.box), me = await C.generateKey(P, true, ['deriveBits']), eph = await C.exportKey('raw', me.publicKey);
  const both = await C.deriveBits({ name: 'ECDH', public: await C.importKey('raw', box, P, false, []) }, me.privateKey, 256), iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await C.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: join(eph, box), info: bytes('sallaemallae phone') }, await C.importKey('raw', both, 'HKDF', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  return b64(join(eph, iv, await C.encrypt({ name: 'AES-GCM', iv }, k, bytes(JSON.stringify(o)))));
}
function paint(s) {
  ring = s; const w = post ? names(post.watch) : '';
  const [t, p, b, off] = {
    ask: ['시세가 크게 움직이면 알려 드릴까요?', `${josa(w, '을', '를')} 지켜보다가 급하게 오르내리거나 연달아 움직이면 알려 드려요.`, '알림 받기'],
    wait: ['거의 다 됐어요', '확인 알림이 오면 등록이 끝난 거예요. 보통 한 시간 안에 오고, 늦으면 몇 시간 걸려요.'],
    on: ['알림이 켜져 있어요', `${w} 시세가 크게 움직이면 알려 드려요.`, '알림 끄기', true],
    no: ['알림이 막혀 있어요', app ? '아이폰 설정의 알림에서 살래말래를 찾아 켜 주세요.' : '이 브라우저의 설정에서 알림을 허용해 주세요.'],
    fail: ['등록하지 못했어요', `인터넷 연결을 확인하고 다시 해 주세요. (${at}에서 멈춤)`, '다시 하기'],
    old: ['알림을 받으려면 iOS 16.4 이상이 필요해요', '아이폰 설정에서 iOS를 업데이트하면 여기에 버튼이 생겨요.'],
  }[s];
  bell.innerHTML = `<div><b>${esc(t)}</b><p>${esc(p)}</p></div>${b ? `<button${off ? ' class="off"' : ''}>${b}</button>` : ''}`;
  bell.hidden = false;
}
const within = (t, p) => Promise.race([p, new Promise((_, no) => setTimeout(no, t, new Error('시간 초과')))]);
async function enroll() { // 이 폰의 알림 주소를 마련하고, 아직 등록되지 않았으면 맡긴다
  at = '앱 준비'; const reg = await within(1e4, navigator.serviceWorker.ready), key = raw(post.key);
  at = '알림 주소'; sub = await reg.pushManager.getSubscription();
  if (sub?.options?.applicationServerKey && b64(sub.options.applicationServerKey) !== post.key) { await sub.unsubscribe(); sub = null; } // 보내는 쪽 열쇠가 바뀌었으면 새로 받는다
  sub ||= await within(2e4, reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
  if (post.on.includes(await idOf(sub.endpoint))) return paint('on');
  if (Date.now() - sentAt > 6e5) {
    at = '전달'; const j = sub.toJSON(), body = await seal({ e: j.endpoint, p: j.keys.p256dh, a: j.keys.auth });
    await Promise.any((post.mails || [post.mail]).map(async u => { // 여러 곳에 함께 맡긴다. 한 곳이라도 받은 글을 그대로 돌려줘야 맡긴 것으로 친다
      const r = await fetch(u, { method: 'POST', body, signal: AbortSignal.timeout(15000) }); if (!r.ok || (await r.json()).message !== body) throw new Error(r.status);
    }));
    sentAt = Date.now();
  }
  paint('wait');
}
async function checkBell() { // 앱을 열 때마다 등록이 살아 있는지 보고, 빠졌으면 알아서 다시 맡긴다
  try { const r = await fetch('push.json', { cache: 'no-store' }); if (!r.ok) return; post = await r.json(); } catch { return; }
  if (!('PushManager' in window && 'Notification' in window && navigator.serviceWorker)) { if (app) paint('old'); return; } // 사파리 탭에서는 홈 화면에 추가하라는 안내가 대신 나온다
  if (Notification.permission === 'denied') return paint('no');
  if (Notification.permission !== 'granted' || !store.get('vp.bell', false)) return paint('ask');
  await enroll().catch(() => paint('fail'));
}
bell.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  b.disabled = true;
  try {
    if (ring === 'on') { store.set('vp.bell', false); await sub?.unsubscribe(); sub = null; return paint('ask'); }
    const p = await Notification.requestPermission(); if (p !== 'granted') return paint(p === 'denied' ? 'no' : 'ask');
    store.set('vp.bell', true); sentAt = 0; await enroll();
  } catch { paint('fail'); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && post && ring !== 'on') checkBell(); });
setInterval(() => { if (!document.hidden && ring === 'wait') checkBell(); }, 6e4); // 등록을 기다리는 동안에는 일 분마다 확인한다
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.open) location.hash = e.data.open; });

const site = location.hostname.endsWith('.github.io');
if (site && !app) $('#install').hidden = false;
if (site || location.hostname === 'localhost') try { navigator.serviceWorker?.register('sw.js').catch(() => {}); } catch { /* 저장 없이도 열린다 */ }
checkBell();
}
