# PHANTOM RUSH 🏎️💨

아스팔트 스타일 아케이드 레이싱 게임 (Three.js) + **핸드폰을 컨트롤러로** 쓰는 웹 앱 +
**실시간 멀티플레이 랭킹**. PC 브라우저에서 3D 게임이 돌아가고, 폰 브라우저로 여는
컨트롤러가 같은 WiFi의 로컬 서버에 WebSocket으로 붙어 입력을 실시간 전송합니다.

```
[폰: 컨트롤러] --WS--> [PC Node 서버: 릴레이+랭킹] --WS--> [PC 브라우저: 게임 3D]
                              ↑ 같은 WiFi의 다른 플레이어 PC들도 접속 → 실시간 순위
```

## 실행 방법

```bash
npm install
npm start
```

콘솔에 다음이 출력됩니다:

```
PC game:     http://localhost:3000/game/
On network:  http://192.168.x.x:3000/game/
```

1. **PC 브라우저**에서 `http://localhost:3000/game/` 를 엽니다.
2. 폰 없이 바로 **WASD / 화살표**로 운전해볼 수 있습니다.
3. **폰을 컨트롤러로**: 게임 시작 화면의 **QR 코드를 폰 카메라로 스캔** →
   자동 연결. (안 되면 폰 브라우저에서 `http://<PC-IP>:3000/controller/` 열고
   ROOM 코드 입력) 방 코드는 게임을 새로고침해도 유지되고, 폰은 자동 재연결됩니다.
4. **친구와 경쟁**: 친구도 자기 PC/노트북 브라우저로 `http://<호스트-IP>:3000/game/`
   에 접속해서 **같은 코스**를 달리면 화면 왼쪽에 **실시간 순위표**가 뜹니다.

> ⚠️ 모든 기기는 **같은 WiFi**에 있어야 합니다. 게스트망은 기기 간 통신을 막는
> 경우가 있어요. 안 되면 PC 핫스팟을 켜고 다른 기기들을 연결하세요.
> Windows 방화벽이 물어보면 Node 접속을 허용해 주세요.

## 조작

| 동작 | 키보드 | 폰 컨트롤러 |
|------|--------|-------------|
| 조향 | A/D · ←/→ | 왼쪽 가상 조이스틱 |
| 가속 | W · ↑ | GAS |
| 브레이크/후진 | S · ↓ | BRAKE |
| 드리프트(핸드브레이크) | Space | DRIFT |
| 니트로 | Shift | NITRO |
| 리스폰 | R | ↺ 리스폰 |
| 메뉴로 | Esc | — |

**드리프트**로 니트로 게이지를 충전하고, **니트로**로 부스트하세요.

## 차량 (성능이 전부 다름)
- **SPECTRE GT** — 균형 잡힌 올라운더
- **AZURE BOLT** — 최고속 특화, 직선의 왕
- **SOLAR FLARE** — 폭발적인 가속 + 강력한 니트로
- **VIOLET PHANTOM** — 드리프트 머신, 니트로 충전 1.5배

## 코스
- **Neon City** — 도심 야경 서킷 (실제 3D 건물 + 네온 스카이라인)
- **Coast Drift** — 골든아워 해안 S자 코스
- **Mountain Pass** — 헤어핀 위주 테크니컬 코스

## 랭킹
- **실시간 순위표**: 같은 서버 + 같은 코스를 달리는 플레이어끼리 자동으로 순위 표시
- **서버 리더보드**: 코스별 베스트랩 TOP 10이 `server/leaderboard.json`에 저장
  (서버 재시작에도 유지, 신기록 시 전체 실시간 갱신). 메뉴에서 이름을 꼭 입력하세요!

## 구조
```
server/server.js         정적 서빙 + WS 릴레이(room) + 실시간 순위 + 리더보드
public/vendor/           three.module.js r160 + jsm(bloom/GLTFLoader) + qrcode
public/assets/buildings/ Kenney City Kit Commercial (CC0) 실제 3D 건물 19종
public/game/             PC 게임 (main/car/cars/track/tracks/input/effects/hud)
public/controller/       폰 컨트롤러 (가상 조이스틱 + 버튼)
```

## 그래픽
UnrealBloom 포스트프로세싱(네온 글로우), ACES 톤매핑, PMREM 환경 반사(클리어코트
도장/젖은 아스팔트), 유선형 차체 + LED 라이트/브레이크등, 테마별 무드(별하늘/노출/
블룸 개별 튜닝), 니트로 화염 + 스피드 스트릭 + 스키드마크.

## 커스터마이즈
- 새 코스: `public/game/tracks.js`에 `[x, z]` 제어점 + 테마 추가
- 새 차량: `public/game/cars.js`에 색상/스탯/튠 추가
- 차 감각: `public/game/car.js` 상단 `TUNE` 기본값 조정
