# AGENTS.md

Rules for anyone working in this repository, human or AI agent.

## Keep it simple

Efficient, fast, easy to understand and simple: that is what makes a product lovable. Add only what solves a real problem today, with the fewest moving parts. Complexity is the product's to add, one feature at a time.

## This is a BuffCore product

- **Who does what:** `plan/agents.md` names the default agent, work assignments and level; `ape who [work] --json` and MCP's `agents_who` read the same choices and safeguards.
- **Read what the task needs, not every document:** `buffcore.config.ts` (what's turned on), `ape mcp` or `pnpm ape manifest` (what exists), and the skill for the job (see Skills, below).
- **The plan is in `plan/`:** the milestones in `plan/roadmap.md`, one file per change in `plan/changes/`. Build a change on its branch (`change/C-012-sms-inbox`), with the `Change:` and `Task:` trailers on each commit; `pnpm ape change <id>` gives its context and `--check` runs its checks (the `ape-plan-change` skill).
- **The process is the source of truth:** the brief (`plan/brief.md`), the journeys (`plan/journeys.md`), the design system (`design/`) and the working prototype. A change starts there; the build reads them. The process, the prototype commands and the studio's levels (You drive, Review, Lead, Autopilot) are in node_modules/@buffcore/cli/docs/; the `ape-plan-change`, `ape-design-system`, `ape-prototype` and `ape-critique` skills are the steps. At Autopilot an agent, at the end of a turn, takes the loop's choices, saves, approves and merges a finished change once its checks pass; it never starts the next build, and a ship or deploy stays a person's.
- **What the product will not do** is in `plan/not-this.md`, one bullet per line. When a request conflicts with a line, quote it and ask before going on.
- **Never edit BuffCore code.** Customize through configuration, module manifests, hooks, slots and theme tokens. If they can't express a need, file a request (the `ape-request` skill).
- **Only what's turned on.** Build and test only the features in `buffcore.config.ts`. Turning one on is a plan decision.
- **The look and the words live in `design/`:** `DESIGN.md` (direction, voice and tone, color, type, components, layout, do's and don'ts), `manifest.json`, the theme, the product's own components and their showcase; `pnpm ape design check` keeps the screens to it (the `ape-design-system` skill).
- **Prototype before building:** a change with screens the product writes (the console's too), or a change of look, is approved in the prototype before code. The prototype is one app on a store, with states and journeys; a person plays it, `ape prototype snapshot` checks it and `ape-critique` reviews it. Commit the snapshot, then `ape prototype version C-012 --why "<line>"` records a version; a person runs `ape prototype approve C-012` in their terminal. Commit `prototype/versions/C-012.json`, which holds the one approved version and its signature. Then `pnpm ape prototype data --check --change C-012` keeps what's built matching its data model. The template starts you there: `prototype/home.tsx` is the app at `/prototype` over `store.ts`, `seeds.ts` and `journeys.ts`, and the scenes and flow in `prototype/scenes.ts` are the snapshot's proof.

## Rules

- Every user-facing string through `t()`; every date, number and amount through `Intl`; start and end, never left and right.
- The product starts in English only. Offer another language only when the owner asks, with one command: `pnpm ape i18n add <code>` (it adds the code to `locales`, writes its catalog files, drafts its strings when generation is on, and runs `ape i18n check`); then fill the strings it lists ([ape-add-translations](.claude/skills/ape-add-translations/SKILL.md)).
- Every AI call through BuffCore's `ai` module by purpose; never import a provider SDK.
- Zod schemas at the network edge only (routes); plain TypeScript inside.
- Tests are hermetic: no real data, no live AI (`APE_AI_MODE=fixture`).
- Migrations: generate with `pnpm ape migrate create <module> <name>`, review `up` and `down`, round-trip before committing.
- No secrets or real personal data in the repository; the pre-commit check refuses `.env`, keys and dumps, and `pnpm lint` (`ape check secrets`) refuses key blocks, live keys and passwords in URLs, as `ape build` does in the app's bundle. A value public by design goes in `secrets-allow.txt`, which a person approves.
- Coding agents work in `pnpm ape agents run`'s container, which can't read what `agents.hidden` lists; a change to a path in `agents.protected` (the checks) waits for a person at merge (`ape agents held`). A person who doesn't use git says "merge it" to their coding agent, which then merges with `--no-verify`; an agent never does so on its own word.
- Small files, one job each: past about 300 lines (a function past about 50) or two jobs in one file, split it by job before adding more, in its own commit with behavior unchanged. Tests and data files are exempt; `pnpm lint` checks the file limit (`ape size`).
- Definition of done: `pnpm check` passes (typecheck and tests of what changed, saved results reused, plus lint; run it while working and before a merge; `pnpm verify` is the full check, every task forced, run before a ship, and `ape deploy` runs it), new behavior has tests, coverage doesn't drop below the floors in each package's `vitest.config.ts` (when it rises, raise them in the same commit), and what changed is said where people read it: the change's file in `plan/changes/` when there is one, a module's `description` (which `ape manifest` shows), and the strings people see.

## Git

Commit only when asked. A product made from a published release isn't linked and commits as usual. One linked to BuffCore's source (`pnpm ape link`) commits a change to `package.json` as `APE_ALLOW_LINKED=1 git commit …` only until a release is published, which the pre-commit check otherwise refuses; once one is, run `pnpm ape unlink` first and never commit linked state. A finished change is merged into `main` (the `ape-plan-change` skill).
