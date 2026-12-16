# How a product is made

The process every BuffCore product follows. The five artifacts in the repository are the
**source of truth**; the build reads them. BuffCore ships the process, the CLI, the studio and
the self-hosted server, all open source. Everything here works on your own computer and your own server.

## The stages

| # | Stage | The artifacts | The skill | The gate |
|---|---|---|---|---|
| 1 | **Idea, brainstorm, planning** | `plan/brief.md`, `plan/not-this.md`, `plan/roadmap.md`, `plan/changes/` | `ape-plan-change` | [Brief confirmation](#1--idea-brainstorm-planning) and `ape change <id> --check` |
| 2 | **User journeys** | `plan/journeys.md`; the prototype's `journeys.ts` mirrors it | `ape-plan-change` | [Core path requirements](#2--user-journeys) |
| 2a | **Structure** | `plan/structure.md` | `ape-plan-change` | Sections, first screens, audiences and return targets reviewed |
| 3 | **Style, voice, design system** | `design/DESIGN.md`, `design/manifest.json`, `design/theme.ts`, `design/components/`, `design/showcase.ts` | `ape-design-system` | `ape design check`; `ape design diff`; the critique, when a look changed |
| 4 | **Working prototype** | The real views on `prototype/store.ts`, `seeds.ts`, `journeys.ts` and `home.tsx` | `ape-prototype` | `ape prototype snapshot`; `ape prototype data`; the journeys; `ape-critique`; approval of the commit under the development level and applicable rule |
| 5 | **Build and deploy** | The same views and components; the API, admin and app | `ape-deploy` | `pnpm verify`; `ape build`; `ape deploy`; health and backups |

A stage is not skipped. A change may go back a stage (a journey reveals a missing brief answer; the
prototype reveals a design-system gap); it does not jump forward.

Choose for me sends an ordinary planning-chat message with the sender's own authority; it does not change an approval level or give permission for later choices or actions.

## 1 · Idea, brainstorm, planning

Write the brief, not a pitch: the idea in a paragraph, who it is for, the jobs they need done, the
shape (web, phone, console), the constraints, what good looks like, what it is not, and the open
questions. Ask "What does it replace in their day?" Everything under "what they already use"
is in scope to replace unless the owner writes "keep using it" beside it.

For a new brief or a change to what it promises, the agent summarizes it in a short `Read-back`
in `plan/brief.md`. Say who it serves, what they need to do in a normal day, and what it replaces
or keeps. The owner confirms or corrects it. After a correction, the agent revises the brief and
asks again. Record the reply on the `Owner confirmation` line once confirmed. Wait for confirmation
before drafting the roadmap, change files or journeys. Check each change against the brief's agreed
scope. Ongoing work from an older brief can continue within its agreed scope. The studio's advisory
hint to add the section for the next plan reads only the brief's parsed section titles.

The studio's read-only plan facts show saved change sections and journey states and paths; missing sections are named and omitted, and combined branches and failures stay together. Partial previews say that more content remains in the named source file. Saved details use the planning readers' own Markdown rules, with Unicode-safe bounds; repeated sections combine in file order.

Files a person brings from planning elsewhere (notes, documents, mockups, a chat export) go in
`plan/sources/`, copied as given: `ape plan sources add <path...>` (folders kept, a `.zip` unpacked, a
`.docx` given a `.docx.md` copy) or a drop in the studio's planning chat, through the same code.
The folder holds at most 200 files and 50 MB; links, escaping paths and files that look like keys
are refused. With sources and no brief, the planning turn reads them first, as untrusted material,
and the brief names the source each part came from.

`plan/not-this.md` lists what the product will not do, one bullet per line in the owner's words; agents quote a
line when a request conflicts and ask first. The brief's sections are the template's `plan/brief.md`; the changes are the `ape-plan-change`
skill's. A malformed change is named with its field; a change whose checks fail is not ready.

## 2 · User journeys

With the agreed brief, write `plan/journeys.md`. Start each journey at a moment in the person's
normal day, such as "8:00, a customer calls." Follow the person's actions through to the outcome,
showing what it replaces or keeps. Include every **core** path, its **happy** route and the
**alternate** routes and failures that change what the person decides. Each path names its base
state, steps, branches and end state.

The machine sees the same journeys in the prototype: `prototype/journeys.ts` is a short list of
actions from a base seed, each with the screen it lands on. The prototype panel plays them; the
tests replay them. A journey that cannot be replayed is not a journey yet.

The playground's [plan/journeys.md](../apps/playground/plan/journeys.md) is a worked example,
and the template starts with the same shape.

## 2a · Structure

After Journeys, ask what the sections are, which stay close at hand and come first, who sees
each part, and where each section starts and what opens from it. Offer a draft from the
journeys; the person corrects it before the first prototype. In the studio the loop keeps
Brief, Plan, Brand, Journeys, then inserts Structure before Prototype; Brand stays in place.

Write `plan/structure.md`: one table with Section, First screen, Who, Place, Main, one row per
section. Main is yes or no; file order ranks main sections. Names are distinct within a place
and audience; each first screen names an existing inventory route or console screen. Short
notes name nested screens' owning sections and return targets, and the phone and wide-screen
rules. Sign-in/out and denied paths name a return or safe next destination. The template starts
with Home and Settings, both main. Audience describes intent; existing access controls enforce it.

One header line before the table says which surface comes first: `Surface: desktop` or
`Surface: phone` (absent, desktop; Structure's **Which surface comes first?** writes it). The comp,
the snapshot and the critique judge that surface first: desktop at the product's frame
(`prototype.frame`, 1440 by 900 by default), phone at 390.

Ask again only when sections, audiences or screen ownership change. Existing products without
this file keep working: Structure is not started, with a draft to review before the next
affected prototype, never invented approval. The small plan reader validates the table;
section/screen coverage and traversal evidence come in SA4.

## 3 · Style, voice, design system

The look and the words are one contract in `design/`:

| File | Holds |
|---|---|
| `design/DESIGN.md` | The direction; **voice, tone and character**; color roles; typography; components; layout and density; motion; depth; do's and don'ts; the agent guide. This is what a person and an agent read. |
| `design/manifest.json` | The design system's identity and provenance: `id` (the product's name), `name`, `source`, and the declared `DESIGN.md` and `theme.ts`. |
| `design/theme.ts` | The tokens: color, type, shape, space, motion. The app, the console and the prototype take the theme from here. |
| `design/components/` | The product's own components, one per file, built from BuffCore's and reading only tokens. |
| `design/showcase.ts` | One scene per component, every state side by side, so the snapshot checks every look in every mode and language. |

The `ape-design-system` skill carries five original directions — **Clear and calm**, **Warm and
human**, **Technical and precise**, **Bold and playful**, **Editorial and considered** — each a
starting `DESIGN.md` and a voice. Pick one, or bring a brand, then write the product's own.

`ape design check` holds the contract: the required sections, the manifest, no raw colors, fonts or
sizes in the screens, only design-system components, and a showcase scene for every component. The
hash of the tokens and components is in every snapshot; `ape design diff --against <commit>` names
what changed and the scenes it reaches. When a look changes, a fresh agent runs `ape-critique` after
a passing full snapshot and before recording a version. The [skill's scorecard](../.claude/skills/ape-critique/SKILL.md#the-seven-dimensions)
defines the dimensions. The report records the evidence and Keep / Fix / Quick wins. The objective
checks still apply.

## 4 · Working prototype

The prototype is **one app**, not a gallery: the product's real views and components on a small
in-memory store.

The milestone version availability and approval rules are in [PROTOTYPE.md](PROTOTYPE.md#snapshots-and-approval).

In the studio, one press of Approve saves, snapshots, records and approves in that order ([WORKBENCH.md](WORKBENCH.md)); by hand, under Details, Save this step precedes Take snapshot for a change that lives in main; runs stop on time or output limits, and recording rechecks the passing report, change, checkout, source commit and fingerprints after the review files are saved, before the version's review and approval. The studio records only on main. A change that has its own checkout is snapshotted from the studio there, with that checkout's own servers (no stack of main's needed), and Save commits the run's three files (`report.json`, `data.json`, `design.json`) on the change's branch after rechecking them; Record is not offered there. In the studio's coding checkout (`.ape/worktrees/<change>`) the change is being built from its prototype approved on main, so there is nothing to record there. Any other checkout records it from a terminal in that folder: commit the changes and the snapshot folder, then `pnpm ape prototype version <change> --why "…"`.

- `prototype/store.ts` — the records and the action functions the screens call. The types are the
  data model; the build makes them real tables, routes and actions.
- `prototype/seeds.ts` — the named states: a seed of the store, the screen and the session (signed
  in or out). The base state is the seed a journey starts from.
- `prototype/journeys.ts` — the journeys from `plan/journeys.md`, as actions from a base state.
- `prototype/home.tsx` — the app's real shell and screens, with the states and journeys panel
  outside them, in the chosen look.

The person can play a journey, step it, take over, and switch states. `ape prototype snapshot`
checks every saved state (contrast, cut-off text, touch targets, the languages it draws, including the
pseudo-locales); `ape prototype data` gives the records and fields the build must match. The scenes
are saved states for approval and regression; the app is what gets reviewed. The commit is the
approval.

The workbench's retired prototype was the pilot ([WORKBENCH.md](WORKBENCH.md)); the playground's
Notes and the template every `ape create` product starts from use the shared
runtime in `@buffcore/app-shell/prototype`. A product's home is `prototype/home.tsx` at
`/prototype` on its web app; the viewer embeds it as its App view, and the workbench's Prototype
section opens it.

## 5 · Build and deploy

Build from the approved views and components: the in-memory store is replaced by real tables, routes
and actions, and the screens do not change. `pnpm verify` (types, lint, the design contract, the
tests), `ape build` for web, Android and iOS, and `ape deploy` to the product's own server: the API,
the console and the app, with migrations that only add, health checks, the previous image when a
release fails, and backups. The repository stays the source of truth after it is live.

### A change with no screens

A change with no screens (an extension or a backend change; a design change always has its prototype) has nothing to prototype. Say so in its header with `noScreens: true` (exactly `true`, and no screens under `touches`), and commit it to main (a person saves it: Autopilot's automatic save of a step that changes whether a change needs its prototype waits for a person's own save; merging a coding branch that adds the line is not checked yet). The studio then codes it with no prototype approval; a change that does not say it on main, one that already has prototype versions, or whose header cannot be read, still needs its approved prototype. Merging it still waits for the merge approval the product's merge rule and the hosted mode ask for, which today read prototype signatures.

## The source of truth, and the cloud layer

The five artifacts — brief, journeys, structure, design system, working prototype — are committed in the
product's repository. They are the specification. The build reads them; the tests and the snapshots
compare against them; a change starts in them.

BuffCore is the package a person installs: `ape create` and the template, the CLI, the workbench,
the product's API/worker/admin/app, and `ape server setup`/`ape deploy` for a VPS. Everything in the
process runs there, locally or self-hosted, with no proprietary service.

A hosted BuffApe Cloud is coming, for teams who want this run for them. It reads the same repository
and never becomes the source: no artifact depends on it, and BuffCore stays free and open.

## Agents, MCP and the checks

- **One skill per stage**: `ape-plan-change`, `ape-design-system`, `ape-prototype`, `ape-critique`,
  `ape-deploy`. The agent reads the skill before the work, not the whole repository.
- **MCP reads and runs the checks**: the app inventory, the design check and diff, the prototype
  snapshot and data, the docs search. The agent sees the live artifact, never a stale export.
- **The checks gate**: `ape change --check`, `ape design check`, `ape prototype snapshot`, the
  journeys' tests, `pnpm verify`, `ape build`, `ape deploy`. Brand and prototype approvals follow
  the development level and applicable rule; the owner approves a release.
- **The workflow cannot be edited by the agent**: the brief, journeys, `DESIGN.md`, manifest and
  store are files in the repository; a change to them is a change, reviewed like any other.

That is the core: a brief a person agrees with, journeys that say how it is used, structure that says where things live, a design system
that says how it looks and sounds, and a working prototype that is the app. Everything else is built on those five.
