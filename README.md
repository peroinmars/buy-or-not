# 살래말래 (Buy or Not)

샌드위치와 키위주스에 들어가는 청상추, 양상추, 토마토, 적채, 키위의 시세를 보는 웹앱입니다.

- `public/`: 앱 화면. GitHub Pages로 열립니다.
- `public/data.json`: 화면이 읽는 시세. 하루 두 번 새로 씁니다.
- `scripts/collect.mjs`: 공공데이터포털에서 시세를 받는 프로그램
- `.github/workflows/update.yml`: 코드를 올리면 앱을 새로 띄우고, 하루 두 번 시세를 받아 다시 띄우는 일정
- `cache/auction.json`: 이미 받은 경매 자료. 같은 날을 두 번 묻지 않으려고 모아 둡니다.
- `cache/log.txt`: 마지막으로 시세를 받은 기록. 시세가 안 바뀌면 여기에 까닭이 나옵니다.

지난 조사일이 비어 있으면 [일별 도,소매 가격정보 조회](https://www.data.go.kr/data/15156057/openapi.do) API로 두 달 치를 채웁니다. 이 API도 공공데이터포털에서 활용신청을 해 두어야 합니다.

인증키는 이 저장소의 Secrets에 `DATA_GO_KR_KEY`라는 이름으로만 들어 있고, 코드와 기록에는 남지 않습니다.

자료: 한국농수산식품유통공사(aT) KAMIS 도·소매가격, 전국 공영도매시장 정산정보 (공공데이터포털)
글꼴: 나눔스퀘어라운드 (SIL Open Font License)
