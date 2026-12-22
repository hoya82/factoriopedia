# GitHub 공개 및 Cloudflare 배포

관련 마일스톤: [M1 웹 팩토리오피디아 v1](<../milestones/2026-12-22 M1 웹 팩토리오피디아 v1.md>)

## 배경

프로젝트를 GitHub 공개 저장소로 올리고, Cloudflare로 `factoriopedia.mirma.cc`에 배포하라는 요청을 받았다. 배포 도구는 Wrangler가 아니라 Cloudflare CLI `cf`를 쓴다.

사용자 결정(2026-12-22)은 다음과 같다.

- 배포 방식: 로컬 수동 배포(`bun run deploy`). GitHub Actions 자동 배포는 하지 않는다.
- 라이선스: 소스 코드는 MIT. 게임 데이터·아이콘·폰트는 대상에서 제외한다고 명시한다.
- 저장소: `hoya82/factoriopedia`(public). 첫 커밋에 문서, 생성 데이터, 아이콘을 포함한다.

## 조사 / 원인 분석

- 전역 `cf` 1.1.0은 이미 로그인돼 있었다. 계정은 하나(storymate)이고 `mirma.cc` 존이 활성 상태이며, `factoriopedia` DNS 레코드는 없었다(충돌 없음).
- `cf` 문서(`developers.cloudflare.com/cf/`)를 확인했다.
  - 이미 빌드된 정적 사이트는 `cf deploy <디렉토리>`로 정적 자산 전용(assets-only) Worker로 올린다.
  - Worker 이름, 커스텀 도메인(`domains`), HTML·404 처리(`assets`)는 `cloudflare.config.ts`에 둔다.
  - `cf`는 Node.js에서만 이 파일을 읽을 수 있다(Bun 미지원). `cf/config`를 import하려면 프로젝트에 `cf`가 devDependency로 있어야 한다.
  - `cf init .`는 SvelteKit을 감지해 프레임워크 설정을 바꿀 수 있다. adapter-static 정적 사이트를 유지하려고 쓰지 않았다.
- GitHub push: gh CLI는 hoya82로 로그인돼 있었지만, 기본 SSH 키(`github.com` 호스트)는 다른 계정으로 인증돼 push가 거부됐다. `~/.ssh/config`의 별칭 `github-hoyakim82`가 hoya82로 인증된다. 다른 저장소(furstock.trade)도 이 별칭을 쓰므로, remote를 `git@github-hoyakim82:hoya82/factoriopedia.git`로 바꿨다.

## 변경 사항

- `cloudflare.config.ts`(새 파일): Worker `factoriopedia`, `compatibilityDate: 2026-12-01`, `domains: ['factoriopedia.mirma.cc']`, `assets: { htmlHandling: 'auto-trailing-slash', notFoundHandling: '404-page' }`. 커스텀 도메인이 있으면 workers.dev는 기본으로 꺼진다.
- `vite.config.ts`: `adapter({ fallback: '404.html' })`. 알 수 없는 경로는 Cloudflare가 `build/404.html`을 404 상태로 돌려주고, SvelteKit 오류 페이지가 그려진다.
- `package.json`
  - 스크립트 `deploy`(`vite build && cf deploy build`)를 추가했다.
  - devDependency `cf`(설치된 버전 1.3.0)와 `"license": "MIT"`를 추가했다.
- `LICENSE`(새 파일): MIT. 게임 데이터·아이콘(© Wube Software, 비공식 팬 프로젝트)과 Titillium Web 폰트(OFL)는 제외한다고 적었다.
- `README.md`: 배포 절과 라이선스 절을 추가했다.
- `.prettierignore`: `/docs/`를 추가했다. prettier가 md 표의 칸 너비를 맞추느라 손으로 쓴 문서를 바꾸는 것을 막는다.
- `bun run format`으로 코드 15개 파일의 포맷을 정리했다(동작 변화 없음, `bun run data` 결과 `pedia.json`이 바이트 단위로 같음을 확인).
- git: 첫 커밋 `12c06e5`(1328개 파일). `gh repo create hoya82/factoriopedia --public`(설명과 홈페이지 URL 포함)으로 만들고 main에 push했다.
- Cloudflare: `bun run deploy`로 배포했다. 자산 2229개 중 1890개를 올렸고(339개는 이미 있음), 커스텀 도메인 `factoriopedia.mirma.cc`가 연결됐다. 버전 ID는 `c96fa59e-2561-42dc-9167-d015c1df8bc1`이다.

## 검증

- 배포 전 확인
  - `bun run lint`, `bun run check`(0 errors / 0 warnings), `bun run build`가 모두 통과했다.
  - `cf deploy build --dry-run`도 통과했다(파일 2252개 인식, 업로드 없음).
- `curl`로 확인한 응답
  - 도메인 연결 직후 첫 요청만 500이었고, 15초 뒤부터 정상이다.
  - `/`, `/item/iron-plate`, `/fluid/water`, `/recipe/advanced-oil-processing`, `/tech?t=automation`, 아이콘 webp는 모두 200이다.
  - `/item/iron-plate/`는 307로 슬래시 없는 주소로 이동한다.
  - `/no-such-page`와 `/item/no-such-item`은 404 상태에 404.html 본문이 나온다.
- Windows Chrome으로 실사이트를 확인했다.
  - 검색("assembling machine 3" + Enter)으로 아이템 페이지로 이동했고, 품질 표 4행이 나왔다.
  - 기술 트리에서 Automation을 클릭하니 URL과 상세 패널이 정상이다.
  - 404 경로에서 SvelteKit 오류 페이지("404 / Unknown item")가 나온다.
  - 아이템 페이지에서 화면에 보이는 이미지 76개가 모두 로드됐고, 4xx 응답과 요청 실패는 없다.

## 남은 고려사항

- 404 페이지는 SvelteKit 기본 오류 화면이라 스타일이 없다(상단 바만 있음). `src/routes/+error.svelte`로 게임풍 프레임을 입힐 수 있다.
- 데이터 갱신(게임 업데이트) 후에는 로컬에서 `bun run dump` → `bun run data` → 커밋·push → `bun run deploy` 순서로 한다. 배포는 push와 별개라 둘 중 하나를 빠뜨리지 않도록 주의한다.
- 전역 `cf`는 1.1.0, 프로젝트 devDependency는 1.3.0이다. 스크립트는 로컬 것을 쓴다. 전역은 `cf self-update`로 맞출 수 있다.
- 공개 저장소의 커밋 작성자는 로컬 git config의 이름·이메일이다.
- 아이콘과 게임 데이터는 Wube Software 저작물이다. 비슷한 팬 도구들도 게임 에셋을 쓰지만, 권리자 요청이 있으면 내려야 한다.
