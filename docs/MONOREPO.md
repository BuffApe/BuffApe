# Monorepo

The aim is speed: one install, one command to run everything, shared types end to end, no code generation. This page covers the BuffCore repository; each product has its own, made by `ape create`.

## Layout

```
BuffCore/
├─ packages/
│  ├─ config/  contracts/  server/  db/  sdk/  emails/  i18n/  storage/
│  ├─ modules/          the BuffCore modules, one entry each (e.g. @buffcore/modules/ai)
│  │  └─ src/<module>/  manifest.ts · entities.ts · migrations/ · routes.ts · service.ts
│  │                    · jobs.ts · admin/ · app/ · locales/ · *.test.ts
│  ├─ tokens/  ui/  app-shell/  admin-shell/
│  ├─ feedback/         an extension, the reference: src/server.ts · admin/ · app/ (EXTENSIONS.md)
│  ├─ build-agent/      the iOS build agent for a Mac, and its client (its README)
│  └─ cli/              the `ape` command
├─ apps/playground/     a reference product using every module, composed as a product would be
├─ .claude/skills/      agent skills (SKILL.md each), installed into products
├─ infra/docker/compose.yml   postgres, redis, rustfs
├─ docs/  CHANGELOG.md  AGENTS.md
└─ turbo.json · pnpm-workspace.yaml · biome.json · package.json
```

- Each folder in `packages/` publishes as `@buffcore/<folder>`; what each owns is in [MODULES.md](MODULES.md).
- `apps/playground` is never published. It proves each release the way a product uses it, and must keep working.
- **`locales/`** sits in each module and in each package that shows text (shells, `emails`): the English source catalog in code, other languages as one JSON catalog per locale (e.g. `es-US.json`) ([LOCALIZATION.md](LOCALIZATION.md)).

## Package rules

Dependencies point one way; a Biome import rule enforces it.

```
apps/playground ──▶ any @buffcore/* package, as a product would
modules     ──▶ server, db, contracts, storage, emails  (admin/ and app/: sdk, ui, admin-shell)
feedback    ──▶ server, db, contracts, modules (its entries ./admin and ./app: admin-shell, app-shell, ui, sdk)
server      ──▶ contracts, db
app-shell   ──▶ sdk, ui, tokens
admin-shell ──▶ sdk, tokens, contracts (types only)
ui          ──▶ tokens, contracts (types only)
sdk, db     ──▶ contracts
contracts   ──▶ zod only
emails      ──▶ i18n
storage, tokens, config, i18n ──▶ nothing internal
```

Modules, `ui` and both shells also use `i18n`, as does any package that shows text.

- **BuffCore never imports product code.** Products extend it only through the [extension points](ARCHITECTURE.md#extension-points).
- **Zod schemas live at the network edge:** HTTP routes and WebSocket messages, in `contracts`. Clients import schemas, never modules. Events are typed names in each module's manifest; job payloads are plain TypeScript types.
- **A module owns its tables;** others call its service. **`db` is server-side only.**
- **Package exports are public API** ([RELEASES_AND_UPGRADES.md](RELEASES_AND_UPGRADES.md)).

**Source here, JavaScript when published.** In this repository packages export TypeScript source (`"exports": { ".": "./src/index.ts" }`), which Vite, Metro, Vitest and `tsx` read directly: no build or watch step. `pnpm build` compiles each package with `tsc` to `dist` (JavaScript and type definitions, from `tsconfig.build.json`) and copies the other files its code reads; `publishConfig` points the published `exports` and `bin` there, and a tag publishes them ([RELEASES_AND_UPGRADES.md](RELEASES_AND_UPGRADES.md#releases)). Products install the published packages, or use `ape link` during development. Use a separate BuffCore checkout or worktree, never the one being edited: linked product commands can change its packages. A product's own TypeScript runs on Node as it is (Node's type stripping), so its production processes run on plain `node`, with no `tsx` and no bundler (only the playground's image, built from this repository's source, runs through `tsx`): `erasableSyntaxOnly` is on in BuffCore's and the template's `tsconfig.base.json` (a linked product type-checks BuffCore's source too), and the template's lint refuses a relative import without its extension in `apps/api` (Biome's `useImportExtensions`), which only plain `node` would fail.

## Route schemas

A route is declared once:

```ts
export const getProfile = route({
  method: 'GET',
  path: '/v1/admin/profiles/:profileId',
  params: z.object({ profileId: zId }),
  response: ProfileResponse,
  roles: ['support'],       // admin routes name their roles
  audit: 'sensitive-read',  // on the product's short list of sensitive reads
});
```

The module lists it in its manifest and implements it in `routes.ts`; a business action also carries `action: { risk, alwaysHuman }`. Fastify validates input and output; the SDK calls it with full types (`api.call(getProfile, { params })`). `wsMessage()` declares WebSocket messages the same way.

## Commands

In this repository (database commands run against the playground):

| Command | Does |
|---|---|
| `pnpm bootstrap` | Install, start Docker services, migrate, seed |
| `pnpm dev` · `pnpm dev:native` | Run the playground (API, admin, web app) with hot reload · start the Expo dev client |
| `pnpm stop` | Stop this checkout's API, admin and web app, however they were started (another checkout's keep running, and so do the Docker services) |
| `pnpm ape migrate` · `migrate down [--all]` · `migrate status` · `migrate create <module> <name>` · `migrate check` | Apply, revert the last (or every one, newest first), list, or generate a migration from entity changes; refuse pending ones that take away what the running release reads ([ARCHITECTURE.md](ARCHITECTURE.md#environments-and-deployment)) |
| `pnpm ape seed [scenario]` · `seed --reset` | Load a scenario; drop, migrate and seed (development only) |
| `pnpm typecheck` · `lint` · `format` · `test` | TypeScript, Biome, the file-size limit (`ape size`), what each package publishes and module boundaries (`ape check boundaries`), unit and integration tests with coverage floors (affected packages); only failures print |
| `pnpm ape check public` | Fail on what must not be in a public tree: private addresses, links into sibling repositories or to private artifacts, `.ssh` paths, and the secret rules `ape check secrets` runs in products (keys, tokens, passwords in URLs, secret or data files by name: `.env`, key files, dumps), without its allowlist; part of `pnpm lint`, so BuffCore's lint needs no `ape check secrets` |
| `pnpm check:licenses` | List the licenses of what the published packages install, failing on one outside the allowlist (`scripts/check-licenses.mjs`) |
| `pnpm coverage` | The tests, then coverage per package, one line each ([TESTING.md](TESTING.md#coverage)) |
| `pnpm test:e2e` · `test:native` | Playwright in fixture mode · Maestro |
| `pnpm evals` | Live AI evals; needs `APE_ALLOW_LIVE_AI=1` |
| `pnpm ape i18n extract` · `check` · `translate` · `pull` | Find translation keys; report missing or unused keys and broken placeholders (CI fails on missing keys in a released language); AI-draft missing strings for review, then write the approved ones into the catalogs (v0.6) |
| `pnpm ape mcp` | Start the development-only MCP server for coding agents, against the playground ([AI_NATIVE.md](AI_NATIVE.md)) |
| `pnpm build` | Every package to `dist` as JavaScript and types, as a release publishes it |
| `node scripts/stranger.mjs <registry URL> [token file]` | The stranger test: publish to that registry, then make and test a product from it ([RELEASES_AND_UPGRADES.md](RELEASES_AND_UPGRADES.md#releases)) |
| `pnpm verify` | typecheck + lint + test; run before every commit |

Products do the same work with `pnpm ape <command>` ([AI_NATIVE.md](AI_NATIVE.md#the-ape-cli)). What CI runs, and in what order: [TESTING.md](TESTING.md#ci).

## Seed scenarios

- **Deterministic and named,** so screenshots and end-to-end runs are stable and admin screens look like real use.
- **`@buffcore/db`** provides factories for BuffCore entities and a `minimal` scenario: one operator, one account with one adult and one managed profile.
- **Modules contribute by name** through `seeds` in their manifest; products add their own (a tutoring app: `dmv-pilot`, `design-story`, `load`).
- **Every seeded person is synthetic.** Real people's data never enters seeds, fixtures, tests or the repository.

## Environment

- One Zod schema (the `@buffcore/config` helper) validates environment variables at startup; a bad value stops the process with a clear message.
- BuffCore uses the `APE_` prefix; products use their own (e.g. `ACME_*`).
- `APE_AI_MODE` = `fixture` | `record` | `live`. Tests default to `fixture`; `record` captures fixtures. A live call in a test process also needs `APE_ALLOW_LIVE_AI=1`.
- `.env.example` lists every variable with a safe default. `.env` is git-ignored; a pre-commit check fails if `.env`, key files or database dumps are staged (`.githooks/pre-commit`, turned on with `git config core.hooksPath .githooks`).
- **Ports:** each repository on a development machine has its own block, so several run side by side: BuffCore's playground uses 43xx (API 4300, admin 4301, web app 4302, Postgres 4332, Redis 4379, RustFS 4390); a product takes the next block (a tutoring app: 44xx). `ape dev` starts the API on `APE_API_PORT` and the admin console and web app on the ports in `APE_ADMIN_URL` and `APE_APP_URL`, telling each the API's address (`APE_API_URL`); their `dev` scripts name no port (by hand: `pnpm dev --port 4301`).
- **Loopback in development.** `ape dev` and the studio default to `127.0.0.1` for all three addresses and keep URLs supplied in the shell or `.env`. The admin console's Vite plugin binds to IPv4 loopback by default and uses IPv6 loopback when `APE_ADMIN_URL` names `[::1]`. An explicit Vite host takes precedence. Open the app and admin console using the API's scheme and hostname so browser session cookies work. For each configured loopback app or admin origin, the development API accepts `localhost` and `127.0.0.1` at the configured scheme and port. Browsers refuse an IP address for passkeys, so a product that needs them in development sets all three URLs to `localhost` addresses (kept as given).
- **A second checkout** (an agent's worktree) sets its own block in its `.env`, or in the shell (which wins), and runs beside the first. `ape dev` refuses to start when `APE_API_URL` names this computer on another port than `APE_API_PORT` (the admin and app would call another API). `ape stop` stops only what its own checkout started on its three ports; another checkout's server there is named and left running.
- **Stores elsewhere, without Docker** (a sandbox, BuffApe's development boxes): `APE_DEV_SERVICES=external` (in `.env` or the shell) has `ape dev` and `ape services up` start no Docker, saying so in one line, and run against the Postgres, Redis and storage that `DATABASE_URL`, `REDIS_URL` and `APE_S3_*` name. A product that declares containers (`processes` with an image or a Dockerfile) is refused, naming them, since only Docker runs them. Unset or `docker`, Docker starts them as before; any other value is refused. `ape services up` reads `.env` as `ape dev` does.
- **A shared Redis:** every Redis key and channel an app uses starts with its prefix, `APE_REDIS_PREFIX` when set (letters, digits, `_`, `-` and `:`, ending with `:`, at most 64 characters), else `<product>:`, and `<product>:<database>:` off the default database, so checkouts sharing one Redis keep apart. Several apps on one Redis can each be held to their own by an ACL (`~<prefix>* &<prefix>*`); a playground test runs a whole app as such a Redis user and finds nothing refused (`redis-prefix.test.ts`).

## Migrations

- A module's migrations are reviewed SQL files in its `migrations/` folder (`0001-init.ts`, `0002-…`), listed in `migrations/index.ts`.
- `ape migrate create <module> <name>` replays the module's existing migrations on a throwaway database, diffs its entities with MikroORM, and writes only statements that touch the module's own tables. Review `up` and `down`, then run up → down → up.
- BuffCore's modules are recorded in `buffcore_migrations`, a product's in `app_migrations`; BuffCore's run first. `migrate down` reverts the most recent one, whichever module it belongs to.
- **A deploy's migrations only add.** A migration that drops or renames a table or column, narrows a type or makes a column required waits for a later deploy than the one whose code stops reading it: `ape deploy` runs `ape migrate check` and refuses it otherwise ([ARCHITECTURE.md](ARCHITECTURE.md#environments-and-deployment)).

## Conventions

| Topic | Convention |
|---|---|
| IDs | UUIDv7 keys; short display IDs where operators need them (a tutoring app: `H-1042`, `L-2291`) |
| Time | UTC `timestamptz`, shown in the viewer's time zone |
| Money | Integer micro-dollars for AI costs; integer cents with a currency code for prices |
| User-facing text | Always `t('key', values)` with ICU messages, keys namespaced by module; never a hard-coded string. Dates, numbers, money and lists through `Intl`, never a formatting library |
| Names | `camelCase` in TypeScript, `snake_case` in SQL, `kebab-case` files |
| Events | `object_action`, past tense (`profile_added`) |
| API | `/v1` prefix, cursor pagination, one error shape (code, message key, details), idempotency keys on writes, a request ID on every response, rate limits per caller, OpenAPI from the route schemas ([CONNECT.md](CONNECT.md)) |
| Errors | Typed error codes with a message key shown through `t()`; never stack traces or raw AI output to end users |
| Feature flags | A flags table read through `ops`, when a product needs one |

## Adding things

Skills walk an agent through each ([AI_NATIVE.md](AI_NATIVE.md#skills)).

- **A module:** `packages/modules/src/<key>/` with the [module anatomy](ARCHITECTURE.md); declare everything in its manifest (the server loads routes and jobs from there); generate its first migration; add it to the playground.
- **A route:** `route()`, a handler in `routes.ts`, a manifest entry, an integration test.
- **An event:** a typed name and props in the manifest; no free text ([EVENTS_ANALYTICS.md](EVENTS_ANALYTICS.md)).
- **A string:** a key through `t()`, with its English source in the module's `locales/`; `ape i18n check` shows what other languages are missing.
- **An AI purpose:** declare it with its class and kind, write its starting profile and a fixture ([AI_GATEWAY.md](AI_GATEWAY.md)).
- **A migration:** change entities, generate, review `up` and `down`, then migrate, revert and migrate again.
- **A component:** in `@buffcore/ui` (React Native + Unistyles) or `@buffcore/admin-shell` (DOM, inline styles reading the token variables), with semantic tokens only and a test for every state. If only one product needs it, it stays there ([THEMING_AND_UI.md](THEMING_AND_UI.md)).
