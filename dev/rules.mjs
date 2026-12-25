// 알림 기준(scripts/alert.mjs의 RULES)을 지난 1년 시세에 대 본다. 기준을 바꾸면 먼저 여기서 몇 번이나 울리는지, 소매가가 정말 따라 움직였는지 본다.
// year.json: 2025-10-20 ~ 2026-12-24. 도매와 소매는 [조사일, 평균가, 조사한 곳 수, 올라온 때], 양상추는 [경매일, 1kg 평균가]
import { readFileSync } from 'node:fs'; import { RULES, replay, words } from '../scripts/alert.mjs';
const Y = JSON.parse(readFileSync(new URL('year.json', import.meta.url))), SINCE = '2025-12-25', NEAR = 5, MOVE = .05, UNIT = { lettuce: '4kg', tomato: '5kg' }, NAME = { lettuce: '청상추', tomato: '토마토', iceberg: '양상추' };
let hit = 0, all = 0;
for (const [id, r] of Object.entries(RULES)) {
  const s = (id === 'iceberg' ? Y.iceberg : Y[id].wholesale).map(x => x.slice(0, 2)), list = replay(s, r).filter(x => x.date >= SINCE), retail = Y[id].retail?.map(x => x.slice(0, 2));
  console.log(`\n${NAME[id]} ${JSON.stringify(r)}\n  1년에 ${list.length}번 (오름 ${list.filter(x => x.g > 0).length}, 내림 ${list.filter(x => x.g < 0).length})`);
  for (const h of list) {
    let after = '';
    if (retail) { // 그 뒤 다섯 번의 조사 안에 소매가가 같은 쪽으로 5% 넘게 움직였나
      const i = retail.findIndex(x => x[0] === h.date), next = i < 0 ? [] : retail.slice(i + 1, i + 1 + NEAR);
      if (next.length === NEAR) { const g = next.map(x => (x[1] / retail[i][1] - 1) * Math.sign(h.g)), t = g.findIndex(x => x >= MOVE); all++; if (t >= 0) hit++; after = t >= 0 ? ` → 소매가도 ${t + 1}번째 조사에서 따라 움직임` : ' → 소매가는 그대로'; }
    }
    console.log('  ', h.date, words(NAME[id], r, h, r.unit || UNIT[id])[0] + after);
  }
}
console.log(`\n청상추와 토마토: ${all}번 가운데 ${hit}번은 다섯 번의 조사 안에 소매가도 ${MOVE * 100}% 넘게 따라 움직였다`);
