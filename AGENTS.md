# AGENTS.md

Rules for anyone changing BuffApe, people and AI agents alike. A product made with `ape create` has its own `AGENTS.md`; this one is for BuffApe itself.

## 1. Keep it simple

BuffApe must be, above all else, efficient, fast, easy to understand and simple. Complexity is for products to add, not for BuffApe to ship. Before adding anything, apply this test:

- **A real need today.** Every package, module, table, field, setting and option solves a problem a real product (or the playground) has now. "We might need it" is not a reason. Adding later is easy; removing is hard.
- **The fewest moving parts.** A function before a framework, one way before options, a column before a table, a table before a service, Postgres before another store.
- **Track only what someone will read.** Record what operators, users or the law need, not every decision just in case.
- **Understandable by reading the code.** A person or agent understands a module in one sitting.
- **Fast by default.** Keep the request path short and measure it.
- **Simplify instead of managing.** When something gets complicated, change the design rather than adding rules to contain it.
- **Simple never means unsafe.** The rules in section 3 stay; meet them in the simplest way that holds.

## 2. Read what your task needs

Start from this file, then:

1. **The document for your area** in [docs/](docs/README.md). Read [ARCHITECTURE](docs/ARCHITECTURE.md) and [MODULES](docs/MODULES.md) when you are new or your change crosses modules, and [RELEASES_AND_UPGRADES](docs/RELEASES_AND_UPGRADES.md) when it touches anything a product depends on.
2. **What exists:** ask `ape mcp` (`app_inventory`, `db_schema`, `search_docs`) or run `pnpm ape manifest` before reading code. The skills in `.claude/skills/` show how to add each kind of thing.
3. **The process:** [docs/PROCESS.md](docs/PROCESS.md): the brief, the journeys, the design system and the prototype that are a product's source of truth.

## 3. Rules that are never broken

- **Keep it simple** (section 1). Check: `ape size`.
- **Don't break products quietly.** Anything a product depends on (package exports, the manifest format, configuration, hooks, route schemas, token names, core tables) changes only with upgrade notes in `CHANGELOG.md`. Check: `ape migrate check`.
- **Every AI call and agent run goes through the `ai` module,** with a declared purpose. No provider SDK anywhere else. Check: Biome's `noRestrictedImports`.
- **No vendor lock-in.** Providers (AI, payments, email, push, hosting) sit behind BuffApe's interfaces; which one runs is a setting.
- **Sensitive fields never reach** logs, analytics events, error reports, or AI providers not cleared for them. Check: `redact.test.ts`.
- **General services only.** BuffApe builds what any product can use; a feature for one product lives in that product. Check: `ape check boundaries`.
- **People approve what reaches end users.** AI generates and checks; a person approves. Check: `rules/decide.test.ts`, `automation/dials.test.ts`.
- **Honest status.** Unknown is never shown as healthy. Check: `ops/status.test.ts`.
- **Coding agents stay in development.** They work in `pnpm ape agents run`'s container, which can't read the secrets ([docs/AI_NATIVE.md](docs/AI_NATIVE.md#limits-for-coding-agents)). Check: `ape agents check` and the `pre-merge-commit` hook, which hold a change to the agents' limits for a person.

## 4. Engineering rules

- **Every user-facing string goes through `t()`;** every date, number and amount through `Intl` ([docs/LOCALIZATION.md](docs/LOCALIZATION.md)).
- **Prototype before building.** A change with screens, or a change of look, needs an approved prototype first ([docs/PROTOTYPE.md](docs/PROTOTYPE.md)). Components read only semantic tokens.
- **Every feature works alone** and arrives off. A product builds and tests only what `buffcore.config.ts` turns on ([docs/FEATURES.md](docs/FEATURES.md)).
- **One action, four doors.** A business action is one function, used by the admin button, the API, MCP and AI agents ([docs/CONNECT.md](docs/CONNECT.md)).
- **Zod schemas at the network edge** only; plain TypeScript types inside.
- **Hermetic tests:** no real data, no live AI (`APE_AI_MODE=fixture`).
- **Migrations** are namespaced per module, with `up` and `down`, round-tripped before committing.
- **Small files, one job each.** Past about 300 lines, or doing two jobs, a file is split by job in its own commit, behavior unchanged. Tests and data files are exempt.
- **No secrets** in the repository, ever.
- **Done means:** `pnpm verify` passes, new behavior has tests that fail without it, coverage doesn't drop, the playground still works, and `CHANGELOG.md` says what changed.

## 5. Git

- One change per commit, signed off (`git commit -s`), with messages like `feat(<module>): …`, `fix(<module>): …`, `docs: …`.
- Pull requests target `main`. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest.
