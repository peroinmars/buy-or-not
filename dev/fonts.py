"""앱에 나오는 글자만 남긴 글꼴을 만든다. 화면 문구를 바꾼 뒤에는 꼭 다시 돌린다(npm run fonts).
원본은 나눔스퀘어라운드(OFL)이고, 고친 글꼴이라 이름을 바꿔 담는다."""
import pathlib, subprocess, sys
from fontTools.ttLib import TTFont

here = pathlib.Path(__file__).resolve().parent; app = here.parent / 'public'; src = here / 'node_modules/@kfonts/nanum-square-round'
seen = ''.join(p.read_text(encoding='utf-8') for p in (app / 'app.js', app / 'index.html', app / 'data.json', here.parent / 'scripts/collect.mjs', here / 'chars.txt'))
chars = ''.join(sorted({c for c in seen if '가' <= c <= '힣' or 0x20 <= ord(c) < 0x7f or c in '‘’“”·…₩±×%'}))
(here / 'chars.txt').write_text(chars, encoding='utf-8')  # 한 번 쓴 글자는 계속 남긴다
for name, weight in (('r', 'R'), ('eb', 'EB')):
    out = app / f'fonts/nsr-{name}.woff2'
    subprocess.run([sys.executable, '-m', 'fontTools.subset', str(src / f'NanumSquareRound{weight}.woff2'), f'--text-file={here / "chars.txt"}', '--flavor=woff2', f'--output-file={out}', '--layout-features=*', '--no-hinting'], check=True)
    font = TTFont(out, recalcTimestamp=False)  # 글자가 그대로면 파일도 그대로 나오게 한다
    for r in list(font['name'].names):
        if r.nameID in (1, 3, 4, 16): font['name'].setName('NSR App Subset', r.nameID, r.platformID, r.platEncID, r.langID)
        if r.nameID == 6: font['name'].setName('NSRAppSubset-' + weight, 6, r.platformID, r.platEncID, r.langID)
        if r.nameID == 7: font['name'].names.remove(r)
    font.flavor = 'woff2'; font.save(out)
    print(out.name, len(chars), '글자, 빠진 글자:', ''.join(sorted(set(chars) - set(map(chr, TTFont(out).getBestCmap())))) or '없음')
