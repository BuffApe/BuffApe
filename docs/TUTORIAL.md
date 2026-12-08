# Tutorial: your first feature

**English** · [简体中文](TUTORIAL.zh-CN.md) · [日本語](TUTORIAL.ja.md) · [한국어](TUTORIAL.ko.md) · [Français](TUTORIAL.fr.md) · [Português (Brasil)](TUTORIAL.pt-BR.md) · [Türkçe](TUTORIAL.tr.md) · [Русский](TUTORIAL.ru.md)

You will make a small tutoring app and give it one feature: **members book a lesson**. On the way you will use every stage a BuffApe change goes through: the brief, a planned change, a prototype you approve, the build, the checks and a deploy.

Each step shows two ways: **with an agent** (Claude Code or Codex, in the studio's chat or your terminal) and **by hand**. The agent follows the same skills you can read, so you can mix the two.

Before you start, finish [Getting started](GETTING_STARTED.md) once, so Node, pnpm and Docker are ready.

## 1 · Make the product

```sh
npm create @buffcore@latest tutor -- --example
cd tutor
pnpm bootstrap
pnpm dev
```

`--example` adds the reference feature, `tasks`. It is one table, routes for members and operators, a console screen and an app screen, in English and Spanish, with tests. You will build `lessons` the same way, so keep it open as a model: `apps/api/src/modules/tasks/`.

Open the app at http://127.0.0.1:4402 (`member@example.test` / `member-dev-password`) and the console at http://127.0.0.1:4401 (`owner@example.test` / `owner-dev-password`). In another terminal, open the studio:

```sh
pnpm ape ui
```

## 2 · Write the brief

The brief is one page that every later decision is tested against. Open `plan/brief.md` and replace the prompts with answers. For this tutorial:

```markdown
## The idea
A small tutoring service where families book one-to-one lessons with a tutor.

## Who it is for
Parents booking lessons for their children. They will not tolerate double bookings
or a booking that is not confirmed.

## The jobs
1. See the lesson times that are free.
2. Book one, and see it in my bookings.
3. (Tutor) Publish the times I can teach.
```

**With an agent:** in the studio's chat, ask "Help me write the brief for a small tutoring service". The agent asks questions and writes `plan/brief.md` with you.

Also write what the product will not do in `plan/not-this.md` (for example: "No payments in the first milestone"). An agent checks every planned change against both files.

## 3 · Plan the change

A change is one file in `plan/changes/`. Add a milestone to `plan/roadmap.md`:

```markdown
## Families can book a lesson
A parent sees the free times and books one.

- C-001 Lesson booking
```

Then create `plan/changes/C-001-lesson-booking.md`:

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
A member sees the free lesson times and books one; an operator publishes times.

## Scope (what it uses, what it builds)
Uses sign-in and roles. Builds the `lessons` module, one app screen and one console screen.

## Screens
The app's Lessons screen: free times, a Book button, my bookings. The console's Lessons screen.

## What the person using it will ask
"Is my lesson confirmed?" "Can I see what I booked?"

## Data
A lesson: a start time, a length, and the member who booked it (empty while free).
```

Check it:

```sh
pnpm ape change           # every change, with any header problem named
pnpm ape change C-001     # this change, its branch, and what it touches (new or existing)
```

**With an agent:** "Plan the first milestone from the brief." It writes the roadmap and the change files with the `ape-plan-change` skill, and runs the same checks.

## 4 · Prototype the screens

In BuffApe, a screen is approved as a prototype before it is built. The prototype renders the product's **real views** with sample data, so the screens you approve are the ones that ship. The prototype lives in `prototype/`: the sample records in `store.ts`, named states in `seeds.ts`, the journeys in `journeys.ts`.

**With an agent:** "Draw the screens for C-001 in the prototype." It follows the `ape-prototype` skill: a view per screen in `apps/app/src/screens/` and `apps/admin/src/`, sample lessons in the store, and a scene for each state (free times, one booked, none left).

**By hand:** copy the tasks views (`apps/app/src/screens/TasksView.tsx`, `apps/admin/src/TasksScreen.tsx`) as `LessonsView.tsx` and `LessonsScreen.tsx`, add a `lessons` list to `prototype/store.ts`, and add the scenes beside the tasks ones.

Then take the snapshots (with `pnpm dev` running):

```sh
pnpm ape prototype snapshot --scene lessons
```

It screenshots each scene in light and dark and runs the prototype's checks ([The prototype](PROTOTYPE.md) lists them). Look at the pictures in the studio's Prototype page. When they are right, record a version and approve it:

```sh
pnpm ape prototype version C-001
pnpm ape prototype approve C-001
```

Approval is a person's: `approve` runs only in your own terminal, never in an agent's.

## 5 · Build it

Now wire the approved views to real data. The steps, each modelled on a `tasks` file:

1. **Entity:** `apps/api/src/modules/lessons/entity.ts`, the `lesson` table (`apps/api/src/modules/tasks/entity.ts`).
2. **Manifest:** `apps/api/src/modules/lessons/manifest.ts`, then add the module to `apps/api/src/app.ts`.
3. **Migration:** `pnpm ape migrate create lessons init`, read its `up` and `down`, then `pnpm ape migrate`.
4. **Contract:** `contract.ts`, the lesson as a Zod object and one route per action (list, book, publish).
5. **Routes and roles:** `routes.ts`. A member may book only a free lesson, and only for themselves; publishing names an operator role.
6. **Console screen:** feed `LessonsScreen` from the route and register it in `apps/admin/src/main.tsx`.
7. **App screen:** the route `apps/app/src/app/lessons.tsx` feeds `LessonsView`; Home links to it.
8. **Words:** every string through `t()`, in English (`en.ts`) and Spanish (`es.json`).
9. **Tests:** who may call each route, a refused booking (already taken), and the views.

**With an agent:** "Build C-001." It follows the `ape-add-feature` skill, the same ten steps, and runs the checks below.

## 6 · Check it

```sh
pnpm ape change C-001 --check   # runs the change's doneWhen commands
pnpm ape manifest               # the lessons module, its routes, roles and screens
pnpm verify                     # typecheck, lint, tests
```

What the studio shows as done comes from these checks, not from the agent's word. Commit with the change's id in a trailer, so the studio links the work to the change:

```sh
git add -A
git commit -m "feat: lesson booking" -m "Change: C-001"
```

Book a lesson in the app at http://127.0.0.1:4402 to see it work.

## 7 · Deploy it

You need a plain Ubuntu server (24.04 or later) that you can reach with SSH, and a domain pointing at it. Here the server is `deploy@203.0.113.10`.

```sh
pnpm ape server setup deploy@203.0.113.10   # Docker, HTTPS, a firewall, Postgres, Redis, backups
pnpm ape deploy deploy@203.0.113.10         # build from the commit, back up, migrate, restart, check health
```

If the new version fails its health check, `ape deploy` puts the previous one back. After the first deploy, make the first Owner and turn on an email service, as the product's own `README.md` describes ("On a server").

Keep deploys a person's step: let agents build and check, and run `ape deploy` yourself.

## Where to go next

- [How a product is made](PROCESS.md): the five stages in full.
- [Features](FEATURES.md): payments, AI, push, analytics and more, each one `pnpm ape enable`.
- [Extensions](EXTENSIONS.md): add packages others wrote, or write your own.
- [The prototype](PROTOTYPE.md) and [the studio](WORKBENCH.md).
- [Identity and access](IDENTITY_ACCESS.md): accounts, roles and rights.
