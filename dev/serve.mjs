// 앱을 내 컴퓨터에서 열어 본다: node serve.mjs [포트]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const TYPE = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', woff2: 'font/woff2', png: 'image/png', webmanifest: 'application/manifest+json' };
export const APP = fileURLToPath(new URL('../public/', import.meta.url));
export const serve = (port, root = APP, swap = {}) => new Promise(done => { // swap: 다른 파일로 바꿔 내줄 주소
  const s = http.createServer((q, r) => {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    const f = swap[p] || path.join(root, p);
    if (!(swap[p] || f.startsWith(root)) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'content-type': TYPE[f.split('.').pop()] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r);
  }).listen(port, () => done(s));
});
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) { const port = +process.argv[2] || 8123; await serve(port); console.log(`http://localhost:${port}/ 에서 열려요. 끝내려면 Ctrl+C`); }
