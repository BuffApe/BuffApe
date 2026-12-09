<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>오픈 소스 · 풀스택 · 락인 없음</b></sub>

# 여러분의 스택은 얼마나 Buff한가요?

### 근육을 갖춘 오픈 소스 앱 빌더.

Claude Code, Codex, OpenCode에게 기반이 되는 풀스택을 주세요. 웹, iPhone, Android용 프로덕션 수준의 앱과 운영을 위한 관리자 대시보드까지. TypeScript 코드베이스 하나. 모두 여러분의 것입니다.

<table>
<tr>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>웹</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS 및 Android</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>관리자 대시보드</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>여러분의 서버</b></td>
</tr>
</table>

**여러분의 에이전트. 여러분의 코드. 여러분의 데이터. 여러분의 규칙.**

[웹사이트](https://buffape.com) · [빠른 시작](#빠른-시작) · [문서](docs/README.md) · [예시: Reach](https://github.com/buffape/reach) · [토론](https://github.com/buffape/buffape/discussions)

[English](README.md) · [中文](README.zh-CN.md) · [日本語](README.ja.md) · 한국어 · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Türkçe](README.tr.md) · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![라이선스](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="스튜디오가 작은 과외 앱을 여섯 단계로 만드는 모습: 브리프, 첫 변경이 담긴 계획, 조사한 경쟁 앱 옆에 놓인 세 화면의 디자인, 승인한 프로토타입 써 보기, 그것을 바탕으로 한 빌드, 그리고 사람을 기다리는 릴리스.">
</picture>

이 저장소에는 앱 빌더 전체가 들어 있습니다: 스튜디오, `ape` CLI, 관리 콘솔, 패키지. 에이전트는 빈 폴더가 아니라 모든 앱에 필요한 부품에서 시작합니다.

## 승인한 그대로 출시됩니다

- **조사:** 에이전트가 고객이 지금 쓰는 앱을 살펴보고, 그 옆에 여러분의 디자인을 나란히 보여 줍니다.
- **작동:** 프로토타입이 곧 앱입니다. 샘플 데이터로 실제로 돌아가고, 앱이 저장할 데이터 모델도 함께 갖췄습니다.
- **유지:** 빌드는 승인한 화면을 그대로 출시합니다.

[프로토타입의 작동 방식 →](docs/PROTOTYPE.md) (영어)

## 왜 BuffApe인가

- **코드를 쓸 필요가 없습니다.** 원하는 것을 평소 말로 설명하면 에이전트가 계획하고, 디자인하고, 만들고, 테스트합니다.
- **자동 운전이든, 직접 운전이든.** 에이전트가 알아서 테스트와 병합까지 끝내게 두거나, 모든 단계를 직접 승인하세요. 계획은 여러분이 승인하고, 릴리스와 돈이 드는 일은 언제나 여러분을 기다립니다.
- **내부에는 엔터프라이즈급 개발 수명 주기.** 모든 변경은 병합 전에 계획되고, 테스트되고, 검토됩니다. 새 화면은 먼저 프로토타입으로 만들고, 그다음 health check, 백업, 롤백과 함께 staging과 프로덕션에 출시합니다.

**Lovable, Bolt, Replit의 헤비급 오픈 소스 대안.** Lovable, Bolt, Replit, v0를 포함해 [우리가 비교한 AI 앱 빌더 열 곳 중 어디도](https://buffape.com/compare) 주지 않는 것:

- **관리 콘솔을 갖춘 웹, iPhone, Android 앱**을 하나의 코드베이스로: 사용자, 역할, 2단계 로그인, 감사 로그, 지원 받은편지함, 결제, 번역.
- **빌더 전체를 내 컴퓨터에서 무료로.** Apache-2.0 오픈 소스이며, 따로 빌릴 것이 없습니다.
- **내 AI 요금제 그대로.** 빌더의 크레딧이 아니라, 이미 결제하고 있는 구독으로 Claude Code, Codex, OpenCode를 씁니다. BuffApe는 AI 로그인 정보를 절대 요구하지 않습니다.

## 빠른 시작

Node 24.16 이상, pnpm 9(`npm install -g pnpm@9`), Git, 실행 중인 Docker가 필요합니다.

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

그다음 `pnpm ape ui`로 스튜디오를 엽니다. 에이전트는 `npm create --yes @buffcore@latest my-app -- --json`을 사용하며, JSON 한 줄과 다음에 실행할 명령으로 응답합니다.

**상태:** 정식 출시 전, 0.8 버전입니다. 처음부터 끝까지 작동하지만 버전마다 아직 바뀝니다. 각 릴리스의 업그레이드 안내와 알려진 문제는 [변경 기록](CHANGELOG.md)에 있습니다.

## 들어 있는 것

- **모든 앱에 필요한 부품.** 로그인과 역할, 결제, 이메일, 파일 저장소, 백그라운드 작업, 관리 콘솔, 영어와 스페인어.
- **필요한 것만 사용.** 기능은 계획에서 켤 때까지 꺼져 있고, 꺼진 기능은 빌드에 들어가지 않습니다.
- **내 서버에 배포.** `ape server setup`이 기본 Ubuntu 서버를 준비하고, `ape deploy`가 그 서버에 출시합니다.

## 기술 스택

처음부터 끝까지 현대적인 TypeScript 스택으로, 첫 사용자부터 실제 트래픽까지 다시 쓰지 않고 성장하도록 만들었습니다.

| 계층 | 구성 |
|---|---|
| **언어** | Node.js 24 LTS 위의 TypeScript(strict), 데이터베이스부터 휴대폰까지 |
| **API** | Fastify 5. 서버와 클라이언트가 공유하는 Zod 4 스키마, 그리고 이 스키마로 만든 OpenAPI 명세 |
| **실시간** | 실행하는 API 인스턴스 수와 상관없이 WebSockets: Redis 8이 각 메시지를 해당 소켓을 가진 인스턴스로 전달하며, 유실도 중복도 없습니다 |
| **데이터** | PostgreSQL 18. 임베딩용 pgvector와 내장 전문 검색; MikroORM 7 마이그레이션, up과 down 모두 |
| **백그라운드 작업** | Postgres 안의 큐(`SKIP LOCKED`): 작업은 그 작업을 만든 쓰기와 함께 커밋되고, 여러 worker가 안전하게 나눠 처리합니다 |
| **앱** | Expo와 React Native, React 19: iOS, Android, 웹을 하나의 코드베이스로. 관리 콘솔은 React와 Vite |
| **로그인** | Better Auth: passkey, 2단계 인증, Apple과 Google, 그리고 MCP로 연결하는 다른 앱과 AI 에이전트를 위한 OAuth 2.1 |
| **파일** | S3 호환 스토리지라면 무엇이든 |
| **AI** | 모든 모델 호출은 하나의 `ai` 모듈로, 뒤에는 Anthropic, OpenAI, Google; 모델 변경은 설정 하나 |
| **운영** | 어떤 Linux 서버에서든 Docker와 Caddy, HTTPS; health check, 구조화된 로그, 백업, 롤백 내장 |

모든 제공자는 인터페이스 뒤에 있어 어디에도 묶이지 않으며, 전부 여러분이 소유한 서버에서 돌아갑니다.

## 실행하기

| 주소 | 내용 |
|---|---|
| `http://127.0.0.1:4400` | API, 그리고 `/dev/emails`의 개발용 이메일 |
| `http://127.0.0.1:4401` | 관리 콘솔. `owner@example.test` / `owner-dev-password`로 로그인 |
| `http://127.0.0.1:4402` | 웹 앱. `member@example.test` / `member-dev-password`로 로그인 |
| `http://127.0.0.1:4410` | 스튜디오, `pnpm ape ui`로 실행 |

이 계정들은 개발용 샘플 계정입니다. 에이전트로 앱을 만들려면 먼저 내 컴퓨터에서 에이전트에 로그인하세요: `claude auth login` 또는 `codex login`. 그다음 [시작 가이드](docs/GETTING_STARTED.md)를 따르거나, [튜토리얼](docs/TUTORIAL.md)로 첫 기능을 만들어 보세요(영어).

## BuffApe로 만든 앱

<a href="https://github.com/buffape/reach">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/reach-dark.webp">
    <img src=".github/readme/reach-light.webp" width="800" alt="BuffApe Reach의 공유 받은편지함. 프로토타입 화면이며 샘플 데이터를 사용합니다.">
  </picture>
</a>

**[BuffApe Reach](https://github.com/buffape/reach)** 는 창업자와 작은 팀을 위한 이메일입니다: 공유 받은편지함, 가입한 사람들에게 보내는 소식, 그리고 메일을 분류하고 초안을 써 주는 AI. 우리는 이것을 BuffApe로, 공개적으로 만들고 있습니다. 프로토타입이 곧 같은 앱이며, 925개 장면을 각각 라이트와 다크 모드에서 확인했습니다. [샘플 레코드](https://github.com/buffape/reach/tree/main/prototype/data)가 빌드가 따르는 데이터 모델입니다.

## 함정은 없나요?

없습니다. BuffApe는 Apache-2.0의 무료 오픈 소스입니다. 나중에 나올 BuffApe Cloud는 서버를 직접 운영하고 싶지 않은 분들을 위해 저희가 대신 운영하는 BuffApe입니다. 어느 쪽이든 BuffApe는 계속 무료이고 열려 있습니다.

## 다음 계획

다음에 만들 것들을 이 순서대로 소개합니다. 세 가지 모두 이 저장소에 Apache-2.0으로 무료로 들어옵니다.

<sub><b>진행 중</b></sub>

### 이미 좋아하는 에이전트로 만드세요

좋아하고 이미 비용을 내고 있는 에이전트를 쓰세요. 더 좋은 에이전트가 나오면 코드를 옮기지 않고 바꿀 수 있습니다. 작업마다 다른 에이전트를 맡길 수도 있습니다. 하나는 계획하고, 다른 하나는 만들고, 세 번째는 결과를 검토합니다.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/agents-dark.webp">
  <img src=".github/readme/agents-light.webp" width="820" alt="코딩 에이전트 20개. Claude Code, Codex, OpenCode는 지금 바로 쓸 수 있고, GitHub Copilot CLI, Cursor, Gemini CLI, Antigravity, Amp, Cline, Kilo Code, Goose, Kiro CLI, Qwen Code, Kimi Code, Auggie, Factory Droid, Qoder CLI, CodeBuddy Code, Grok Build, Muse Code는 곧 지원됩니다.">
</picture>

Claude Code, Codex, OpenCode는 지금 바로 쓸 수 있습니다. 나머지는 개방형 Agent Client Protocol(ACP)로 연결되며, 저희가 직접 테스트했는지 각각 분명하게 표시합니다.

<sub><b>다음 차례</b></sub>

### 사이트, 블로그, 문서를 에이전트가 운영합니다

캠페인마다 랜딩 페이지, 블로그, 문서를 앱 고유의 디자인으로, 앱의 데이터베이스에 담습니다. 에이전트로 만들고, 에이전트로 운영하세요.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/content-dark.webp">
  <img src=".github/readme/content-light.webp" width="1232" alt="샘플 제품 Riverbend Dental의 고유한 디자인: 봄 캠페인 랜딩 페이지, 블로그 글, 도움말 문서.">
</picture>

- **모든 페이지가 브랜드 그대로.** 에이전트가 블록과 템플릿을 한 번 디자인하면, 모든 페이지와 글과 문서가 그것으로 만들어집니다.
- **배포 없이 게시.** 관리자 대시보드에서 쓰고, 예약하고, 게시하세요. 모든 변경은 기록에 남습니다.
- **어떤 에이전트로든 운영.** 글 초안 작성, 문서 수정, 캠페인 페이지 오픈을 앱의 MCP를 통해 에이전트에게 맡기세요. 권한은 여러분이 준 만큼만입니다.
- **쉽게 찾아지는 콘텐츠.** 빠른 페이지, 사이트맵, 공유 카드, RSS, 그리고 AI 도구가 Markdown과 `llms.txt`로 읽는 문서.

<sub><b>계획됨</b></sub>

### 워크플로: 앱을 둘러싼 일을 자동화하세요

할 일을 한 문장으로 설명하세요. 경쟁사 추적, 잠재 고객 조사, 릴리스마다 가입 흐름 테스트. 에이전트가 워크플로를 만들고, 실제 데이터로 테스트하고, 켜기 전에 여러분에게 묻습니다.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/workflows-dark.webp">
  <img src=".github/readme/workflows-light.webp" width="1232" alt="실제 데이터로 하는 워크플로 테스트 실행(샘플 데이터를 쓴 프로토타입): 그래프가 단계별로 켜지고, 14개 항목이 사람을 기다리며, AI 단계 하나가 설정, 결과, 걸린 시간, 비용을 보여 줍니다.">
</picture>

- **결과는 여러분의 앱으로.** 다른 도구의 대시보드가 아니라 앱 자체의 테이블, 차트, 화면에 들어갑니다.
- **믿을 수 있을 때까지는 수동으로.** 어떤 단계든 여러분의 승인을 기다리게 할 수 있습니다. 실행 기록으로 확인되면 스스로 돌아가게 하세요.
- **모든 실행을 한눈에:** 각 단계가 무엇을 읽고 만들었는지, 얼마나 걸렸고 얼마가 들었는지, 여러분이 정한 지출 한도 안에서.

저장소에 별표를 눌러 소식을 받아 보거나, 이것으로 무엇을 만들고 싶은지 [토론](https://github.com/buffape/buffape/discussions/categories/ideas)에서 알려 주세요.

## 문서

문서는 영어로 되어 있습니다: [프로세스](docs/PROCESS.md), [프로토타입](docs/PROTOTYPE.md), [아키텍처](docs/ARCHITECTURE.md), [기능과 모듈](docs/FEATURES.md), [확장](docs/EXTENSIONS.md), [스튜디오](docs/WORKBENCH.md), [릴리스와 업그레이드](docs/RELEASES_AND_UPGRADES.md). [전체 문서](docs/README.md) · 에이전트용: [llms.txt](llms.txt)

## 기여하기

저희는 리뷰할 시간이 많지 않은 작은 팀입니다. 작은 수정은 언제든 환영합니다. 기능을 제안하려면 먼저 [토론](https://github.com/buffape/buffape/discussions/categories/ideas)을 열어 주세요. 그래야 누구의 작업도 헛되지 않습니다. 커밋에는 서명해 주세요(`git commit -s`). 설정 방법과 규칙은 [CONTRIBUTING.md](CONTRIBUTING.md)에 있습니다. 질문은 [토론](https://github.com/buffape/buffape/discussions)이나 [Discord](https://discord.gg/5fwtff8hAX)에 남겨 주세요.

시작하는 데 도움이 필요하신가요? [무료 설정 통화를 예약](https://buffape.com/call)하시면 함께 설정해 드립니다.

## 보안

취약점은 공개 이슈가 아니라 비공개로 알려 주세요: [SECURITY.md](SECURITY.md)를 참고하세요.

## 라이선스

[Apache-2.0](LICENSE). © 2026 BuffApe.

## 상표와 포크

라이선스는 코드에 적용되며, 이름에는 적용되지 않습니다. "BuffApe"와 유인원 마크는 BuffApe의 상표입니다. 자유롭게 포크하되, 포크에는 고유한 이름을 붙여 주세요: [TRADEMARK.md](TRADEMARK.md).
