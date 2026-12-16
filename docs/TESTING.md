# Testing

Tests let a small team, working with AI agents, move fast without breaking what people rely on. These rules apply to BuffCore and every product built on it:

1. **Tests are hermetic.** They never touch real data and never call a live AI provider or outside service. They use their own database and `APE_AI_MODE=fixture`.
2. **AI behavior is checked separately,** on purpose: replay comparisons before switching a profile, and live evals run by hand.
3. A test that freezes the clock builds every time fixture from the same frozen constant, never from the real clock at module level.

Here the playground stands in for a product; products run the same layers on their own code.

## Test layers

| Layer | Tool | Covers | Runs |
|---|---|---|---|
| **Unit and property** | Vitest, fast-check | Pure logic and its invariants (a tutoring app: the learning engine, exact arithmetic verifiers) | Every commit |
| **Integration** | Vitest + Fastify `inject` + real Postgres and Redis (Docker) | Every route: validation, roles, audit rows, account and profile checks; jobs and agent runs end to end with AI fixtures (`drainJobs(app)` runs the queued jobs); migrations up → down → up | Every commit (affected packages) |
| **AI classes** | Vitest | No purpose runs on a provider not cleared for its class, or receives fields its class may not (a tutoring app: no child data in authoring inputs) | Every commit |
| **Component** | Vitest + Testing Library (React Native and DOM) | Every shell component state; accessibility labels | Every commit |
| **Real-time** | Vitest with a scripted socket client | Tickets, sequence numbers, resend on reconnect | Every commit |
| **API and MCP** | Vitest + Fastify `inject` + an MCP test client | Each MCP tool and API route honors roles and dials (draft and ask first become inbox items; `alwaysHuman` always asks first); sensitive kinds not allowed through `connect` never appear in responses; the OpenAPI document matches the routes | Every commit (from v0.3) |
| **Localization** | `ape i18n check`, Vitest, Playwright | Missing or unused keys and broken placeholders (fails CI for a released language); pseudo-locales `en-XA` (accented, about 35% longer: hard-coded strings, truncation) and `ar-XB` (mirrored: RTL breakage) on key screens | Every commit (check); pull requests (pseudo-locales) |
| **End to end (web)** | Playwright, with screenshots of key screens | The playground's flows for each module as it ships (a tutoring app: parent sign-up → add child → pair device → lesson) | Pull requests |
| **Studio journeys** | Vitest + Chromium | A studio screen that drives server steps (one-press flows, buttons that save, check and record in turn) has at least one journey: the real page against the real studio server over a real Git product, pressing only what a person sees, then checking Git and the files. Only outside processes are stood in for (the agent, the screen capture). Tests that feed the page hand-written server answers don't count as this journey (`prototype-approve-journey-browser.test.ts` is the pattern) | Every commit |
| **End to end (native)** | Maestro | Setup with a pairing code, the profile gate, push permission | Nightly and before releases |
| **Exit gate** | A script, `scripts/gate-vNN/run.ts` | The release's exit gate in the playground as it ships, in fixture mode, on a throwaway database with the worker beside it, driven through the console's routes; a live step only with keys | By hand, before the tag |
| **Smoke** | Script | Health endpoints, sign-in, one scripted session | After every deploy |
| **Load** | k6 | Concurrent sessions plus app and admin traffic | Before pilots and big releases |

## The test kit

A product's tests need no harness of their own; `ape create` sets up every package.

The starter API's `apps/api/vitest.config.ts` allows 60 seconds for each test and hook. The starter's `pnpm verify` lets Turbo continue package checks after a failure and still exits nonzero.

Keep `packages × files per package × apps per file × connections per app < max_connections`. The starter budgets `2 × 2 × 4 × 5 = 80 < 100`. Database-backed packages take `databaseWorkers` (at most 2); for files that keep more apps open, lower it in `vitest.shared.ts`. View packages take `maxWorkers`, sized from the box's memory (about 3 GiB a worker; `VITEST_MAX_WORKERS` overrides).

- **A route:** `createProductTestApp(composition)` from `@buffcore/modules/testing` runs the product's own composition (`apps/api/src/app.ts`) on a throwaway database, migrated and seeded with `minimal`, with Redis keys under a random prefix; `close()` ends it. `actAs(member)` and `actAs(owner)` give the headers of the seeded member and owner; any actor works (`actAs({ ...owner, roles: ['support'] })`). The server reads that header only when `APE_ENV` is `test`. Example: `apps/api/src/app.test.ts`.
- **A view:** a view renders alone, props in and UI out. The app's and the admin's `vitest.config` is `viewTests()` from `@buffcore/ui/vitest` (React Native Web in jsdom, stand-ins for Unistyles and react-native-svg, one React), and tests query with `@testing-library/react`. Example: `apps/app/src/screens/HomeView.test.tsx`.
- **Services** (the database, Redis, and storage's address, keys and bucket): `createTestDatabase` and `testEnv` use `testService` (`@buffcore/db/testing`): environment, repository `.env`, then `.env.example`. Only a workspace named `buffcore` may use BuffCore's dev defaults. Missing settings fail naming the setting and `.env` to set it in. The test app reads the clock: it names each database by the real time from when `@buffcore/db/testing` loaded, so a test that fakes `Date` after its imports keeps its database, and the first cleanup of a run drops only databases that are over a day old by that real clock and have no connection (a schema is aged the same way, without the connection check). Fake time after the imports, not before them.

With no `pnpm-workspace.yaml` above the current folder, a missing setting fails by name.

BuffCore's own tests use the same pieces: `createTestApp({ modules })` and `actAs` from `@buffcore/server/testing`, or `createProductTestApp` when the identity module's people are needed.

### Tests on shared servers

Use the product's usual `DATABASE_URL`, `REDIS_URL` and `APE_REDIS_PREFIX`; there is no new setting. A Postgres role owning one database needs no `CREATEDB`: when database creation is refused, each test gets a throwaway schema there, with `public` also on its search path for extension types. Closing the test drops that schema. With a private Postgres, tests still make and drop databases.

On its first successful creation in a process, `createTestDatabase` sweeps only `test_<6 base-36 seconds>_<10 hex>` names dated from 2026-01-01, not in the future, and older than a day. It also removes legacy `test_<10 hex>` names with no connections; legacy schemas stay if another connection uses their database. Other names, template databases and the admin database stay. Failed drops are skipped.

In schema mode the harness installs BuffCore's trusted `citext` and `pg_trgm` extensions in `public`, under an advisory lock; extensions used by a product's own migrations must already be installed in `public` on a shared server. Use a separate database for tests: a table missing from a test schema can resolve to `public`, so that database should not hold development data.

A Redis user can be held to the product's keys and channels (`~<prefix>* &<prefix>*`), with `KEYS`, `SCAN`, `FLUSHDB`, `FLUSHALL`, `CONFIG`, `SCRIPT FLUSH` and `DEBUG` refused. Each test adds `test:<random>:` beneath that prefix. The harness records command keys, including duplicates and pipelines, and deletes only those keys on close. Standalone test connections use `trackTestRedis(redis, prefix)` and `clearTestRedis(redis)` from `@buffcore/server/testing`; `testRedisKeys(redis, pattern)` reads their live recorded keys without enumerating the server.

**No wall-clock caps in `pnpm verify`:** a test bounds work by a count or a size (calls, scanned characters, rendered elements), which does not vary with a busy PC; a millisecond cap lives in a test skipped unless `APE_PERF=1` (`APE_PERF=1 pnpm test`).

## Coverage

- **Measured on every test run.** Each package with tests runs `vitest run --coverage` (v8), so `pnpm test` and `pnpm verify` measure how much of the package's `src` its own tests run. Left out: tests, test helpers (`test/`, `testing.ts`), string catalogs (`i18n/`, `locales/`, `*.en.ts`) and migrations (generated). Index files that only re-export count nothing. The shared settings are in the root `vitest.shared.ts`.
- **Floors keep it from falling.** Each package's `vitest.config.ts` sets floors for lines, branches, functions and statements, and the run fails below any of them. A floor starts at the package's coverage rounded down, minus 1. **When coverage rises, raise the floors in the same commit.** Lower one only when removing tested code, and say so in the commit.
- **A package counts only its own tests.** Code that another package's tests run (`@buffcore/server` from the module tests), or that runs in a child process (`ape mcp` in its test), doesn't count for it.
- **The report:** `pnpm coverage` prints lines, branches and functions per package, one line each (`ape coverage` reads each package's `coverage/coverage-summary.json` from the last run; `coverage/` is not committed). In one package, `pnpm vitest run --coverage` prints its summary.
- **Products** made with `ape create` get the same setup in `apps/api`, `apps/app` and `apps/admin`, each with one example test and low floors to raise as tests come.

## Fixtures and seeds

- **AI fixtures** are registered per purpose and recorded with `APE_AI_MODE=record`. A test that hits a purpose with no fixture gets an `AiUnavailable` error, so the product's fallbacks are tested by default.
- **Outside services** are reached only through the one outbound HTTP helper; tests use its fake, so no test calls a live outside service (Stripe, Resend, another app, an outside MCP server).
- **Email, push, files and signed events** have fakes (v0.5): email lands in `app.outbox`, push in memory (`fakePushes(app)` from `@buffcore/modules/push`) with no service on, `createTestStorage()` (`@buffcore/storage/testing`) gives a random prefix on the development bucket and drops it, and `signSvix` (`@buffcore/server/testing`) signs a webhook event as Resend does. `drainJobs(app)` runs the queued jobs.
- **Seed scenarios** are deterministic. BuffCore ships `minimal`. Products add their own ([MONOREPO.md](MONOREPO.md)) using content's `seedPublished`, devices' `seedPin`, consent's `seedConsent`, and the identity helpers below. The playground's `household` uses the PIN and consent helpers to prepare an account for profile mode.
- **Factories** build any entity in a valid state; `@buffcore/db` provides them for BuffCore entities.
- **No real personal data,** ever, in fixtures, seeds, test sets or screenshots.

### Seed people and accounts

Import `seedPerson`, `seedAccount` and `seedMember` from `@buffcore/modules/identity`. Use them in a development or staging seed. Each helper throws in production and leaves existing records with the same IDs as they are.

- `seedPerson` validates the address using sign-up's email rules and saves it as verified, with the person's language and the reserved sign-in method `seed`. Concurrent calls with the same ID and email create one person and at most one credential. Supply a password that meets sign-up's length rules to enable password sign-in. The helper sends no email and makes no bot or leaked-password check.
- `seedAccount` uses the product's account kind and display prefix. Give it a six-character code from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` and an Owner who has no primary account yet.
- `seedMember` adds a non-primary member with a role declared in the product's `accountRoles`.
- If `seedAccount` targets the same person as an in-progress sign-up, both can create primary memberships. Development and staging seeds use fixed IDs, and real sign-ups generate fresh IDs.
- Startup refuses an auth plugin that declares or maps a user field to `sign_in_method`, or gives one the default `seed`. A plugin that reaches the users table under a qualified name, or sets `seed` through a default function, is not caught; the column only marks seeded people and grants nothing.

Use fixed UUIDs and a configured role such as `viewer`. The playground's `team` seed follows this pattern.

```ts
const ownerId = '01928c6e-0000-7000-8000-000000000041';
const teammateId = '01928c6e-0000-7000-8000-000000000042';
const accountId = '01928c6e-0000-7000-8000-000000000043';

await seedPerson(em, app, {
  id: ownerId, name: 'Robin Lee', email: 'robin@example.test', locale: 'en',
  password: 'robin-sample-password',
});
await seedPerson(em, app, {
  id: teammateId, name: 'Dani Sol', email: 'dani@example.test', locale: 'es',
});
await seedAccount(em, app, { id: accountId, displayCode: 'TEAM42', ownerId });
await seedMember(em, app, { accountId, userId: teammateId, role: 'viewer' });
```

## AI testing

| Check | When | How |
|---|---|---|
| **Fixtures** | Every test run (default) | Recorded responses per purpose; no network. A fixture can name a `model` and `fails` (`error`, `timeout`, `rate_limited`), so a profile's hand-over between candidates is tested without keys |
| **Replay comparison** | Before switching a purpose's profile (models, how one is chosen, runtime or instructions) | In AI › Profiles: the draft profile runs on a saved test set, or on recent logged inputs where the class allows it, never on real children's data. Outputs appear side by side with check results, cost and latency. A person decides. |
| **Live checks** | By hand, when a provider or runtime is added or changed | One short run per provider or runtime with `APE_ALLOW_LIVE_AI=1` and its key: `scripts/live-ai/openai.ts` and `research.ts` (Vertex AI), `packages/modules/scripts/live-ai/claude-agent.ts`. They spend real money, a little, and never run on pull requests. |
| **Live evals** | By hand, e.g. after a prompt change | `pnpm evals` with `APE_ALLOW_LIVE_AI=1`. Products own their suites (a tutoring app: tutor, explanation judge, generation, class sync, safety). Never on pull requests. |

- **Every supported language:** replay comparisons and live evals include a test set per language the product supports (a tutoring app: parent reports, support drafts, safety recall), since generated text is produced in the reader's language ([LOCALIZATION.md](LOCALIZATION.md)).

Details of profiles and the replay comparison: [AI_GATEWAY.md](AI_GATEWAY.md). Later: budgets and eval gates, when a product needs them.

## CI

BuffCore's CI (`.github/workflows/ci.yml`) runs on every pull request and push to `main`, on Linux, in three jobs:

- **verify,** with Postgres, Redis and RustFS as services: install (frozen lockfile) → `pnpm lint` (Biome, file sizes, package metadata, module boundaries (`ape check boundaries`), and `ape check public`, the secret scan: keys, tokens, passwords in URLs and secret files by name, private addresses, sibling links) → `pnpm typecheck` → `pnpm check:licenses` (what the published packages install, on Linux) → `pnpm build` (every package, and the playground's admin with `vite build`) → `ape i18n check` → every migration, BuffCore's and the playground's, up, down (`ape migrate down --all`) and up again → seed → Playwright's Chromium, so the CLI's browser tests run and count → `pnpm test` (every package, two at a time on the 4-CPU runner, with its coverage floors) → the playground's web app (`expo export --platform web`).
- **sbom:** a CycloneDX list of what the published packages install (production dependencies, on Linux), made by Syft (pinned by digest) and kept as the run's `sbom` artifact.
- **stranger:** the stranger test against a throwaway Verdaccio ([RELEASES_AND_UPGRADES.md](RELEASES_AND_UPGRADES.md#releases)).
- Run `pnpm verify:template` in the host's regular `verify2` gate. CI runs it before stranger's registry starts. It tests a created product's app and admin with Payments and packed JavaScript, with no services.

A `v*` tag runs the same checks before it publishes (`release.yml`). Actions are pinned by commit (the version in a comment), Node by the production image's version (`packages/cli/src/commands/server/image.ts`), pnpm by `packageManager`; `ape create`'s product gets the same pins. The verify job's steps took about 5 minutes together in a 4-CPU Linux container, the tests 2.6 of them. Not built yet: Playwright end to end and pseudo-locales on pull requests, Maestro, nightly scans, and a shared Turborepo cache (each run tests everything).

- CI never makes live AI calls and never uses `ape link`.
- **Pre-commit:** Biome on staged files, plus the secrets check (no `.env`, keys or database dumps).
- **Definition of done:** `pnpm verify` passes, tests cover the new behavior, and docs change when a decision or the public API changes. In BuffCore, the playground keeps working and `CHANGELOG.md` has the change, with upgrade notes if it breaks anything.

## Features on and off

- **BuffCore** tests three shapes on every release, all in `pnpm verify`: everything on (the playground, `apps/playground/src/playground.test.ts`), the core alone ("the core alone" in `packages/modules/src/core.test.ts`), and each feature with only its requirements (its own suite, e.g. `profiles.test.ts` composes the core and `profiles`). A feature that breaks when another is off is a bug.
- **A product** tests only what it has turned on: its platforms, its locales (right-to-left only if it lists such a locale), its features ([FEATURES.md](FEATURES.md)).

**Test workers:** each package runs at most 4 Vitest workers (`maxWorkers` in `vitest.shared.ts`); set `VITEST_MAX_WORKERS` to change it (turbo passes it through). Vitest's default, one worker per thread, started hundreds of workers while turbo ran ten packages at once, each with its own Postgres and Redis connections.

**Node 24.16 or newer** (`engines` in `package.json`). On Windows, Node 24.15 and older kill a test worker now and then with exit code 3221226505 (0xC0000409): libuv's TCP connect asks Windows for its version without saying how big the answer may be, and Windows sometimes writes past it ([libuv #5106](https://github.com/libuv/libuv/issues/5106), fixed in Node 24.16). Also on Windows, a deep folder makes tool binaries (turbo, esbuild, biome) fail with ENOENT once their path passes 260 characters: keep products in a short path (`C:\p\shop`), or turn on long paths.
