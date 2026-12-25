// 화면: 고정된 시세(data.json, 2026년 12월 26일 0시에 받은 진짜 자료)로 앱을 열어 별점, 단위, 계산기, 기록, 오프라인, 좁은 화면을 본다
import { fileURLToPath } from 'node:url'; import { serve, APP } from '../serve.mjs'; import { browser, PHONE, ok, finish, shot } from './browser.mjs';
const base = 'http://localhost:8123/', web = await serve(8123, APP, { '/data.json': fileURLToPath(new URL('data.json', import.meta.url)) });
const b = await browser(), c = await b.newContext(PHONE), p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.clock.setFixedTime('2026-12-26T09:00:00+09:00');
const t = s => p.locator(s).innerText();
await p.goto(base, { waitUntil: 'networkidle' });
ok('다섯 품목', await p.locator('.layer').count() === 5);
ok('제목', (await t('#finding')).replace(/\s+/g, ' ') === '청상추가 작년의 3.5배예요');
{ const got = await p.$$eval('.layer', L => L.map(l => [l.querySelector('.nm').firstChild.textContent, l.querySelector('.stars').getAttribute('aria-label').match(/중 (\d)/)[1], l.querySelector('.tr').innerText.replace('\n', ' / ')].join(' ')));
  console.log('     ', got.join(' | ')); ok('별점', got.map(x => x.split(' ')[1]).join('') === '11454'); }
{ const got = (await p.$$eval('.layer .pr', L => L.map(x => x.innerText.replace(/\s+/g, ' ')))).join(', '); ok('가격과 단위', got === '65,425원/4kg, 11,305원/6통, 17,140원/5kg, 1,147원/1통, 2,548원/1kg', got); } // 1kg에 2,261원, 860원인 양상추와 적채를 통으로, 5kg들이 도매가는 그대로
await p.tap('.layer.i-lettuce'); await p.waitForTimeout(100);
ok('상세 열림', await p.locator('#detail').isVisible() && (await t('.big')).includes('65,425원') && (await t('.big')).includes('4kg 도매가'));
ok('뒤 화면 잠김', await p.evaluate(() => document.querySelector('#home').inert));
await p.tap('[data-v=retail]'); ok('소매 전환', (await t('.big')).includes('78,120원') && (await t('.big')).includes('4kg 소매가'));
await p.tap('[data-v=wholesale]'); ok('늘 사는 양이 미리 채워짐', await p.inputValue('#f-qty') === '4');
await p.fill('#f-won', '32000'); await p.tap('[data-q="2"]');
// 32,000원/2kg = 100g 1,600원 → 소매 1,953원 대비 -18%, 도매 65,425/40=1,635.6원 대비 -2%
ok('계산 ' + (await t('#res')).replace(/\n/g, ' / '), /소매 평균보다는 18% 싸요/.test(await t('#res')) && /4kg에 64,000원꼴/.test(await t('#res')) && /도매가와 비슷/.test(await t('#res')));
await p.tap('#save'); ok('기록됨', (await t('#logs')).includes('32,000원') && await p.inputValue('#f-won') === '' && await p.inputValue('#f-qty') === '4');
await p.fill('#f-won', '36000'); await p.fill('#f-qty', '2'); ok('지난번과 비교', /지난번\(.+\)보다 13% 비싸요/.test(await t('#res')));
await p.fill('#f-qty', '0'); ok('0 입력 안내', /넣으면/.test(await t('#res')) && !(await p.locator('#save').isVisible()));
await p.tap('[data-del="0"]'); ok('지움', !(await t('#logs')).includes('32,000원')); await p.tap('#undo'); ok('되돌림', (await t('#logs')).includes('32,000원'));
await p.locator('#mon button').nth(8).tap(); ok('9월 ' + await t('#o-mon'), /9월은 평소보다 79% 비싼 달/.test(await t('#o-mon')));
await p.tap('[data-v=retail]'); await p.locator('#line').scrollIntoViewIfNeeded(); const box = await p.locator('#line').boundingBox(); await p.touchscreen.tap(box.x + 3, box.y + 60); ok('선 짚기 ' + await t('#o-line'), (await t('#o-line')).startsWith('10월 26일 38,880원'));
await p.tap('.hint a[href="#iceberg"]'); await p.waitForTimeout(80); ok('양상추로 이동', (await t('.head h2')) === '양상추');
await p.fill('#f-won', '3,500'); await p.tap('[data-q="1"]'); ok('통 계산 ' + (await t('#res')).replace(/\n/g, ' / '), /경매가의 1\.9배예요/.test(await t('#res')) && /6통에 21,000원꼴/.test(await t('#res')));
await p.goBack(); await p.waitForTimeout(80); ok('뒤로 가기', (await t('.head h2')) === '청상추');
await p.tap('#close'); await p.waitForTimeout(80); ok('닫힘', !(await p.locator('#detail').isVisible()) && !(await p.evaluate(() => document.querySelector('#home').inert)));
await p.reload({ waitUntil: 'networkidle' }); await p.tap('.layer.i-lettuce'); ok('다시 열어도 기록 유지', (await t('#logs')).includes('32,000원')); await p.tap('#close');
await p.waitForTimeout(80); await p.tap('.layer.i-kiwi'); await p.waitForTimeout(80); ok('키위 ' + await t('.say'), (await t('.say')).startsWith('작년보다 22% 싸요') && await p.locator('#line').count() === 1); await p.tap('#close');
for (const [id, won, qty, want] of [['lettuce', 69000, 4, /^도매가보다 5% 비싸요[^]*소매 평균보다는 12% 싸요/], ['iceberg', 15000, 6, /^경매가의 1\.3배예요[^]*6통에 15,000원꼴/], ['tomato', 18000, 5, /^도매가보다 5% 비싸요[^]*소매 평균보다는 16% 싸요/], ['cabbage', 3000, 1, /^경매가의 2\.6배예요[^]*1통에 3,000원꼴/], ['kiwi', 4500, 1, /^그린 경매가의 1\.8배예요[^]*1kg에 4,500원꼴/]]) {
  await p.waitForTimeout(80); await p.tap('.layer.i-' + id); await p.waitForTimeout(80); await p.fill('#f-won', String(won)); await p.tap(`[data-q="${qty}"]`); const got = await t('#res'); ok(`${id} ${won}원 ${qty}`, want.test(got), got.replace(/\n+/g, ' ')); await p.tap('#close');
}
await p.waitForTimeout(80); await shot(p, 'home', { fullPage: true });
await p.waitForTimeout(500); await c.setOffline(true); await p.reload(); await p.waitForTimeout(400); ok('오프라인에서 열림', await p.locator('.layer').count() === 5); await c.setOffline(false);
for (const w of [320, 360, 430]) { await p.setViewportSize({ width: w, height: 800 }); for (const id of ['', 'lettuce', 'cabbage', 'kiwi']) { await p.evaluate(h => { location.hash = h; }, id); await p.waitForTimeout(60); const o = await p.evaluate(() => [document.documentElement.scrollWidth - innerWidth, (() => { const d = document.querySelector('#detail'); return d.hidden ? 0 : d.scrollWidth - d.clientWidth; })()]); if (o.some(x => x > 0)) ok(`${w}px ${id} 넘침 ${o}`, false); } }
ok('화면 오류 없음', !errs.length, errs.join());
finish(); await b.close(); web.close();
