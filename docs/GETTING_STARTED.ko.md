# 시작하기

> 이 문서는 해시가 293b8f28인 [docs/GETTING_STARTED.md](GETTING_STARTED.md)를 번역한 것입니다.

[English](GETTING_STARTED.md) · [简体中文](GETTING_STARTED.zh-CN.md) · [日本語](GETTING_STARTED.ja.md) · **한국어** · [Français](GETTING_STARTED.fr.md) · [Português (Brasil)](GETTING_STARTED.pt-BR.md) · [Türkçe](GETTING_STARTED.tr.md) · [Русский](GETTING_STARTED.ru.md)

BuffApe로 제품을 만들고 10분 정도면 내 컴퓨터에서 실행해 볼 수 있습니다. 실행되면 [튜토리얼](TUTORIAL.md)에서 그 안에 첫 기능을 만듭니다.

## 필요한 것

- **Node 24.16 이상**과 **pnpm 9**(`corepack enable`을 실행하면 pnpm을 쓸 수 있습니다).
- **Docker**, 실행 중인 상태로. 개발하는 동안 제품의 Postgres, Redis, 파일 저장소가 여기서 돌아갑니다.
- **Git.**
- **내 컴퓨터에서 로그인한 코딩 에이전트**(시작할 때는 없어도 되고, 에이전트와 함께 만들 때 필요합니다): Claude Code(`claude auth login`) 또는 Codex(`codex login`). BuffApe는 에이전트의 로그인 정보를 절대 묻지 않습니다. 로그인 정보는 에이전트가 내 컴퓨터에 보관합니다.

## 제품 만들기

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

- `npm create`는 새 폴더 `my-app`을 만들고, 그 안에 제품과 첫 커밋을 넣습니다.
- `pnpm bootstrap`은 의존성을 설치하고, Docker에서 Postgres, Redis, 저장소를 시작하고, 마이그레이션을 적용하고, 시드 데이터를 불러옵니다.
- `pnpm dev`는 API, 관리 콘솔, 웹 앱을 핫 리로드로 실행합니다. 멈추려면 `pnpm stop`을 쓰세요.

첫 명령에 `-- --example`을 붙이면 API, 콘솔, 앱에 이미 연결된 작은 참고 기능(tasks)이 함께 들어옵니다: `npm create @buffcore@latest my-app -- --example`.

## 열어 보기

| 무엇 | 주소 | 로그인 정보 |
|---|---|---|
| 웹 앱 | http://127.0.0.1:4402 | `member@example.test` / `member-dev-password` |
| 관리 콘솔 | http://127.0.0.1:4401 | `owner@example.test` / `owner-dev-password` |
| API | http://127.0.0.1:4400 | — |
| 제품이 "보낸" 이메일 | http://127.0.0.1:4400/dev/emails | — |
| 스튜디오(`pnpm ape ui`) | http://127.0.0.1:4410 | — |

두 사람은 가상의 인물이며 모든 제품에서 같습니다. 처음 방문하면 콘솔이 소유자에게 인증 앱으로 2단계 로그인을 설정하도록 요청합니다.

포트는 100개 단위의 블록에서 나옵니다(기본값은 `44`, 즉 4400–4499). 이 컴퓨터의 다른 제품이 이미 쓰고 있는 블록은 만들 때 건너뛰므로, 두 번째 제품은 자기만의 블록을 받습니다. 직접 고르려면: `npm create @buffcore@latest other-app -- --block 45`.

## 스튜디오

```sh
pnpm ape ui
```

스튜디오는 제품의 `ape` 명령을 실행하고 각 결과를 보여 주는 한 페이지입니다: 스택, 계획, 디자인 점검, 프로토타입의 스냅샷, 빌드와 배포. 내 저장소에서 일하는 코딩 에이전트와의 채팅도 들어 있습니다. 자세한 내용은 [스튜디오](WORKBENCH.md)에 있습니다.

## 폴더에 들어 있는 것

```
my-app/
├─ apps/
│  ├─ api/        서버: 내 모듈이 BuffApe의 모듈과 나란히
│  ├─ admin/      관리 콘솔(React)
│  └─ app/        앱: 웹, iOS, Android(Expo)
├─ plan/          브리프, 여정, 구조, 계획한 변경
├─ design/        디자인 시스템: DESIGN.md, 테마, 내 컴포넌트
├─ prototype/     동작하는 프로토타입: 샘플 데이터, 여정, 장면
├─ infra/         개발용과 서버용 Docker
├─ buffcore.config.ts   제품의 설정: 기능, 역할, 에이전트
└─ AGENTS.md      모든 코딩 에이전트가 가장 먼저 읽는 규칙
```

코드는 온전히 내 것입니다. BuffApe는 `@buffcore/*` 패키지로 들어오고, `pnpm ape upgrade`가 새 릴리스로 옮겨 줍니다.

## 자주 쓰는 명령

| 명령 | 하는 일 |
|---|---|
| `pnpm dev` / `pnpm stop` | API, 콘솔, 앱 실행 또는 중지 |
| `pnpm verify` | 타입 검사, lint, 테스트. 커밋 전마다 하는 점검 |
| `pnpm ape ui` | 스튜디오 열기 |
| `pnpm ape change` | 계획의 변경 목록 보기. `pnpm ape change <id> --check`는 그 변경의 점검을 실행 |
| `pnpm ape prototype snapshot` | 프로토타입의 모든 장면을 라이트와 다크로 찍고 점검 |
| `pnpm ape enable <feature>` | 기능 켜기([기능](FEATURES.md) 참고) |
| `pnpm ape add <extension>` | 확장 추가([확장](EXTENSIONS.md) 참고) |
| `pnpm ape manifest` | 제품에 든 것 보기: 모듈, 라우트, 역할, 화면 |
| `pnpm ape deploy <server>` | `pnpm ape server setup`으로 준비한 서버에 배포 |

## 문제가 생기면

- **`pnpm bootstrap`이 Postgres나 Redis에 연결하지 못할 때:** Docker가 실행 중인지 확인하고 다시 실행하세요. `pnpm ape dev`가 응답하지 않는 서비스를 알려 줍니다.
- **포트가 이미 쓰이고 있을 때:** 다른 제품이나 프로그램이 그 블록을 쓰고 있습니다. `--block`으로 제품을 다시 만들거나 다른 쪽을 멈추세요.
- **Windows:** 최신 Docker Desktop과 WSL 2를 쓰세요.

## 다음

- [튜토리얼](TUTORIAL.md): 계획부터 배포까지, 첫 기능 만들기.
- [제품을 만드는 방법](PROCESS.md): 모든 변경이 거치는 다섯 단계.
- [기능](FEATURES.md): 켤 수 있는 것들.
