# Factoriopedia (web)

Factorio 2.1 + Space Age의 게임 내 FactorioPedia(Alt+Click)를 웹 브라우저에서 볼 수 있게 만든 사전이다. 아이템·유체·레시피 페이지, 자동완성 검색, 게임 내 연구 화면과 비슷한 기술 트리를 제공한다. 짝이 있어야 돌아가는 발전기(Steam engine, Steam turbine, Fusion generator) 페이지에는 공급원 대수로 필요한 기계 수·출력·연료를 계산하는 rate calculator가 있다. 데이터와 아이콘은 설치된 게임에서 직접 추출한다.

## 구성

- SvelteKit 3 (adapter-static, 전 페이지 프리렌더) + Svelte 5 runes, TypeScript, Bun
- 기술 트리 레이아웃: 빌드 시 elkjs(layered, 위→아래)로 미리 계산
- 기술 트리 팬/줌 제스처: RxJS
- 아이콘: 게임의 `--dump-icon-sprites` 결과를 ImageMagick `mogrify`로 WebP 변환

## 데이터 갱신

게임을 종료한 상태에서 실행한다.

```sh
bun run dump   # factorio.exe 덤프 → ./dump (git 제외, 약 2분)
bun run data   # ./dump → src/lib/generated/*.json, static/icons/**
```

- `dump`는 임시 config(`-c`)와 임시 mod 디렉토리로 factorio.exe를 실행하므로 `%APPDATA%\Factorio`의 설정·세이브·모드 목록은 건드리지 않는다. 설치 경로가 다르면 `FACTORIO_DIR`(WSL 경로)를 지정한다.
- Steam 판은 "Steam requires game restart"를 출력하고 바로 종료한 뒤 Steam이 같은 인자로 다시 실행할 수 있다. 스크립트는 로그를 보고 각 단계가 끝날 때까지 기다린다.
- 마지막 두 단계에서 보조 모드(`scripts/export-mod`, 임시 mod 디렉토리에만 설치)를 켜고 `--create`로 버릴 맵을 하나 만든다. 게임이 런타임에야 계산하는 값을 `dump/factoriopedia-export.json`으로 받는다. 레시피에서 유도되는 아이템 무게(로켓 적재량 계산용)와, 아이템·건물·장비의 품질별 수치(Normal~Legendary)이다. 첫 틱 이후에야 생기는 값(개인 로보포트의 로봇 수 제한·건설 범위)과 가동해야 알 수 있는 값(원자로를 단독·2×N으로 놓았을 때의 인접 보너스, fusion plasma 온도, 연료 소모, 우주 플랫폼을 실제로 띄워 잰 Thruster의 품질별 연료 소비와 추력)은 그 맵을 `--benchmark`로 몇 틱 돌려 `dump/factoriopedia-export-tick.json`으로 받는다. `bun run data`는 원자로·Thruster 측정값이 앱이 쓰는 공식과 어긋나면 경고한다.
- 보조 모드만 고쳤을 때는 `bun scripts/dump-game-data.ts --export-only`로 마지막 두 단계만 다시 돌릴 수 있다(약 30초). 앞 단계의 덤프가 `./dump`에 있어야 한다.
- `data`에는 ImageMagick(`mogrify`, WebP 지원)이 필요하다.

생성물(`src/lib/generated`, `static/icons`)은 커밋 대상이다. 게임 없이도 사이트를 빌드할 수 있게 하기 위해서다.

## 개발과 빌드

```sh
bun install
bun run dev
bun run check
bun run build    # → build/ (정적 사이트)
```

## 배포

https://factoriopedia.mirma.cc 에 Cloudflare Workers 정적 자산(assets-only Worker)으로 배포한다. 설정은 `cloudflare.config.ts`(Worker 이름, 커스텀 도메인, HTML·404 처리)에 있다.

```sh
bun run deploy   # vite build → cf deploy build
```

- 배포 도구는 Wrangler가 아니라 Cloudflare CLI `cf`(devDependency)이다. `cf`는 Node.js에서 실행되며 Bun에서는 `cloudflare.config.ts`를 읽지 못한다. `bun run deploy`는 `cf`의 Node shebang을 따르므로 문제없다.
- 처음 한 번 `cf auth login`이 필요하다.
- 알 수 없는 경로는 adapter-static fallback인 `build/404.html`이 응답하고, SvelteKit 오류 페이지를 그린다.

## 라이선스

소스 코드는 [MIT](LICENSE)이다. 다만 아래는 MIT 대상이 아니다.

- `src/lib/generated/`, `static/icons/`의 게임 데이터와 아이콘: Factorio에서 추출한 것으로 저작권은 Wube Software에 있다. 이 프로젝트는 Wube Software와 무관한 비공식 팬 프로젝트이다.
- 폰트 Titillium Web: SIL OFL 1.1이며 라이선스는 `static/licenses/`에 있다.
