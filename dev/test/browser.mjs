// 시험에 쓰는 크롬. 다른 곳에 있으면 CHROME=/경로 로 알려 준다
import { chromium } from 'playwright-core'; import { mkdirSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const args = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
export const browser = () => (process.env.CHROME ? chromium.launch({ executablePath: process.env.CHROME, args }) : chromium.launch({ channel: 'chrome', args }).catch(() => chromium.launch({ args })))
  .catch(e => { console.error('크롬을 열지 못했어요. 크롬을 깔거나 npx playwright-core install chromium 을 한 번 실행하세요.\n' + e.message.split('\n')[0]); process.exit(1); });
export const PHONE = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' };
const dir = fileURLToPath(new URL('../shots/', import.meta.url)); mkdirSync(dir, { recursive: true });
export const shot = (page, name, o = {}) => page.screenshot({ path: `${dir}${name}.png`, ...o }); // 눈으로 볼 화면은 dev/shots에 남는다
let bad = 0;
export const ok = (name, pass, more = '') => { console.log((pass ? 'ok   ' : 'FAIL ') + name, more); if (!pass) bad++; };
export const finish = () => { console.log(bad ? `\n${bad}개 실패` : '\n모두 통과'); process.exitCode = bad ? 1 : 0; };
