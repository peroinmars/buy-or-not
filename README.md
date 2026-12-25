# 살래말래 (Buy or Not)

샌드위치와 키위주스에 들어가는 청상추, 양상추, 토마토, 적채, 키위의 시세를 보는 웹앱입니다.

- `public/`: 앱 화면. GitHub Pages로 열립니다.
- `public/data.json`: 화면이 읽는 시세. 매시간 확인해서 달라졌을 때 새로 씁니다.
- `scripts/collect.mjs`: 공공데이터포털에서 시세를 받는 프로그램
- `scripts/alert.mjs`: 시세가 크게 움직이면 폰으로 알림을 보내는 프로그램. 알림 기준은 맨 위 `RULES`에 있습니다.
- `.github/workflows/update.yml`: 코드를 올리면 앱을 새로 띄우고, 매시간 시세를 확인해 달라졌을 때 다시 띄우는 일정
- `cache/auction.json`: 이미 받은 경매 자료. 같은 날을 두 번 묻지 않으려고 모아 둡니다.
- `cache/log.txt`: 마지막으로 시세가 바뀐 때의 기록. 매시간의 기록은 Actions 탭에 남습니다.
- `cache/phones.json`, `cache/alerts.json`: 알림 받는 폰(주소는 잠겨 있음)과 보낸 알림의 기록
- `dev/`: 고칠 때 쓰는 시험과 글꼴 도구. 앱에는 들어가지 않습니다. `cd dev && npm install && npm test`
- `CLAUDE.md`: 이 프로젝트의 규칙과 정해 둔 것, 남은 일. Claude Code가 열 때 읽습니다.

지난 조사일이 비어 있으면 [일별 도,소매 가격정보 조회](https://www.data.go.kr/data/15156057/openapi.do) API로 두 달 치를 채웁니다. 이 API도 공공데이터포털에서 활용신청을 해 두어야 합니다.

알림은 앱에서 '알림 받기'를 누른 폰에만 갑니다. 폰의 알림 주소는 앱이 잠가서 공개 전달 서비스 세 곳(ntfy.hostux.net, ntfy.adminforge.de, ntfy.envs.net)에 맡기고, 수집 프로그램이 찾아와 엽니다. 잠그고 서명하는 열쇠는 인증키에서 만들어 쓰므로 따로 저장할 것이 없고, 인증키를 바꾸면 앱을 한 번 열 때 다시 등록됩니다.

인증키는 이 저장소의 Secrets에 `DATA_GO_KR_KEY`라는 이름으로만 들어 있고, 코드와 기록에는 남지 않습니다.

자료: 한국농수산식품유통공사(aT) KAMIS 도·소매가격, 전국 공영도매시장 정산정보 (공공데이터포털)
글꼴: 나눔스퀘어라운드 (SIL Open Font License)
