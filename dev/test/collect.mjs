// 수집 프로그램: 가짜 공공데이터포털(mock.mjs)로 상황을 바꿔 가며 돌려 본다. 진짜 인증키도 인터넷도 쓰지 않는다
import { execFileSync, spawn, spawnSync } from 'node:child_process'; import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { fileURLToPath } from 'node:url';
import { ok, finish } from './browser.mjs';
const here = f => fileURLToPath(new URL(f, import.meta.url)), wait = t => new Promise(r => setTimeout(r, t)); let port = 8300;
async function world(mode, { fresh = false } = {}) { // 저장소를 흉내 낸 임시 폴더. fresh: 모아 둔 경매 자료 없이 처음부터
  const dir = mkdtempSync(tmpdir() + '/collect-'), at = ++port; let server;
  cpSync(here('../../scripts'), dir + '/scripts', { recursive: true }); mkdirSync(dir + '/public'); mkdirSync(dir + '/cache'); cpSync(here('data.json'), dir + '/public/data.json'); if (!fresh) cpSync(here('auction.json'), dir + '/cache/auction.json');
  const turn = async m => { server?.kill(); server = spawn(process.execPath, [here('mock.mjs')], { env: { ...process.env, MODE: m, PORT: String(at) }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => server.stdout.once('data', r)); }; await turn(mode);
  const data = () => JSON.parse(readFileSync(dir + '/public/data.json', 'utf8'));
  return { dir, turn, data, item: id => data().items.find(x => x.id === id), end: () => { server.kill(); rmSync(dir, { recursive: true, force: true }); },
    run(now, key = 'good+key/==') { const r = spawnSync(process.execPath, ['scripts/collect.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, API_BASE: `http://localhost:${at}/B552845`, DATA_GO_KR_KEY: key, NOW: now, RETRY_WAIT: '20,20', NTFY: 'http://localhost:9', GITHUB_REPOSITORY: 'peroinmars/buy-or-not' } }); return { code: r.status, log: r.stdout + r.stderr, ...data() }; } };
}
const MON = '2026-12-28T18:20:00+09:00'; let w, r;
// 1. 품목별로 못 받는 경우
w = await world('ok', { fresh: true }); r = w.run(MON); ok('모두 받음', r.code === 0 && !r.missed.length && r.items.length === 5 && w.item('lettuce').retail.price === 2105 && w.item('lettuce').wholesale.price === 61000, `못 받음 ${JSON.stringify(r.missed)}`);
ok('쉼표가 든 값', w.item('tomato').retail.price === 4250); w.end();
w = await world('gold', { fresh: true }); r = w.run(MON); ok('그린 키위 소매 조사가 쉬면 경매가', !w.item('kiwi').retail && w.item('kiwi').auction?.price > 1000, `${w.item('kiwi').variety} ${w.item('kiwi').auction?.price}원`); w.end();
w = await world('green', { fresh: true }); r = w.run(MON); ok('그린 키위 소매가 있으면 소매가', w.item('kiwi').retail?.price === 11800, `${w.item('kiwi').retail?.variety} ${w.item('kiwi').retail?.date}`); w.end();
w = await world('nolettuce'); r = w.run(MON); ok('한 품목이 목록에서 빠져도 나머지는 받음', r.code === 0 && w.item('tomato').wholesale.date === '2026-12-28' && w.item('lettuce').wholesale.price === 65425, JSON.stringify(r.missed)); w.end();
w = await world('ok'); const was = JSON.stringify(w.data()); r = w.run(MON, 'wrong'); ok('인증키가 틀려도 지난 시세를 지키고, 기록에 키를 남기지 않음', JSON.stringify(w.item('lettuce').wholesale) === JSON.stringify(JSON.parse(was).items.find(x => x.id === 'lettuce').wholesale) && !/wrong/.test(r.log)); w.end();
// 2. 빠진 조사일 채우기
w = await world('daily'); r = w.run(MON); const s = w.item('lettuce').wholesale.series; ok('일별 자료로 채움', s.length >= 40 && s.at(-1)[0] === '2026-12-28' && s.at(-1)[1] === 61000 && s.every((x, i) => !i || x[0] > s[i - 1][0]), `점 ${s.length}개`); w.end();
w = await world('dayoff'); const n0 = w.item('lettuce').wholesale.series.length; r = w.run(MON); ok('평균이 발표값과 다르면 쓰지 않음', w.item('lettuce').wholesale.series.length <= n0 + 1, `점 ${n0} → ${w.item('lettuce').wholesale.series.length}`); w.end();
// 3. 매시간 돌 때: 같은 값이면 쓰지 않고, 잠깐 끊기면 화면에 알리지 않고, 하루 가까이 끊기면 하루 한 번만 실패로 남긴다
w = await world('daily'); w.run('2026-12-28T16:17:00+09:00'); let g = w.data().generatedAt; w.run('2026-12-28T17:17:00+09:00'); ok('한 시간 뒤 같은 값이면 그대로 둠', w.data().generatedAt === g, g);
w.run('2026-12-28T22:40:00+09:00'); ok('여섯 시간이 지나면 살아 있다고 적음', w.data().generatedAt !== g, w.data().generatedAt);
await w.turn('down'); r = w.run('2026-12-28T23:17:00+09:00'); ok('잠깐 끊긴 것은 조용히', r.code === 0 && !r.missed.length);
const codes = ['2026-12-29T07:17:00+09:00', '2026-12-29T19:17:00+09:00', '2026-12-29T20:17:00+09:00', '2026-12-30T08:17:00+09:00'].map(t => w.run(t).code); ok('스무 시간 넘게 끊기면 하루 한 번만 실패(메일)', codes.join('') === '0101', codes.join(' ')); ok('그동안 지난 시세를 지킴', w.data().generatedAt === '2026-12-28T22:40:00+09:00' && w.item('iceberg').auction.price > 1000);
await w.turn('daily'); r = w.run('2026-12-30T09:17:00+09:00'); ok('다시 이어지면 지움', r.code === 0 && !r.missed.length); w.end();
w = await world('daily'); w.run('2026-12-28T16:17:00+09:00'); await w.turn('denied'); r = w.run('2026-12-29T16:17:00+09:00'); ok('경매만 막히면 그것만 알리고 실패로 남기지 않음', r.code === 0 && w.item('lettuce').wholesale.date === '2026-12-28', JSON.stringify(r.missed)); w.end();
// 4. 기록에 인증키가 남지 않음
w = await world('ok'); r = w.run(MON); ok('기록에 인증키 없음', !r.log.includes('good+key') && !r.log.includes('good%2Bkey')); w.end();
finish();
