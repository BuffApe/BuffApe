# 튜토리얼: 첫 기능 만들기

> 이 문서는 해시가 6d15f9cf인 [docs/TUTORIAL.md](TUTORIAL.md)를 번역한 것입니다.

[English](TUTORIAL.md) · [简体中文](TUTORIAL.zh-CN.md) · [日本語](TUTORIAL.ja.md) · **한국어** · [Français](TUTORIAL.fr.md) · [Português (Brasil)](TUTORIAL.pt-BR.md) · [Türkçe](TUTORIAL.tr.md) · [Русский](TUTORIAL.ru.md)

작은 과외 앱을 만들고 기능 하나를 넣습니다: **회원이 수업을 예약한다**. 그 과정에서 BuffApe의 변경이 거치는 모든 단계를 써 봅니다: 브리프, 계획한 변경, 내가 승인하는 프로토타입, 빌드, 점검, 그리고 배포.

각 단계에는 두 가지 방법이 있습니다: **에이전트와 함께**(Claude Code나 Codex, 스튜디오의 채팅이나 터미널에서)와 **직접**. 에이전트는 나도 읽을 수 있는 같은 스킬을 따르므로 두 방법을 섞어 써도 됩니다.

먼저 [시작하기](GETTING_STARTED.md)를 한 번 끝까지 따라 해서 Node, pnpm, Docker를 준비해 두세요.

## 1 · 제품 만들기

```sh
npm create @buffcore@latest tutor -- --example
cd tutor
pnpm bootstrap
pnpm dev
```

`--example`은 참고 기능 `tasks`를 넣습니다. 테이블 하나, 회원과 운영자용 라우트, 콘솔 화면과 앱 화면 하나씩으로 되어 있고, 영어와 스페인어를 지원하며 테스트도 있습니다. `lessons`도 같은 방식으로 만들 테니, 본보기로 열어 두세요: `apps/api/src/modules/tasks/`.

앱은 http://127.0.0.1:4402(`member@example.test` / `member-dev-password`)에서, 콘솔은 http://127.0.0.1:4401(`owner@example.test` / `owner-dev-password`)에서 여세요. 다른 터미널에서 스튜디오를 엽니다:

```sh
pnpm ape ui
```

## 2 · 브리프 쓰기

브리프는 이후의 모든 결정을 비춰 보는 한 페이지입니다. `plan/brief.md`를 열고 질문을 답으로 바꾸세요. 이 튜토리얼에서는:

```markdown
## The idea
가정에서 선생님과 1:1 수업을 예약하는 작은 과외 서비스.

## Who it is for
자녀의 수업을 예약하는 부모. 중복 예약이나
확정되지 않은 예약은 용납하지 않는다.

## The jobs
1. 비어 있는 수업 시간을 본다.
2. 하나를 예약하고 내 예약에서 확인한다.
3. (선생님) 가르칠 수 있는 시간을 게시한다.
```

**에이전트와 함께:** 스튜디오의 채팅에서 "작은 과외 서비스의 브리프를 쓰는 걸 도와줘"라고 요청하세요. 에이전트가 질문을 하면서 나와 함께 `plan/brief.md`를 씁니다.

제품이 하지 않을 일도 `plan/not-this.md`에 적어 두세요(예: "첫 마일스톤에는 결제 없음"). 에이전트는 계획한 모든 변경을 이 두 파일과 대조해 점검합니다.

## 3 · 변경 계획하기

변경은 `plan/changes/` 안의 파일 하나입니다. `plan/roadmap.md`에 마일스톤을 추가하세요:

```markdown
## Families can book a lesson
부모가 비어 있는 시간을 보고 하나를 예약한다.

- C-001 Lesson booking
```

그런 다음 `plan/changes/C-001-lesson-booking.md`를 만듭니다:

```markdown
---
id: C-001
title: Lesson booking
milestone: Families can book a lesson
type: feature
dependsOn: []
touches:
  modules: [lessons]
  screens: ['/lessons', Lessons]
  tables: [lesson]
  services: []
doneWhen:
  - pnpm verify
  - pnpm ape prototype snapshot --scene lessons
---

## Goal
회원이 비어 있는 수업 시간을 보고 하나를 예약한다. 운영자는 시간을 게시한다.

## Scope (what it uses, what it builds)
로그인과 역할을 쓴다. `lessons` 모듈, 앱 화면 하나, 콘솔 화면 하나를 만든다.

## Screens
앱의 Lessons 화면: 빈 시간, 예약 버튼, 내 예약. 콘솔의 Lessons 화면.

## What the person using it will ask
"내 수업이 확정됐나요?" "내가 예약한 걸 볼 수 있나요?"

## Data
수업: 시작 시간, 길이, 예약한 회원(비어 있으면 없음).
```

점검해 보세요:

```sh
pnpm ape change           # 모든 변경을 보여 주고, 헤더에 문제가 있으면 알려 줌
pnpm ape change C-001     # 이 변경, 그 브랜치, 건드리는 것(새것 또는 기존 것)
```

**에이전트와 함께:** "브리프에서 첫 마일스톤을 계획해 줘." 에이전트가 `ape-plan-change` 스킬로 로드맵과 변경 파일을 쓰고 같은 점검을 실행합니다.

## 4 · 화면을 프로토타입으로 만들기

BuffApe에서 화면은 만들기 전에 프로토타입으로 승인받습니다. 프로토타입은 제품의 **실제 뷰**를 샘플 데이터로 그리므로, 내가 승인한 화면이 그대로 출시됩니다. 프로토타입은 `prototype/`에 있습니다: 샘플 레코드는 `store.ts`, 이름 붙은 상태는 `seeds.ts`, 여정은 `journeys.ts`에 있습니다.

**에이전트와 함께:** "C-001의 화면을 프로토타입에 그려 줘." 에이전트는 `ape-prototype` 스킬을 따릅니다: `apps/app/src/screens/`와 `apps/admin/src/`에 화면마다 뷰를 만들고, store에 샘플 수업을 넣고, 상태마다 장면을 만듭니다(빈 시간 있음, 하나 예약됨, 남은 시간 없음).

**직접:** tasks의 뷰(`apps/app/src/screens/TasksView.tsx`, `apps/admin/src/TasksScreen.tsx`)를 `LessonsView.tsx`와 `LessonsScreen.tsx`로 복사하고, `prototype/store.ts`에 `lessons` 목록을 추가하고, tasks의 장면 옆에 장면을 추가하세요.

그다음 스냅샷을 찍습니다(`pnpm dev`가 실행 중인 상태에서):

```sh
pnpm ape prototype snapshot --scene lessons
```

각 장면을 라이트와 다크로 찍고 프로토타입의 점검을 실행합니다(점검 목록은 [프로토타입](PROTOTYPE.md)에 있습니다). 스튜디오의 Prototype 페이지에서 사진을 보세요. 괜찮으면 버전을 기록하고 승인합니다:

```sh
pnpm ape prototype version C-001
pnpm ape prototype approve C-001
```

승인은 사람이 합니다: `approve`는 내 터미널에서만 실행되고, 에이전트의 터미널에서는 절대 실행되지 않습니다.

## 5 · 만들기

이제 승인한 뷰를 실제 데이터에 연결합니다. 단계는 다음과 같고, 각각 `tasks` 파일을 본보기로 삼습니다:

1. **엔터티:** `apps/api/src/modules/lessons/entity.ts`, `lesson` 테이블(`apps/api/src/modules/tasks/entity.ts`).
2. **매니페스트:** `apps/api/src/modules/lessons/manifest.ts`, 그리고 모듈을 `apps/api/src/app.ts`에 추가합니다.
3. **마이그레이션:** `pnpm ape migrate create lessons init`, 그 `up`과 `down`을 읽은 뒤 `pnpm ape migrate`.
4. **계약:** `contract.ts`, 수업을 Zod 객체로 만들고 동작(목록, 예약, 게시)마다 라우트 하나.
5. **라우트와 역할:** `routes.ts`. 회원은 빈 수업만, 그리고 자기 자신을 위해서만 예약할 수 있습니다. 게시에는 운영자 역할을 지정합니다.
6. **콘솔 화면:** 라우트로 `LessonsScreen`에 데이터를 주고 `apps/admin/src/main.tsx`에 등록합니다.
7. **앱 화면:** 라우트 `apps/app/src/app/lessons.tsx`가 `LessonsView`에 데이터를 줍니다. Home에서 여기로 연결합니다.
8. **문구:** 모든 문자열은 `t()`를 거치고, 영어(`en.ts`)와 스페인어(`es.json`)로 씁니다.
9. **테스트:** 각 라우트를 누가 호출할 수 있는지, 거절되는 예약(이미 찬 시간), 그리고 뷰.

**에이전트와 함께:** "C-001을 만들어 줘." 에이전트는 `ape-add-feature` 스킬에 따라 같은 열 단계를 밟고 아래 점검을 실행합니다.

## 6 · 점검하기

```sh
pnpm ape change C-001 --check   # 이 변경의 doneWhen 명령 실행
pnpm ape manifest               # lessons 모듈과 그 라우트, 역할, 화면
pnpm verify                     # 타입 검사, lint, 테스트
```

스튜디오가 완료로 보여 주는 것은 에이전트의 말이 아니라 이 점검에서 나옵니다. 변경의 id를 트레일러에 넣어 커밋하면 스튜디오가 작업을 변경에 연결합니다:

```sh
git add -A
git commit -m "feat: lesson booking" -m "Change: C-001"
```

http://127.0.0.1:4402의 앱에서 수업을 예약해 동작을 확인해 보세요.

## 7 · 배포하기

SSH로 접속할 수 있는 기본 Ubuntu 서버(24.04 이상)와 그 서버를 가리키는 도메인이 필요합니다. 여기서는 서버가 `deploy@203.0.113.10`입니다.

```sh
pnpm ape server setup deploy@203.0.113.10   # Docker, HTTPS, 방화벽, Postgres, Redis, 백업
pnpm ape deploy deploy@203.0.113.10         # 커밋에서 빌드, 백업, 마이그레이션, 재시작, 상태 점검
```

새 버전이 상태 점검을 통과하지 못하면 `ape deploy`가 이전 버전으로 롤백합니다. 첫 배포가 끝나면 제품의 `README.md`("On a server")에 적힌 대로 첫 소유자를 만들고 이메일 서비스를 켜세요.

배포는 사람이 하는 단계로 남겨 두세요: 빌드와 점검은 에이전트에게 맡기고, `ape deploy`는 직접 실행하세요.

## 다음으로

- [제품을 만드는 방법](PROCESS.md): 다섯 단계 전체.
- [기능](FEATURES.md): 결제, AI, 푸시, 분석 등, 모두 `pnpm ape enable` 하나로.
- [확장](EXTENSIONS.md): 다른 사람이 쓴 패키지를 추가하거나 직접 쓰기.
- [프로토타입](PROTOTYPE.md)과 [스튜디오](WORKBENCH.md).
- [ID와 접근](IDENTITY_ACCESS.md): 계정, 역할, 권한.
