# 발전 rate calculator 추가

관련 마일스톤: [M1 웹 팩토리오피디아 v1](<../milestones/2026-12-22 M1 웹 팩토리오피디아 v1.md>), 이전 작업: [위키 인포박스 대조 및 누락 정보 추가](<./2026-12-23 위키 인포박스 대조 및 누락 정보 추가.md>)

## 배경

"간단한 rate calculator를 추가해주세요. 항상 짝을 이루어야 하는 Steam Engine, Steam turbine에 대해, 동일 품질에서 짝을 이루는 boiler, nuclear reactor, heat tower, fusion generator를 맨 아래에 추가합니다." 원자로류는 인접 보너스를 받으므로 2×N 배치에 맞춰 계산하고, 최소이자 예외값인 1기는 따로 두고 실용적인 2의 배수만 고려한다는 요청이었다.

AskUserQuestion으로 정한 내용(2026-12-23):

- 넣을 페이지: 발전기 3종(Steam engine, Steam turbine, Fusion generator). Steam turbine은 열원으로 Nuclear reactor와 Heating tower가 모두 있으므로 "Nuclear reactor보다는 Heat Exchanger의 rate를 계산하는 게 맞다"는 답에 따라, 열원 → Heat exchanger → Steam turbine 순으로 Heat exchanger 처리량을 기준으로 계산한다.
- 입력: 공급원 개수. 원자로는 단독(1기) 또는 2×N, Boiler와 Heating tower는 대수. 품질은 체인 전체에 하나.
- 출력: 대수(소수값 → 올림값), 총 출력, 연료 소비.

## 조사 / 원인 분석

### 체인별 수치 (Normal 기준, 같은 품질이면 모두 같은 배율로 커짐)

| 체인 | 공급원 | 중간 | 발전기 | 비율 |
|---|---|---|---|---|
| Boiler → Steam engine | 증기 1.8 MW | - | 0.9 MW | 1 : 2 |
| Nuclear reactor → Heat exchanger → Steam turbine | 열 40 MW, 인접 보너스 100% | 10 MW | 5.82 MW | 1 : 4 : 6.87 |
| Heating tower → Heat exchanger → Steam turbine | 열 40 MW(연료 16 MW, 효율 250%), 인접 보너스 없음 | 10 MW | 5.82 MW | 1 : 4 : 6.87 |
| Fusion reactor → Fusion generator | plasma 4/s × 25 MJ = 100 MW, 인접 보너스 100%, 전력 10 MW | - | 50 MW | 1 : 2 |

- 품질 배율(1, 1.3, 1.6, 1.9, 2.5)이 체인의 모든 엔티티에 똑같이 걸리므로 대수 비율은 품질과 무관하고 출력(MW)만 바뀐다. 예외는 Fusion reactor의 전력 입력 10 MW로, 품질과 상관없이 같다.
- 2×N 배치에서 맞닿는 쌍은 가로 N개, 세로 2(N−1)개로 모두 3N−2쌍이다. 쌍마다 양쪽이 보너스를 받으므로 총 배수는 2N + 2b(3N−2)이고, b=1이면 8N−4(2×1: 4, 2×2: 12, 2×3: 20)이다.

### Fusion reactor의 인접 보너스

data.raw만으로는 정할 수 없는 점이 두 가지 있었다. 연결점이 한 변에 2개라서 정렬 배치에서 이웃을 한 번 세는지 두 번 세는지, 그리고 보너스가 연료 소모도 늘리는지이다.

- 위키 본문: 인접 원자로와 유체 연결을 하나만 공유해도 +100%이고, 같은 원자로와 연결을 2개 공유해도 추가 이득은 없다. 보너스는 plasma 온도를 1M °C × (1+보너스)로 올리고, 냉각재 소비량은 그대로다.
- `FusionGeneratorPrototype` 문서: 발전기 출력은 `양 × 온도 × 열용량 × 효율`이다. 그래서 plasma가 뜨거울수록 발전기 1대가 쓰는 plasma 양이 줄고, 원자로 1기가 돌리는 발전기 수가 늘어난다.

### 게임 안에서 측정

export mod가 테스트 표면에 Nuclear reactor와 Fusion reactor를 단독, 2×1, 2×2, 2×3으로 놓는다. 연료를 넣고, Fusion은 입력 유체(Fluoroketone)와 substation + electric-energy-interface 전원까지 붙여 `--benchmark`로 실제로 가동한 뒤 측정했다.

- Nuclear reactor: `LuaEntity.neighbour_bonus`가 원자로별로 2×1 [1,1], 2×2 [2,2,2,2], 2×3 [2,2,3,3,2,2]이었다. 총 배수 4/12/20으로 공식과 일치하고, 연료는 보너스와 상관없이 기당 40 MW였다.
- Fusion reactor: `LuaEntity.neighbour_bonus`는 reactor 타입에서만 읽힌다("Entity is not reactor"). 대신 plasma 온도가 단독 1M, 2×1 약 2M, 2×2 약 3M, 2×3은 열마다 평균 약 3.33M으로 나왔다. 세로로 이어진 plasma가 한 유체 구간으로 섞여서, 2×3의 각 열은 (3+4+3)/3이 된다. 초기 몇 틱의 저온 plasma가 섞여 1% 안쪽 오차가 있다. 연료는 보너스와 상관없이 기당 100 MW로 일정했다.
- Factorio 2.1은 런타임 유체 API가 바뀌었다(`LuaEntity.fluidbox`가 없어지고 `get_fluid`, `insert_fluid`, `get_fluid_box_prototype`, `fluids_count`가 생김). 프로브는 새 API로 작성했다.

## 변경 사항

- `scripts/export-mod/control.lua`
  - `place_reactor_probes()`: 인접 보너스가 있는 reactor/fusion-reactor를 `REACTOR_LAYOUTS`(1×1, 2×1, 2×2, 2×3)대로 놓는다. 연료를 넣고, 입력 유체를 채우고, 전기가 필요하면 substation과 electric-energy-interface를 붙인다.
  - `on_tick`: `FUEL_TICK`(10)에 남은 연료를 기록하고, `PROBE_TICK`(40)에 원자로별 연료 소모(W), 보너스(reactor만), 출력 유체 온도를 읽어 로보포트 값과 함께 `factoriopedia-export-tick.json`의 `reactors`로 쓴다. 이 시점이 바뀌면서 로보포트 프로브도 "준비되면 또는 30틱"에서 40틱 고정으로 바뀌었다.
- `src/lib/power.ts`(신규): `blockMultiplier(rows, bonus)`와 `computePlant(...)`. 앱과 빌드 스크립트가 같은 공식을 쓴다.
- `src/lib/types.ts`: `PowerSource`, `PowerPlant`, `Pedia.power`.
- `scripts/build-data.ts`
  - `POWER_PLANTS`: 발전기 → (Heat exchanger) → 공급원 목록. 체인 구성만 코드로 두고, 수치는 export mod의 품질별 값에서 가져온다.
    - Boiler: 연료 × 효율.
    - Reactor: `heat_output`.
    - Fusion reactor: plasma 생산량 × 열용량 × 기본 온도. 연료도 같은 값이고, 전력 입력은 `energy_usage`이다.
  - 연료가 딱 하나뿐인 공급원(Uranium fuel cell, Fusion power cell)은 분당 개수를 낼 수 있도록 연료 아이템을 붙인다.
  - `checkReactorProbes()`: 측정한 총 배수가 `blockMultiplier`와 어긋나면 경고한다. 허용 오차는 Nuclear가 정확히 일치, Fusion이 온도 기준 2%이다. 연료 소모가 보너스에 따라 달라져도 경고한다.
  - 예전 export 파일이면 `reactors`가 없으므로 다시 덤프하라는 오류를 낸다.
- `src/lib/components/PowerCalculator.svelte`(신규)
  - 입력: 품질, 공급원(2종일 때만), 배치(Single / 2 × N, 또는 Count)를 고른다. 라디오는 `.sr-only`로 숨기고 형제 선택자로 Factorio 버튼처럼 꾸몄다. 입력값은 1~100으로 제한하고, 비거나 잘못된 값은 1로 본다.
  - 결과: 공급원(대수, 2×N 표기, 출력 = 배수 × 기당 출력), Heat exchanger, 발전기 대수를 보여준다.
  - 합계: Power output을 보여준다. Fusion이면 Power input과 Net power를 더하고, Fuel은 분당 개수와 MW로 표시한다.
- `src/lib/components/ItemView.svelte`: 맨 아래 "Rate calculator" 섹션. 발전기 이름으로 `{#key}`를 걸어 다른 발전기 페이지로 옮기면 입력이 초기화된다.
- README, 마일스톤 문서에 반영.

## 검증

- `bun scripts/dump-game-data.ts --export-only`: export와 tick export 모두 `errors` 비어 있음.
- `bun run data`: 경고 없음.
  - 네거티브 테스트로 측정값을 잠깐 바꿔 보았다. 2×2 보너스 하나 누락, Fusion 2×1 온도 1M, 연료 2배를 넣었더니 세 경고가 모두 나왔다. 원본으로 되돌린 뒤 경고는 0건이었다.
- `bun run format`, `bun run lint`, `bun run check`(0 errors, 0 warnings), `bun run build` 통과. svelte-autofixer 이슈 없음.
- 개발 서버(5174)에서 Windows Chrome을 CDP로 붙여 직접 조작했다.

  | 페이지 | 입력 | 결과 |
  |---|---|---|
  | Steam engine | Boiler 1 / 10 / 10(Legendary) | Steam engine 2 / 20 / 20, 1.8 MW / 18 MW / 45 MW |
  | Steam turbine | Nuclear 단독 | Heat exchanger 4, Turbine 6.87 → 7, 40 MW, 연료 0.3/m |
  | Steam turbine | Nuclear 2×1 | Heat exchanger 16, Turbine 27.49 → 28, 160 MW |
  | Steam turbine | Nuclear 2×2 | Heat exchanger 48, Turbine 82.47 → 83, 480 MW, 연료 1.2/m |
  | Steam turbine | Nuclear 2×4 | Heat exchanger 112, Turbine 192.44 → 193, 1.12 GW (Uncommon이면 1.46 GW) |
  | Steam turbine | Heating tower 1(Uncommon) / 3 | 52 MW, 연료 20.8 MW / 120 MW, Heat exchanger 12, Turbine 20.62 → 21 |
  | Fusion generator | 단독 / 2×1 / 2×2 | 발전기 2 / 8 / 24, 100 MW / 400 MW / 1.2 GW |
  | Fusion generator | 2×3 Legendary | 발전기 40, 5 GW, 입력 60 MW, 순출력 4.94 GW, 연료 2.25/m |

  - 위키 표의 "원자로 2기 → 발전기 8대(400 MW)"와도 일치했다.
  - N을 비우면 1로 계산했다.
  - 방향키로 품질 라디오 사이를 이동할 수 있었다.
  - Boiler 페이지에는 계산기가 없었다.
  - SPA 이동(Steam turbine에서 Heating tower·Epic을 고른 뒤 Fusion generator로 이동)에서 입력이 기본값(Normal, 2×2)으로 초기화되었다.
  - 콘솔 오류는 없었다.

## 남은 고려사항

- 체인 구성(어느 발전기에 어느 공급원이 붙는지)은 `POWER_PLANTS`에 하드코딩했다. 게임이 새 발전기나 열원을 추가하면 여기에 넣어야 한다. Boiler의 165 °C 증기를 Steam turbine에 넣는 것처럼 실용성이 낮은 조합은 넣지 않았다.
- Fusion의 2×N은 정렬 배치 기준이다. 위키 표의 3기 → 18대, 4기 → 28대는 원자로를 3칸 어긋나게 놓아 이웃을 더 만든 배치라서 이 계산기의 범위 밖이다. 사용자 요청대로 2×N만 다룬다.
- 물 소비(Offshore pump 대수)와 Fluoroketone 순환량은 고르지 않은 선택지라 넣지 않았다.
- Boiler와 Heating tower는 화학 연료가 여러 종류라 연료를 MW로만 보여준다.
- 계산기는 공급원이 전부 최대 출력으로 돌 때를 가정한다. 발전기 수의 올림값은 필요한 최소 대수일 뿐이고, 실제 배치에서 파이프 처리량이나 열 전달 거리 같은 제약은 반영하지 않는다.
