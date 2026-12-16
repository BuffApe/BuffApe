# Tech stack

The guidelines: few services, little code, nothing we would rewrite. Products inherit these choices and add only what is unique to them. Versions were checked in October 2026; pin exact versions when the scaffold is created, and let Renovate propose updates weekly.

## Summary

| Concern | Choice | Why |
|---|---|---|
| Language and runtime | TypeScript (strict) everywhere; Node.js 24 LTS | One language across apps, server and tests |
| Monorepo | pnpm workspaces + Turborepo; Biome for lint and format | Fast installs, strict boundaries, cached tasks |
| Distribution | `@buffcore/*` at one shared version, public on npmjs.com, one release per git tag | Each release has its notes in `CHANGELOG.md` and a GitHub Release ([RELEASES_AND_UPGRADES.md](RELEASES_AND_UPGRADES.md)) |
| HTTP API | Fastify 5 with `@fastify/websocket` | Fast, schema-first, mature |
| Validation | Zod 4 at the network edge (routes, WebSocket messages) via `fastify-type-provider-zod`; OpenAPI generated from the same schemas | One schema validates and types both sides |
| Database | PostgreSQL 18 with `pgvector`, `pg_trgm`, `citext` | One system of record: relational data, JSONB, graphs, search (full-text and trigram, with the right language configuration per locale, behind `matchText` in `@buffcore/db`), embeddings, events |
| ORM | MikroORM 7 (`defineEntity`, Migrator, Seeder) | Generated up and down migrations, seeders |
| Jobs | A table in the product's Postgres, claimed with `SKIP LOCKED`; `cron-parser` reads schedules | A job commits with the write that caused it, and its own writes with its done mark; no second store ([MODULES.md](MODULES.md#the-manifest)) |
| Cache | Redis 8 | Rate limits, WebSocket fan-out, short-lived tickets, cache |
| Object storage | S3 API through `@buffcore/storage` (private objects, one small signer, `aws4fetch`); RustFS in development and on a single server; exports are ZIPs made with `fflate` | Uploads, assets, exports, backups |
| Auth | Better Auth for adults, with sessions; device grants for managed profiles. For machines (v0.6): Better Auth's OAuth provider plugin; API keys and gateway keys are BuffCore's own table | Sign-in, 2FA, passkeys, API keys, OAuth 2.1, later SSO, without writing it ourselves |
| Localization | i18next with react-i18next and ICU MessageFormat; `expo-localization` for the device locale; the platform `Intl` APIs for formats; Zod's locale support for validation messages | Works in Expo, React DOM and Node; no formatting library ([LOCALIZATION.md](LOCALIZATION.md)) |
| MCP | The official MCP TypeScript SDK, for the app's MCP server and for agents using outside MCP servers (when one needs it), and for `ape mcp` (v0.1) | The protocol's reference implementation ([CONNECT.md](CONNECT.md)) |
| AI | The `ai` module. Runtimes: Vercel AI SDK (`direct`), Anthropic's Claude Agent SDK (`claude-agent`). Providers, each called directly with the product's own keys: Anthropic, Google Vertex AI, OpenAI. | Every call and agent run in one place; the candidate models are a setting per purpose ([AI_GATEWAY.md](AI_GATEWAY.md)) |
| Payments, email, push | Stripe Checkout and portal. Email: Resend or any SMTP server (Nodemailer), with React Email templates. Push: Firebase Cloud Messaging on iOS, Android and the web, with APNs directly and web push (VAPID) as alternatives. Each provider is a service an Owner turns on in Admin › Services, behind one small interface per channel | No card handling; templates as components; one send path per channel, with no vendor lock-in |
| Connected mailbox reading | ImapFlow `2.10.2` (MIT), pinned exactly. Its dependencies use MIT except `split2` (ISC) and `@zone-eu/mailsplit` (used under its MIT option). | Guarded TLS, read-only IMAP, bounded partial fetches and IDLE in the existing worker. See [dependency pins and licenses](DEPENDENCIES.md). |
| App | Expo SDK 57+ (React Native 0.86, React 19.2), Expo Router, React Native Web; Unistyles 3; TanStack Query, MMKV, `expo-secure-store` | One codebase for iOS, Android and web; runtime themes |
| Admin console | React 19 + Vite, TanStack Router, Query, Table and Virtual; inline styles reading the token CSS variables | Dense desktop UI; design files written as React DOM port directly, with no CSS build step |
| Tests | Vitest, React Native Testing Library, Playwright, Maestro, k6, fast-check | Unit to real devices |
| Operations | pino, OpenTelemetry, health endpoints; our own error tracking (the `errors` module); GitHub Actions; Docker and Caddy on a plain Linux server; EAS for mobile builds | Standard, vendor-neutral, runs anywhere |

**Local services (Docker):** only Postgres, Redis and RustFS. Everything else runs natively with hot reload. Development email goes to a file and a `/dev/emails` viewer, and push to `.ape/push` and `/dev/push`, while no service is on. Web push needs no account (turn it on in Admin › Services; it works on localhost); a Firebase project is needed only to try FCM on a real phone.

## Choices that deserve a closer look

### MikroORM, not Drizzle or Prisma

Products need up and down migrations and seeds. As of October 2026, `drizzle-kit` and Prisma still don't generate down migrations. MikroORM 7 generates both from the entity diff, ships seeders with factories, and exposes Kysely (`em.getKysely()`) as a typed query builder. To keep it simple: `defineEntity` (no decorators); one `EntityManager` fork per request and per job; the ORM for writes, Kysely for aggregates, graph walks and large scans. Production rolls forward; down migrations are for development, CI and emergencies.

### One Expo app, and a separate React admin

- **One Expo app per product, for every role,** with a route group per role (a tutoring app: students and parents share one app).
- **The admin console is a plain React web app:** desktop-only and dense. React Native Web would add friction for no gain.
- **Admin previews embed the real app's web build,** so operators test exactly what users get (a tutoring app: Lesson Studio).

### Unistyles

Organizations will want their own colors and logo at runtime. Unistyles 3 switches themes without re-rendering, works on web, and uses the `StyleSheet` API every React Native developer and AI agent knows. NativeWind's runtime theming is pre-release; Tamagui brings its own compiler. See [THEMING_AND_UI.md](THEMING_AND_UI.md).

### Better Auth

It covers email, Apple and Google sign-in, operator 2FA, sessions, passkeys and later SSO as plugins, and works with Expo. Managed profiles never get credentials: an adult authorizes a device, which holds a revocable grant it sends with every request (`x-ape-device`); no token is issued. See [IDENTITY_ACCESS.md](IDENTITY_ACCESS.md).

For machine access (v0.6), its **OAuth provider** plugin (`@better-auth/oauth-provider`) is the OAuth 2.1 authorization server for MCP clients; API keys and gateway keys are BuffCore's own small table, and the MCP server is the official MCP SDK's ([CONNECT.md](CONNECT.md)). The plugin is newer than the rest: its version is pinned, and its MCP flow is tested against the MCP authorization spec (PKCE, tokens bound to `/mcp`, metadata).

### RustFS

MinIO's community edition is archived. RustFS (1.0, Apache 2.0) is one container that speaks the S3 API, so moving to a managed S3 service costs nothing. Change its default credentials, even in development.

### Our own events

Products may serve children (a tutoring app: COPPA, Apple's kids rules), so BuffCore never ships a third-party analytics SDK. The apps' `track()` and the server's `emit()` send typed events; the API validates them and batch-inserts into one Postgres table. Later, when volume needs it: partitions, rollups or forwarding to a warehouse, with no client change. See [EVENTS_ANALYTICS.md](EVENTS_ANALYTICS.md).

### AI: one module, several runtimes

- **Vercel AI SDK** (`direct`): calls, streaming, structured output and simple tool loops on any provider.
- **Anthropic's Claude Agent SDK** (`claude-agent`): multi-step agent runs with tools, such as content QA and business agents. Optional: a product that uses it installs it ([AI_GATEWAY.md](AI_GATEWAY.md#on-the-claude-agent-sdk-claude-agent)).

**No vendor lock-in** is a rule: callers name a purpose, never a provider; nothing outside `ai` imports a provider SDK; a versioned profile picks the runtime and up to three pinned candidate models, and switching is checked by a replay comparison; provider-specific features sit behind BuffCore interfaces. Products use API keys or cloud credentials, never a Claude.ai subscription. Which providers each purpose class may use is product policy .

## Rejected or deferred

| Option | Why not |
|---|---|
| Microservices | A modular monolith handles pilot scale and is faster to build |
| tRPC, GraphQL | Plain REST with shared Zod schemas gives the same type safety with less machinery |
| Drizzle, Prisma; MinIO | No generated down migrations; archived |
| Kafka, ClickHouse | Not needed at pilot scale |
| Elasticsearch, Meilisearch, Typesense | Postgres full-text and trigram search is enough; no search service |
| Date and number formatting libraries | The platform `Intl` APIs cover dates, numbers, money, lists and relative times |
| Firebase Analytics, Segment, Mixpanel, PostHog Cloud | Third-party trackers; ruled out for products that serve children |
| Sentry, GlitchTip | Another vendor or service to run; BuffCore's own `errors` module is enough |
| NativeWind v5, Tamagui; Mailpit | Pre-release or heavier than needed; a file transport is enough |
| Expo's push service | Another company would see every message; FCM is free and reaches iOS, Android and the web |
| Changesets, codemods, a conformance suite | A tag, a changelog with upgrade notes and the tests are enough |

## Still to decide

BuffCore deploys to any plain Linux server with Docker.

| Decision | Recommendation |
|---|---|
| App-store billing | Stripe on the web at Launch; app stores at Scale |
