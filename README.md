# 와우 포에버 수익 계산기

PvP 서버 경매장 시세(한국, 북미, 유럽, 중국의 얼라이언스와 호드)로 돈 버는 방법을 비교합니다. 약초채집, 연금술(재료를 사서 만들어 팔기), 채광, 솔로 던전, 무두질·사냥, 마법부여, 제작, 거래·퀘스트를 탭으로 나눠 보여줍니다.

## 실행

<https://nebbiolo.studio/WOWFOREVER-GOLDGOLDGOLD/>에서 바로 쓰거나, 내려받아 `index.html`을 브라우저로 엽니다. 설치나 빌드는 필요 없고, 시세를 받으려면 인터넷 연결이 필요합니다.

## 파일

- `index.html`, `style.css`, `app.js`: 화면과 시세 불러오기
- `money.js`: 탭 전환과 채광, 던전, 무두질·사냥, 낚시, 응급치료, 요리, 마법부여, 제작, 거래·퀘스트, 비교 화면
- `model.js`: 채집 수익 계산식과 캘 약초·광석 고르기
- `route.js`: 약초 지점을 모두 도는 짧은 동선 찾기 (`node route.test.js`로 검증)
- `planner.js`: 캔 약초를 여러 물약에 나눠 쓰는 최적 조합 계산 (`node planner.test.js`로 검증)
- `worldmap.js`: 확대·축소되는 전체 지도
- `aid.js`: 지역별 어획 비율, 상자 내용물, 응급치료 제작법을 배우는 곳. 손으로 정리한 자료입니다. (출처: Wowhead 기록을 옮긴 PewPewShop, MetaBot.GG)
- `made.js`: 전문기술 제작법의 재료, 제작 시간, 재사용 대기시간 (`build_made.py`로 생성, 출처: AHledger, 와우 포에버 클라이언트)
- `cook.js`: 요리를 상인에게 팔 때 받는 값 (`build_cook.py`로 생성, 출처: 와우 포에버 클라이언트)
- `mats.js`: 연금술·응급치료·요리 재료를 파는 상인, 직접 만드는 법, 얻는 곳 (출처: MetaBot.GG, AHledger)
- `nodes.js`: 채집 지도 탭. 고른 약초와 광석의 자리를 두 대륙 지도에 찍습니다.
- `terrain.js`, `img/t/`: 채집 지도의 위성 지형 (`build_terrain.py`로 생성, 원본은 와우 포에버 클라이언트의 미니맵)
- `recipes.js`: 도안 얻는 방법
- `items.js`: 아이템 아이콘 이름, 제조 시간, 물약 효과
- `data.js`: 약초 좌표, 동시 생성 수, 한국어 아이템 이름
- `ore.js`: 광맥 좌표와 광맥 하나당 기대 수량 (`build_ore.py`로 생성)
- `farms.js`: 던전·사냥·낚시 기록, 줄파락 우두머리별 상점가, 쿨타임 제작. 손으로 정리한 자료이고 출처와 날짜가 적혀 있습니다.
- `trade.js`: 장인의 계약서, 상인 물건, 보급품 상자 자료 (`build_trade.py`로 생성)
- `img/`, `art.js`: 배경과 던전 그림, 지역 그림, 아이템 등급 (`build_art.py`로 생성, 원본은 와우 포에버 클라이언트)
- `crafts.js`: 제작품과 재료의 한국어 이름, 아이콘, 도안별 숙련도 (`build_crafts.py`로 생성)
- `bump.py`: 고친 js·css의 `?v=` 값을 `index.html`에 채우는 스크립트
- `build_data.py`: 저장해 둔 MetaBot 약초 지도 페이지에서 `data.js`를 만드는 스크립트

## 배포

`main`에 올리면 GitHub Pages가 자동으로 배포합니다. js·css는 최대 4시간 캐시되므로 두 번에 나눠 올립니다.

1. 고친 파일과 함께 `index.html`에 적힌 그 파일들의 `?v=` 값을 바꿔(`python bump.py`) 올리고, 배포가 끝날 때까지 기다립니다.
2. `?v=` 값만 한 번 더 바꿔 올립니다.

첫 배포가 퍼지는 동안 일부 CDN 서버가 이전 파일을 새 주소로 캐시할 수 있는데, 두 번째에는 모든 서버가 새 파일을 받아 갑니다.

## 한계

- 수익은 실측이 아니라 추정치입니다. 생성 지점과 재생성 시간은 클래식 데이터라 포에버와 다를 수 있습니다.
- 채집 1회당 평균 4개로 계산합니다(2026년 12월 17일 핫픽스 기준).
- 희귀 재료 확률(이끼 6%, 장미갓 8%, 가시덩굴 13%)은 [Booty Bay Broker](https://bootybaybroker.com/forever/gold-farms)의 시간당 집계를 환산한 추정치입니다. 유산 특전 '풍족한 수확'(낭만 점수 0~5)은 1점마다 20%씩 늘립니다.
- 채광은 광맥당 광석 4개, 세 번 채굴, 희귀 광맥 10%, 토륨 중 풍부한 광맥 50%를 가정합니다.
- 낚시는 시간당 180번 낚는다고 어림하고(화면에서 바꿀 수 있음), 상자에서 나오는 것은 1개씩으로 셉니다.
- 제작 재료의 최저가가 중간값의 절반도 안 되면 한두 개뿐인 매물로 보고 중간값으로 계산합니다.
- 약초 시세 탭은 약초와 함께 나오는 재료의 지금 최저가, 7일 최저가, 평소 값, 판매 추정을 순위로 보여주고 이름이나 지역으로 찾습니다.
- 캔 약초로 물약을 만들지는 물약마다 재료를 사고 올리는 시간(기본 5분)과 제조 시간을 치고 정합니다. 그 시간에 약초를 더 캐는 것보다 덜 남는 물약은 만들지 않습니다.
- 캔 약초의 최적 조합은 모자란 약초를 사서 채웁니다(끌 수 있음). 제작 한도는 기본으로 없고, 넣으면 등록 수와 매물의 그 비율까지만 만들고 삽니다. '하나만 캐고 나머지는 사서 만들기'는 7일 시세와 지금 시세 두 가지로 계산합니다.
- 지역 전략은 평소 시세와 지금 시세 두 가지로 캐기, 사기, 만들기, 팔기 순서를 보여줍니다. 더 버는 금액의 5%가 안 되는 물약은 뺍니다.
- 채집 목표는 약초마다 1시간, 한 바퀴, 10분에 캐야 할 개수입니다. 캔 개수를 넣으면 목표의 몇 %인지와 그때의 시간당 금액을 다시 계산합니다.
- 검은 연꽃처럼 한 시간에 10개가 안 나오는 것은 평균을 소수로 적습니다.
- 상인이 무제한으로 파는 재료는 경매장이 더 싸고 매물이 200개를 넘을 때만 경매장 값을 씁니다.
- 제작과 마법부여의 시간당 이익은 매물의 10%까지만 만들어 모두 팔렸을 때의 금액을 제작 시간과 사고 올리는 시간 5분으로 나눈 값입니다. 판매가는 7일 중간값과 지금 최저가 중 낮은 값입니다.
- 던전, 사냥, 낚시 웅덩이의 시간당 금액은 대부분 해외 서버 플레이어의 기록입니다. 주재료가 있는 사냥만 고른 국가의 시세로 다시 계산합니다.
- 한국의 지금 시세는 loodatools에서 1시간마다 갱신됩니다. 받지 못하면 AHledger 시세로 돌아가고 화면에 알립니다. 한국의 7일 최저가, 7일 중간값, 판매 추정은 loodatools 공개 저장소에 남은 지난 시세를 `week.js`가 방문자의 브라우저에서 읽어 구합니다(최근 하루는 1시간, 그 전은 4시간 간격, 첫 방문에 약 12MB, 이후에는 새 기록만). 갱신 목록은 GitHub API(한 사람에게 1시간 60번)에 묻고, 50분 안에는 다시 묻지 않습니다. 가격대별 판매 추정은 1시간마다 줄어든 매물 수와 총액으로 어림한 값이라 실제와 다를 수 있습니다. 30일 중간값과 다른 나라 시세는 플레이어가 올린 스캔이라 몇 시간에서 며칠 늦을 수 있습니다.
- 대만은 올라온 시세가 없어 국가 목록에 없습니다. 좌표와 드롭률은 모든 나라가 같다고 봅니다.
- 하이잘 산은 공개된 좌표가 없어 순위에서 빠져 있습니다.

## 데이터 출처

- 한국 지금 시세: [loodatools](https://loodatools.com/wow-ah/) (블리자드 공식 API). 방문자의 브라우저가 직접 읽고 이 저장소에는 복사해 두지 않습니다. 대량 재배포와 상업적 사용은 운영자에게 [먼저 문의](https://loodatools.com/terms/)해야 합니다.
- 중간값, 다른 나라 시세, 제작법: [Prices from AHledger](https://ahledger.com/). 개인 용도와 무료 커뮤니티 도구는 출처 표기 조건으로 무료이고, 수익을 내는 서비스에는 [상업 라이선스](https://ahledger.com/developers)가 필요합니다.
- 도안 얻는 방법: [MetaBot.GG](https://metabot.gg/ko_KR/wow-forever/professions/alchemy), [wow.gg](https://wow.gg/ko/professions/forever/alchemy), [Method](https://www.method.gg/wow-forever/all-alchemy-recipes-and-best-alchemy-consumables-in-wow-forever)를 대조했습니다.
- 아이콘 이름, 시전 시간, 물약 효과: [Wowhead](https://www.wowhead.com/forever). 아이콘 그림은 Blizzard 이미지 서버에서 불러옵니다.
- 던전과 사냥 기록: [Timesaver](https://timesaver.gg/blog/wow-forever-zul-farrak-gold-farm), [vi.ki](https://wowforever.vi.ki/gold-guide), [WoWBIS](https://wowbis.app/guides/wow-forever-gold-farming/), [Forever Stacks](https://foreverstacks.com/blog/wow-forever-dungeon-gold-farming/)
- 아이템 한국어 이름과 도안 숙련도: 와우 포에버 클라이언트 데이터([wago.tools](https://wago.tools/))
- 약초·광맥 좌표와 지도: [MetaBot.GG 약초·광석 지도](https://metabot.gg/ko_KR/wow-forever/map/farming). 재사용하려면 출처 링크를 남겨야 합니다.

Blizzard Entertainment와 무관한 개인 도구입니다. World of Warcraft 관련 상표와 자료의 권리는 Blizzard Entertainment에 있습니다.

## 게임 애드온: 약초 길잡이

`addon/ForeverHerb`는 와우 포에버(Interface 16001)용 애드온입니다.

- 설치: `addon/ForeverHerb` 폴더를 `World of Warcraft/_forever_/Interface/AddOns/`에 복사하고 게임을 다시 켭니다.
- 사용: `/약초`(또는 `/fherb`)나 세계 지도의 "약초 길잡이" 단추로 창을 열고 "채집 시작"을 누릅니다. 단축키는 게임의 단축키 설정에 있습니다.
- 안내: 비운 지 오래된 자리일수록 나올 확률을 높게 보고, 앞으로 여섯 곳까지 이어 본 시간 대비 기대 수익으로 다음 자리를 고릅니다.
- 표시: 색 점은 나올 만한 자리, 금색 테두리 아이콘은 실제로 나온 자리입니다. 게임은 미니맵의 약초 점을 애드온에 알려 주지 않으므로, 미니맵의 점이나 눈앞의 약초를 마우스로 스치면 실제로 나온 자리로 표시하고 예상 자리보다 먼저, 가까운 곳부터 안내합니다.
- 지형 길찾기: Shortest Path Forever(공개 API)나 Polestar(길찾기 모듈)가 설치되어 있으면 실행 중에 불러 씁니다. 둘 다 없으면 직선 방향으로 안내합니다. 두 애드온의 코드나 지도는 들어 있지 않습니다.
- 시세 갱신: 게임은 애드온의 인터넷 접속을 막으므로 시세는 `Prices.lua`에 들어 있습니다. `node build_addon.js prices`로 새로 만들어 다시 복사한 뒤 게임에서 `/reload`합니다. 좌표까지 새로 만들려면 `node build_addon.js`를 씁니다.
