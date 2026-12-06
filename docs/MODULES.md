# Modules and the manifest

Every package and module BuffCore ships, what it owns, the release that delivers it, and the manifest each module declares. All `@buffcore/*` packages share one version ([RELEASES_AND_UPGRADES.md](RELEASES_AND_UPGRADES.md)).

**Core or feature:** a few modules are the core every product has; the rest are features a product turns on in `buffcore.config.ts` ([FEATURES.md](FEATURES.md)). A module never depends on another it doesn't declare in `requires`.

- **The core:** `identity`, `audit`, `events`, `errors`, `ops`, `inbox`, `content`, `notifications` and `privacy`. The prototype has no server module: the scenes are in `@buffcore/config`, the viewer in `@buffcore/admin-shell/prototype` and the commands in the CLI ([PROTOTYPE.md](PROTOTYPE.md)).
- **Composing:** `buffcoreModules(product, options)` returns the core plus the features that are on. A feature that needs settings takes them in `options`, for example `buffcoreModules(product, { profiles: { displayPrefix: 'L', settings }, ai })`, and throws if the feature is on without them. `profiles` is a feature, built by `profilesModule({ displayPrefix, settings })`. `realtime` (v0.3) is built by `realtimeModule(config)` and comes after `profiles`; `generation` (v0.4) is built by `generationModule(config)` and comes after `ai`. From v0.5 `devices` takes `{ pairing, gate }`, `consent` `{ kinds, methods }` and `uploads` `{ kinds }`, each throwing when on without them; `push` needs none, and `in-app-notifications` is a flag `notifications` reads. The core's `privacy` takes `{ holdDays?, retention? }`, over BuffCore's finite defaults ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#retention-export-and-deletion)). From v0.6 `automation` takes `{ classes, playbooksDir?, summaryEvery? }` (the class of `ops.weekly_summary` and `support.draft_reply`, [AUTOMATION.md](AUTOMATION.md)), `ai-gateway` takes `aiGateway: { class, limits? }`, the core's `inbox` `{ reports? }` and `safety` `{ pageAt? }` over their defaults ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#report-a-problem)); `api-keys` and `mcp-server` (the `connect` module) need none. **Settings** replace these options one feature at a time (F2): `analytics` is the first, set in the composition, `defineApp({ product, modules, settings: { analytics: { activity } } })` ([the manifest's `settings`](#the-manifest)).

**The rule for adding anything:** it enters BuffCore only when a real product  or the playground uses it. **The test:** would the BuffApe dashboard (BuffCore's second product) need it the same way? Yes → BuffCore. Otherwise it stays in the product until a second product needs it.

## Packages

| Package | Purpose | Release |
|---|---|---|
| `config` | TypeScript, Biome and Vitest presets; environment schema helper (`APE_*`); `defineProduct` for `buffcore.config.ts`; from v0.2 `defineScenes`, `FRAME_SIZES` and `sceneUrl` for the prototype | v0.1; v0.2 |
| `contracts` | Zod helpers for routes and WebSocket messages; core enums | v0.1 |
| `server` | `createApp`, manifest loading, Fastify plugins (auth, audit, errors, rate limits, request context: request ID, actor, locale); the OpenAPI document at `/v1/openapi.json`; one outbound HTTP helper (timeouts, retries, logging, a test fake); `callerAccountId(ctx)` (the account the caller acts for) and `pageOf(rows, limit)` (a cursor page from `limit + 1` rows); `flushOrConflict(em)` (`em.flush()`, a clash with a unique index answered `409 conflict`); from v0.4 jobs: `enqueue` and the worker (`startWorker`, [below](#the-manifest)) | v0.1; v0.4 |
| `db` | MikroORM, `primaryId()` (the id column every entity uses: a UUID v7, made when the row is), up and down migrations, seed scenarios, encrypted secret fields; from v0.2 `matchText` and `searchConfig`, the search helper on Postgres trigram and full-text search (rules in [DATA_MODEL.md](DATA_MODEL.md)) | v0.1; v0.2 |
| `i18n` | `t()` with i18next and ICU messages, JSON catalogs per locale, `Intl` formats, the locale fallback chain, pseudo-locales `en-XA` and `ar-XB` ([LOCALIZATION.md](LOCALIZATION.md)) | v0.1 |
| `modules` | The modules below, one entry each (e.g. `@buffcore/modules/ai`) | By module |
| `sdk` | Typed client from route schemas, auth, event tracker, TanStack Query hooks; from v0.3 the live session client (`startLiveSession`) | v0.1; v0.3 |
| `emails` | React Email layout and core templates | v0.1 |
| `storage` | Private object storage over the S3 API ([Storage](#storage)) | v0.5 |
| `feedback` | An extension, the reference for writing one: members send feedback from the app; the Owner reads and closes it in the console, and a machine or an agent may close it without asking. A product adds it with `ape add @buffcore/feedback` ([EXTENSIONS.md](EXTENSIONS.md#writing-and-installing-one-as-built-f26)) | F2.6 |
| `build-agent` | A small service that builds an Expo or React Native app for iOS on your own Mac, one job at a time over HTTP, and its client; no BuffCore dependency, so any project can use it ([its README](../packages/build-agent/README.md)) | E6 |
| `tokens`, `ui` | Token pipeline and the starter themes (Neutral, Soft); React Native shell components | v0.1 |
| `app-shell`, `admin-shell` | The Expo app shell; the React DOM admin console. From v0.2 each has a `./prototype` export (the app's scene page; the admin's viewer and scene pages), for development only; from v0.3 the app shell has `useLiveSession()` | v0.1; v0.2; v0.3 |
| `cli` | The `ape` command ([AI_NATIVE.md](AI_NATIVE.md)), including `ape mcp` (a local, development-only MCP server for coding agents), `ape i18n` (extract, check; translate and pull from v0.6), from v0.2 `ape prototype` (snapshot and submit), `ape review` and `ape coverage`, and from v0.6 `ape upgrade`, `ape backup`, `ape server setup`, `ape deploy` and `ape owner add` | v0.1; v0.2; v0.6 |

Also: `.claude/skills/` (agent skills, from v0.1) and `apps/playground` (a reference product using every module; never published).

### Storage

`createStorage(env)` (`@buffcore/storage`) takes the `APE_S3_*` variables (`StorageEnv`; `APE_S3_ENDPOINT` is empty on AWS) and returns five functions. Keys are paths like `uploads/<id>/processed`, with no leading `/` and no `.` or `..` part.

- `put(key, bytes, { type? })` replaces any object under the key; `get(key)` returns a stream, or `null` when there is no such object; `remove(key)` takes no notice of a missing one; `list(prefix)` returns every object under it, in key order, each with its `key`, size in `bytes` and the time the bucket stored it (`at`); `removePrefix(prefix)` removes every object under it (end it with `/`; an empty prefix is refused).
- **Objects are private.** Every request is signed with the environment's keys (`aws4fetch`); there are no public or presigned URLs. The API reads an object and serves it to whoever may see it.
- A failed request throws a `StorageError` (`action`, `status`, `code`: S3's error code, or `Unreachable`). A missing bucket is an error, never a missing object.
- Production's bucket comes with its infrastructure. A fresh RustFS has none: `ensureBucket(env)` makes it, and tests start from `createTestStorage()` (`@buffcore/storage/testing`), which does so and puts every key under a random prefix that `drop()` removes.

## Modules

| Module | Owns | Release |
|---|---|---|
| `identity` | Adults (Better Auth), accounts, operators with 2FA, roles, sessions (sign-in methods and length set by the product). Launch: Apple and Google sign-in, passkeys, account recovery, several adults per account, small-team roles | v0.1; v0.7 |
| `audit` | One table: operator writes and named sensitive reads; who, what, when, from which screen | v0.1 |
| `ai` | Purposes, profiles, calls and agent runs, the log with cost, purpose classes, kill switch per purpose, fixtures; streamed calls with tools, call detail; providers called directly, candidate models chosen by policy, the model catalog; agent runs and `research`; switching with replay comparison; AI › Profiles and Usage and costs ([AI_GATEWAY.md](AI_GATEWAY.md)) | v0.1 (calls, log, classes, fixtures); v0.3 (streamed calls, kill switches, call detail); v0.4 (the rest) |
| `events` | Typed event names, batch insert into one table | v0.1 |
| `errors` | Error tracking: capture on the server and in the apps, scrub, group, email the Owner about new ones, Operations › Errors | v0.1 |
| `profiles` | Managed profiles (people without credentials, e.g. children): name, language, the product's settings, test profiles; pausing and resuming one (v0.6) | v0.2 |
| `content` | Items with versions and locale variants, sets (a translation of a set is a set), publish and roll back, the reader route and preview tokens (v0.2); code checks, the `qa` set state and provenance columns (v0.4) | v0.2; v0.4 |
| `generation` | A feature (needs `ai`), `generationModule({ kinds, qa, glossary })`: generation runs on the worker with code checks, AI QA (`content.qa`) and regeneration at most twice; their estimate, cancel and cost; the QA report, sending one item back, and a version's provenance; translation runs of published sets (`i18n.translate`, with the product's glossary) ([CONTENT_PIPELINE.md](CONTENT_PIPELINE.md#generation-runs)) | v0.4 |
| `inbox` | One queue for everything that needs a person ([AUTOMATION.md](AUTOMATION.md)). A module puts something in it with `openItem` and closes it from its own action with `resolveByRef`; there is no generic resolve route. Only the inbox writes its rows: other modules read and change their items through its service (`findItem`, `closeItem`, `updateDetail`, `listItems`, `countResolved`, …). Its kinds are open: a package adds one with `inboxKinds.add({ <kind>: { audited?, opened?, conversation? } })`; a conversation supplies `messages(ctx, { id, ref })`, its offered `reply` action and sensitive `holds`, with messages kept in the extension. Reading one is audited; `askForDraft(ctx, itemId)` tells `onMessage` in the caller's transaction. An item may carry a severity, which Safety's order lists gravest first | v0.2 (reviews); v0.6 (report a problem, AI drafts); v0.7 (support conversations) |
| `safety` | A feature (F2.5; v0.6's flags, out of the inbox's core): safety flags, the inbox kind `flag` it adds. Product code raises them with `raiseFlag` (`@buffcore/modules/safety`), a report category can land as one, a flag at or above `pageAt` pages every active Owner, a person decides each (`safety.decide_flag`) and the product hears it (`onFlagDecided`) ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#safety-flags)) | F2.5 |
| `rules` | Core. What a call to an action does, through every door: each action's rules (its packages' defaults, `defaultRules.add(…)`, or the Owner's) run it, hold it for a person to approve, or refuse it; approvals (`requestApproval`), decided in the console ([AUTOMATION.md](AUTOMATION.md#rules-and-approvals-as-built-f24)) | F2.4 |
| `realtime` | Ticketed WebSocket, typed messages with sequence numbers, session log, resend on reconnect | v0.3 |
| `ops` | Health; kill switches with fallbacks (one per AI purpose plus the ones modules name; work checks `isOff(ctx, key)`, [ADMIN_SHELL.md](ADMIN_SHELL.md#operations-v01-v03-v06)); services, the providers modules register, set up and turned on by the Owner (code reads them with `serviceConfig(ctx, key)`, [ADMIN_SHELL.md](ADMIN_SHELL.md#admin-v01)); maintenance mode (the switch `apps`: the apps' routes answer 503 with a translated notice; admin keeps working), the service status screen, and backups (`runBackup`, `testBackup`, `listBackups`, `restoreBackup`, which `ape backup` runs, [ARCHITECTURE.md](ARCHITECTURE.md#environments-and-deployment)); feature flags when a product needs them | v0.1; v0.3 (kill switches); v0.6 |
| `connect` | API keys and gateway keys, OAuth 2.1 for MCP clients, the app's MCP server (`/mcp`: routes marked `mcp: true` as tools, reads read-only; playbooks as prompts), outside MCP servers as agent tools (when an agent needs them); outgoing and incoming webhooks, connected apps (v0.7) ([CONNECT.md](CONNECT.md)) | v0.6; v0.7 |
| `gateway` | The AI gateway over HTTP (the `ai-gateway` feature): an OpenAI-compatible endpoint at `/v1/gateway` for any app holding a gateway key; every call is the purpose `ai.gateway`, in the class the product gives it ([AI_GATEWAY.md](AI_GATEWAY.md)) | v0.6 |
| `devices` | Device grants, pairing codes, profile gate (PIN), revocation; the `device` and `profile` actor kinds ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#devices-in-profile-mode)) | v0.5 |
| `consent` | Product-registered consent kinds, records, withdrawal, pluggable verification, legal texts versioned per language ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#consent)); Launch: terms and privacy-policy acceptance with version and language | v0.5; v0.7 |
| `notifications` | Core. `notify` with the kinds modules declare, email through the email service that's on (Resend, Amazon SES or SMTP), an in-app list (with `in-app-notifications`), preferences, quiet hours, the delivery log, each message in the recipient's language; Launch: lifecycle sequences, unsubscribe, in-app announcements | v0.5; v0.7 |
| `push` | A feature: push tokens for members, operators and devices, sent by FCM (the default on every platform), APNs or web push, each a service in Admin › Services; fake push in development | v0.5 |
| `privacy` | Core. Sensitive-field marks drive redaction; export, deletion with a hold and retention jobs across modules ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#retention-export-and-deletion)); Launch: privacy requests with legal deadlines (as inbox items) | v0.5; v0.7 |
| `uploads` | Private uploads, processed by a job, short retention ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#uploads)) | v0.5 |
| `automation` | Actions, autonomy dials (Off, Draft, Ask first; each a rule since F2.4), AI drafts, playbooks in the repository, drafted replies to reports and the weekly summary (calls), agents' action tools (v0.6); playbooks edited in the console, dial suggestions (v0.7) ([AUTOMATION.md](AUTOMATION.md)) | v0.6; v0.7 |
| `analytics` | Counts as queries over events and live sessions: people active, sessions, use by language (v0.6); funnel, retention, revenue, AI cost per customer (v0.8) | v0.6; v0.8 |
| `mailboxes` | An optional connector that reads one IMAP folder through the worker and sends through SMTP. Extensions call `connectMailbox`, `disconnectMailbox`, `listMailboxes`, `sendFromMailbox` and `mailboxCounts` from `@buffcore/modules/mailboxes`. New messages go to `notifications.onInboundMail`. | v0.8 |

`sendMail(app, mail)` accepts optional `OutgoingMail.fromName` (the name this one email shows as its sender, plain text: BuffCore cleans and quotes it, refuses an empty or over-78-character one, and the email service's address never changes), `OutgoingMail.from` (one bare address to send this email as, set by a product's own code and never from an end user's text: Amazon SES allows only the service's own address or one on a domain it lists as verified, and Resend and SMTP only the service's own address; any other is refused before a send), `OutgoingMail.replyTo` (one bare address), `inReplyTo` and oldest-first `references` (`<local@domain>` Message-IDs), validates them (CR, LF and NUL are refused in `to`, `from`, `fromName` and `subject`) before sending through Resend, Amazon SES or SMTP (the mail's reply address wins over SMTP's default), and preserves them in the test outbox and development files; inbound mail stays in the extension's own route.

For bulk and marketing mail, set `OutgoingMail.listUnsubscribe` to `{ url, oneClick? }` when calling `sendMail`, using an HTTPS URL of at most 900 characters, with no control characters or malformed percent escapes. The sender adds `List-Unsubscribe: <url>` and, when `oneClick` is `true`, `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. RFC 8058 one-click also needs the mail signed with DKIM over both headers and a POST endpoint at the URL that unsubscribes the person without a sign-in; BuffCore sends the headers and the product provides both.

## Releases

Modules not built yet (billing, support, site, help, orgs, campaigns) are not listed here.

## The manifest

Every module, BuffCore's or a product's, declares what it adds to the app in one small, typed manifest. It holds only fields that something reads; other fields arrive with the feature that reads them.

**The reference module** is `tasks`, the smallest whole feature in a product's layout: one table, a list and a create route, an operators' list with a role, privacy hooks, an admin view, an app view, English and Spanish, a route test and view tests. It ships with the CLI in `packages/cli/templates/example/`; `ape create --example` adds it to a new product, wired into the composition, the admin and the app, with its migration. The `ape-add-feature` skill walks adding a feature in order, pointing at its file for each step.

```ts
// a tutoring app: apps/api/src/modules/classsync/manifest.ts (illustrative)
export default defineModule({
  key: 'classsync',
  description: 'Parents upload schoolwork; AI matches it to skills; the parent confirms.',
  scope: 'app', // a product's module: its migrations are recorded in app_migrations
  requires: { buffcore: '>=0.7.0 <0.8.0', modules: ['uploads', 'ai', 'profiles'] },
  entities: [Upload, Finding],
  migrations, // import migrations from './migrations/index.ts'
  seeds: { 'design-story': seedStory },
  routes: [handle(createUpload, create), handle(getFindings, list), handle(reprocessUpload, reprocess)],
  jobs: [
    { name: 'classsync.extract', run: extractUpload },
    { name: 'classsync.tell', on: 'sync_confirmed', run: tellParents }, // a subscriber
  ],
  events: { sync_confirmed: { subject: 'profile', props: { matches: 'number' } } },
  purposes: [{ key: 'classsync.extract', class: 'child-facing', kind: 'call', instructions: { v1: '…' }, output: Findings }],
  // Values in the composition: defineApp({ …, settings: { classsync: { photoRetentionDays: 3 } } })
  settings: z.object({ photoRetentionDays: z.number().int().max(30).default(7) }),
  contributes: [
    notificationKinds.add({ 'classsync.matched': matched }), // notifications' registry
    onDeleteProfile.add(deleteUploads), // profiles' hook point
    onExportAccount.add(exportUploads), // privacy's
  ],
  catalog: { en, es }, // the module's strings
});
```

| Field | Declares | Read by |
|---|---|---|
| `key`, `description` | A unique key; one paragraph for people and AI | `ape manifest` |
| `scope` | `'buffcore'` (BuffCore's modules) or `'app'` (a product's, and an extension's: `defineExtension` sets it) | the migration runner |
| `reads`, `hosts` | An extension's only (`defineExtension`): the sensitive kinds it holds or receives, and the only hosts it calls; the product's grant must cover both ([EXTENSIONS.md](EXTENSIONS.md#writing-and-installing-one-as-built-f26)) | `server` (at start), `outbound(ctx)` |
| `requires` | The BuffCore releases it runs on (a range, `>=0.7.0 <0.8.0`, or a bare minimum, `0.5.0`), and the modules it needs | `server` ([fails at start](#what-fails-at-start) if unmet) |
| `entities`, `migrations`, `seeds` | Owned entities; the list of migrations (reviewed SQL with `up` and `down`, in `migrations/index.ts`); parts of named seed scenarios | `server`, `db`, `ape` |
| `routes` | Route schemas bound to handlers with `handle()`; an action offered to machines may also say what it changes, for its AI draft: `handle(route, handler, { describe })` (v0.6, [AUTOMATION.md](AUTOMATION.md#dials-and-ai-drafts-as-built-v06)). A schema names its roles (admin routes), an optional `action` marking (`risk: 'low' \| 'high'`, `alwaysHuman`), an optional `audit: 'sensitive-read'`, an optional `preview: true` (a write the admin's embedded app may call, v0.3; [IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#preview-actors)), optional `actors` (added kinds that may call it) with `actorsOnly: true` when no other caller may, the kernel's kinds included (HS1), a `name` on every route (snake_case, unique in the module, `<verb>_<object>` without the module's own word: `publish_set`; or the app won't start; its key `<module>.<name>` names it in the audit log, rules, approvals, `runAction`, agents' tools and MCP), `mcp: true` (offered to machines and agents; an offered write must be an action) and `carries` (the sensitive kinds it holds), and a `description` the AI reads | `server`, `rules`, `connect` |
| `jobs` | Named jobs, `{ name, run(payload, ctx) }`, queued with `enqueue(ctx, name, payload, { key?, delay? })` (see below); `every` (a cron pattern, in UTC) runs one on a schedule, as the system; `on: '<event>'` makes it a subscriber, run once for each such event; `tries` (5 unless set) | the worker |
| `worker` | Starts a trusted module's long-lived service and returns its async `stop` function. The worker stops it before closing the app. | the worker |
| `events` | Its events by name, each with the type of its subject and typed props (IDs, enums, numbers, booleans; never free text): `{ note_created: { subject: 'note', props: { titled: 'boolean' } } }` ([EVENTS_ANALYTICS.md](EVENTS_ANALYTICS.md#declaring-events)) | `events` (rejects unknown names) |
| `eventsFromSettings` | Optional callback deriving event declarations (including allowed prop values) from this package's validated settings; runs once at composition. Declare each event here or in `events`, once | `server` (composition), `events` |
| `purposes` | AI purposes: key, class, kind, instructions by version, an optional output schema, code check, fallback and `research` (the model searches the web). Read as `ai.purposes` | `ai` (rejects undeclared purposes and uncleared providers) |
| `services` | Providers it can use (v0.5), by key: a channel, a label, fields (plain or `secret`), a `test`, fields it makes itself (`generate`), a field's `choices` (a select), a `note` shown under its name, and `refuse` (settings it can't use in this environment). Read as `ops.services` | `ops` (Admin › Services) |
| `switches` | The kill switches it names besides its purposes' (each purpose has one), `{ key: { description } }`, e.g. `exports`. Off stops that work, and its fallback answers. Read as `ops.switches` | `ops` (v0.3) |
| `contributes` | What it adds to other packages' [registries and hook points](#registries-and-hook-points), with the handle each owner exports. Among them: the kinds of message it sends with `notify`, `notificationKinds.add({ 'notes.ready': ready })` (`@buffcore/modules/notifications`: who each may reach, its channels, `label`, `optional`, `urgent`, its email template and its push and in-app text); the content kinds it publishes, `contentKinds.add({ tip: { schema, description?, checks?, humanTranslationOnly? } })` (`@buffcore/modules/content`: a Zod object schema per kind, its code checks by short code, and whether only people translate it, [CONTENT_PIPELINE.md](CONTENT_PIPELINE.md#code-checks)); and its answers to privacy's hook points. A kind with a mistake fails at start | the registry's owner |
| `settings` | A Zod object schema: what the product sets for it in code. The values sit in the composition under its key, `defineApp({ …, settings: { notes: { perDay: 5 } } })`, checked against the schema at start, defaults filled in; code reads them with `settingsOf(app, key)`. Keys, secrets and anything an Owner sets in the console are Services' | `server` |
| `hooks` | Its answers to the kernel's five hook points by name: `server.authenticate` (who is behind a request; `identity`, `content`'s preview, `devices`, `connect`), `server.audit`, `server.onError`, `server.sendMail` and `server.everyMinute` (`notifications`). A package's hook point is answered with its owner's handle in `contributes` ([below](#hook-points-by-owner)); naming one in `hooks` stops the start | `server` |
| `catalog` | The module's strings: the English source in code, other languages as JSON | `i18n`, `ape i18n check` |
| `plugin` | Raw HTTP routes outside the route system (e.g. the sign-in library's `/v1/auth/*`) | `server` |

**Screens register in the shells,** not in the server manifest, so the API bundle never pulls in React: the admin console takes its sections in `createAdmin({ sections })` and the app shell its routes in `createAppShell(…)`; `ape manifest` lists the server side. An extension's package brings its own in its `./admin` and `./app` entries, which `createAdmin({ extensions })` and `createAppShell({ extensions })` take from the generated lists ([EXTENSIONS.md](EXTENSIONS.md#writing-and-installing-one-as-built-f26)).

- **Jobs run on the worker**, a process the product declares in `buffcore.config.ts` (`processes: [{ name: 'worker', entry: 'src/worker.ts' }]`, whose file calls `startWorker(composition, env)`), `APE_WORKER_CONCURRENCY` (4) at a time. The queue is one table of the kernel's, `buffcore_jobs`, in the product's database:
  - **Queued with the write that caused it.** `enqueue` writes through `ctx.em`: inside a transaction, the job exists once that commits and never if it rolls back. `key` makes one job per key while it waits or runs; `delay` holds it that many milliseconds. The payload waits in the database, so it holds IDs, not content.
  - **Done with its own writes.** The worker claims a ready job with `SKIP LOCKED` (two workers never run one job, nor one tick of a schedule) and runs it in a transaction that holds its row: its writes through `ctx.em` commit together with its done mark. A job runs as the actor who queued it, in their language and under their request ID.
  - **Tries again, then waits for a person.** A job that throws (or whose worker dies mid-run) rolls back, goes to Operations › Errors (`source: 'worker'`), and runs again after 1 minute, then 5, 30 and 120; after its last try (`tries`, 5 unless set) it waits in the dead-letter list, where `ape jobs` lists it and `ape jobs retry <id>` or `drop <id>` decides it, until retention drops it ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#what-each-module-does-v05)). So **a job must be safe to run twice.** For anything outside the database (an email, a webhook), `ctx.job.key` is the same on every try: give it to the service as its idempotency key, and the effect happens once (`notifications.send` gives it to the email and push providers).
  - **Work that shows as it goes.** A job whose writes must be seen while it runs, or must stay when it fails (a generation run's progress, a deletion that tells people after its commit), writes through an entity manager of its own, `{ ...ctx, em: ctx.em.fork() }`, and finds its own state on a second run (the run no longer queued).
  - **Schedules** (`every`): one tick waits in the queue at a time; each ends by queueing the next. On SIGINT or SIGTERM the worker takes no new jobs and lets the running ones finish. Tests run ready jobs with `drainJobs(app)` and read the queue with `queuedJobs(app, name?)`, from `@buffcore/server/testing`.

  BuffCore's own jobs are generation runs (`generation.run`) and replay comparisons (`ai.replay`); from v0.5 sending a message (`notifications.send`), the consent receipt, privacy exports and deletions (`privacy.*`) and the daily retention run (`privacy.daily`, on a schedule), and processing an upload (`uploads.process`); from v0.6 a safety flag's pages (`safety`'s, still named `inbox.page_owners`; the second one delayed 15 minutes), a report's drafted reply (`automation.draft_reply`) and the weekly summary (`automation.weekly_summary`, on a schedule); from v0.7.3 operator alerts (`notifications.alerts`, every minute, and `notifications.digest`, every 15 minutes). An agent run (`ai.agent`) happens only inside a job.
- **Sensitive marks live on entity fields,** not in the manifest ([DATA_MODEL.md](DATA_MODEL.md)).
- **What may leave through the API, MCP and connected apps** is a product setting of `connect`: the sensitive kinds allowed out (default: none). MCP tools still follow the caller's roles and each action's rules ([CONNECT.md](CONNECT.md)).
- **Default rules** for a module's actions are a contribution to the `rules` package: `contributes: [defaultRules.add({ action: 'notes.share', when: [['body.people', '>', 10]], do: 'approve' })]` (`@buffcore/modules/rules`). An Owner's rules for an action replace them; with none, people run and machines and agents wait ([AUTOMATION.md](AUTOMATION.md#rules-and-approvals-as-built-f24)).
- **`ape manifest`** prints the composed app inventory for people and AI: each module's `contributes`, the contributions skipped because their owner isn't composed, settings for modules that aren't, and why the app wouldn't start when it wouldn't. It is generated, so it can't drift.
- **The format is public API.** A breaking change needs upgrade notes; a big one, a decision record.

### Registries and hook points

A module can open its own list for others to add to, with no edit to `@buffcore/server` (the kernel contract).

- **A registry belongs to the module whose key starts its name.** The owner makes the handle and exports it from its public entry: `export const notificationKinds = registry<NotificationKindDef>('notifications.kinds', { check })`, where `check(entry, key)` returns a reason to refuse an entry, or nothing. Others add entries by key in `contributes`; the owner reads them with `notificationKinds.entries(app)`, in composition order.
- **A hook point is a registry of functions,** one per module: `hookPoint<F>('paint.onMix', 'all')` calls every answer in composition order; `'first'` returns the first answer that isn't null. Others answer it with `onMix.add(fn)` in `contributes`; the owner calls `onMix.call(app, …args)`, or each answer on its own from `onMix.answers(app)` (by module, as privacy's retention does).
- **A contribution to a module that isn't composed is skipped,** so cooperation stays optional; `ape manifest` shows it.
- **The fields `purposes`, `services` and `switches`** are read as contributions to `ai.purposes`, `ops.services` and `ops.switches`.

### Service secrets in a host store

An Owner can save a `ServiceSetting` as a literal string or a strict `{ ref: "host/key" }` for a secret field. References are opaque, nonblank keys of at most 1,000 characters, without control characters or newlines. Today's core fields are `smtp.password`, `resend.apiKey`, `resend.webhookSecret`, `fcm.serviceAccount`, `apns.privateKey`, `web.privateKey`, `apple.privateKey` and `google.clientSecret`; product-declared `secret: true` fields accept references too. A web push reference requires its matching public key. The existing encrypted settings JSON holds the reference; saving never fetches its value. API replies keep the secret's `value` null and may mark it `external: true`.

The host sets `resolveSecret` on the `Composition` passed to both `startApi(composition, env)` and `startWorker(composition, env)`: `defineApp({ ...composition, resolveSecret })` or `startApi({ ...composition, resolveSecret }, env)` is typed. Both starters forward it into `createApp`. `ResolveSecret(ref, { purpose, signal })` returns the current nonempty value (at most 65,536 UTF-8 bytes) or refuses with `null`. Bind the resolver to one product and environment. The `<service>.<field>` purpose is a label, not proof of who is asking: any code in the process can call `app.resolveSecret` with any purpose string. A missing resolver refuses a reference before saving. At use, refusal, malformed answers and exceptions fail the action; a five-second race aborts the signal and discards late answers, without retry or fallback.

`serviceConfig(ctx, key)` resolves once per field for that action; never keep its result in a transport or closure after the action. Its optional field list selects only the credentials the action uses. `storedServiceConfig` reads stored settings for presence and public configuration without fetching values. The five-second settings cache holds stored settings only; literal strings reach consumers exactly as stored. Email, push broadcasts, service tests, webhook checks and sign-in requests resolve separately, so rotation and revocation apply on the next action, including with warm provider token caches. A broadcast resolves each provider it needs once, before sending to any target; every target shares that action's credentials, and a resolver refusal stops the whole broadcast.

For a product-declared provider, catch failures with `throw referenceFailure(ctx, fields) ?? error` (from `@buffcore/modules/ops`), using the original resolved fields. Reference-backed provider failures withhold their reason without claiming the secret is unavailable; only a resolver refusal or timeout says that. Service tests record failed resolution as failed, replacing any older successful test. Webhooks reject malformed or expired Svix headers before resolution and return a generic failure if resolution fails. Privacy exports and backups never fetch secret values; backups keep the stored references.

An Owner who controls `smtp.host` can point it at their own server and receive the password; this is inherent in configuring SMTP.

**The host's agent can read and propose a service's settings (HS1)** when the product turns it on: `hostSettings` in `buffcore.config.ts` names the service and its allowed fields. The host sets `APE_HOST_KEY_SHA256` to the SHA-256 of a random key of 32 bytes or more in the product's settings, keeps the key in its vault, and calls `GET` and `POST /v1/host/settings` with `x-host-key`. A secret field goes in only as a reference the host's `resolveSecret` answers; each proposal is applied only when an Owner approves it ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#machine-and-mcp-access)). Since a proposal can move `smtp.host`, the Owner who approves it decides where the password goes, as in Admin › Services; the approval says so in a line of its own. References are the host's to scope: BuffCore can't tell whether a reference belongs to this product, so the host's `resolveSecret` answers only this product's and environment's references.

### Hook points by owner

The kernel keeps five hook points, called through `app.hooks`: `server.authenticate`, `server.audit`, `server.onError`, `server.sendMail`, and `server.everyMinute` (every minute on the API, on one of its instances: work that can't wait for the worker). Every other one belongs to the package it is about (F2.5, the kernel contract §4); its handle comes from that package's entry, and a module answers it with `<handle>.add(fn)` in `contributes`.

| Owner (entry) | Handle (name) | Answered by, and when |
|---|---|---|
| `privacy` | `onExportAccount` (`privacy.onExportAccount`) | Every module with personal rows: its part of an account's export, given `{ accountId, userIds, subjects }` |
| `privacy` | `onDeleteAccount` (`privacy.onDeleteAccount`) | Its rows of an account, given who goes, read first: `{ accountId, userIds, subjects: { profile, device }, anonymousId }` |
| `privacy` | `onDeleteSubject` (`privacy.onDeleteSubject`) | One subject deleted alone (`{ type, id, accountId, anonymousId }`): a module that keeps rows by any person's ID forgets it; `profiles` answers for its own and calls its hook point |
| `privacy` | `onRetention` (`privacy.onRetention`) | Rows past their days, each module on its own |
| `privacy` | registry `privacySubjects` (`privacy.subjects`) | A noun a person's data hangs on: its IDs in an account (`ofAccount`), whether a member may delete one alone (`alone`), and optionally its name by ID for the privacy emails and replies (`name`; without it, `alone` answers). `profiles` adds `profile`, `devices` adds `device` |
| `profiles` | `onDeleteProfile` (`profiles.onDeleteProfile`) | A module with rows about a profile: `{ profileId, accountId, anonymousId }`, in the deletion's transaction |
| `profiles` | `onProfileCreated` (`profiles.onCreated`) | A product setting up its rows for a new profile, in its transaction (`{ id, accountId, isTest }`) |
| `identity` | registry `actorKinds` (`identity.actorKinds`) | A package adding an actor kind ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#actors)) |
| `identity` | `previewSubject` (`identity.previewSubject`; it replaces `profiles.testProfile`, which goes) | The owner of a preview's subject type: what the preview shows of it (`profiles`: a test profile), or null |
| `identity` | registry `parts` (`identity.parts`); `actsFor` (`identity.actsFor`); `rightsStep` (`identity.rights`) | A package whose routes act on a part of an account (BuffApe: `project`) says how to find its account; `connect` says which operator an API key acts for; identity answers the pipeline's rights step itself ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#rights-in-an-account-w9)) |
| `consent` | `consentMissing` (`consent.missing`), `onConsentWithdrawn` (`consent.onWithdrawn`) | `consent` answers the first (`devices` and `uploads` ask it); a product answers the second |
| `notifications` | `onInboundMail` (`notifications.onInboundMail`) | A mail arrived at `POST /v1/inbound/<source>` and was proved: an extension parses, threads and routes it, given `{ service, envelopeTo, messageId, inReplyTo?, references?, verdicts, receivedAt, raw }` with `raw` sensitive, in the transaction that also records the mail as handled |
| `notifications` | `sendPush` (`notifications.sendPush`), `deviceRecipient` (`notifications.device`), `callerDevice` (`notifications.callerDevice`), `deviceNamesOf` (`notifications.deviceNames`) | `push` sends; `devices` says who a device recipient is, which device a caller acts from, and devices' names |
| `inbox` | `onReport` (`inbox.onReport`), `onMessage` (`inbox.onMessage`); registry `inboxKinds` (`inbox.kinds`) | `automation` drafts report and conversation replies; `safety` adds the kind `flag` |
| `safety` | `onFlagDecided` (`safety.onFlagDecided`) | A product's own protocol after a person decides a flag, in the decision's transaction |
| `ops` | registry `statusChecks` (`ops.checks`); `providerStatus` (`ops.providers`), `channelCounts` (`ops.channelCounts`) | Any module or extension adds its own lines to Operations › Status, keyed under its key: `{ name, check(ctx), screen? }`, run on read; a check may answer a list, one line per item ([ADMIN_SHELL.md](ADMIN_SHELL.md#operations-v01-v03-v06)); `ai` and `notifications` answer the other two |

Kernel packages never import an optional one: `privacy` reaches profiles and devices through `privacySubjects`, `identity` a preview's test profile through `previewSubject`, and `identity` answers privacy's hook points by their names, since privacy builds on identity.

### Boundaries

A module touches only its own tables and reaches another module only through that module's public entry: its `index.ts` (`../identity/index.ts` inside BuffCore), or its package export (`@buffcore/modules/identity`) (the kernel contract §7). `ape check boundaries`, in `pnpm lint` and so in `pnpm verify`, in BuffCore and in every product, reads each module's files against the owner map `ape manifest` gives (each module's folder and tables) and fails on:

- **an import of another module's other files** (`../identity/service.ts`). The message names the entry to import from instead, or says the entry doesn't offer it yet: ask that module for a service;
- **an import of another module's entity**, even through its entry (`AccountMember`): call its services instead;
- **SQL naming another module's table**, in a string or a query builder's table;
- **an import of a package a cloud added** from outside the repository (`.ape/added.json`): the product never imports one, so it still builds once the list is gone ([EXTENSIONS.md](EXTENSIONS.md#writing-and-installing-one-as-built-f26));
- **in an extension's package** (a module made with `defineExtension`), raw network, file and process access: a call to `fetch`, or an import of `node:http`, `node:https`, `node:http2`, `node:net`, `node:tls`, `node:dns`, `node:dgram`, `node:child_process`, `node:fs`, `node:fs/promises` or `node:worker_threads` (with or without `node:`). Each line names the file and the line, and says to call out through `outbound(ctx)`, to the hosts its grant names. Its tests and tools (`scripts/`, `tools/`, config files) are exempt.

To use another module:

- **Call its services** from its entry: identity's `findPeople`, `findAccount`, `accountMembers` (those with an account role) and `activeOperators`; profiles' `findProfiles`, `listProfiles` and `seedProfile`; content's finders (`findItems`, `findVersion`…) and actions (`createItem`, `saveDraft`, the set actions, `seedPublished` for seeds); inbox's `openItem`, `openItemAbout` and `resolveByRef`. Each returns plain rows, never entities to change.
- **Join its SQL relation** when one query reads its rows with yours, so it stays one round trip (an API key's or a device's check on every request): `join ${IDENTITY_SQL.activeOperators} o on o.user_id = k.operator_id`. A relation is a subquery with the columns its owner offers (`IDENTITY_SQL`, `PROFILES_SQL`, `CONTENT_SQL`, `AI_SQL`, `EVENTS_SQL`, `REALTIME_SQL`, `ERRORS_SQL`, `OPS_SQL`).
- **Contribute to its registry or hook point** when it shouldn't know you, or when importing you would make two modules import each other ([above](#registries-and-hook-points)): `connect` adds sign-in plugins to identity's `identity.authPlugins`; `ai` and `notifications` answer ops' `ops.providers` and `ops.channelCounts` for Operations › Status; `devices` answers `notifications.deviceNames`.

Tests and test helpers (`*.test.*`, a `test/` folder, `testing.ts`) may reach in. Code outside every module isn't held: the composition, and the admin and the app importing a module's `contract.ts`. Two reach-ins wait for F2.4's approval service and are listed, not failed: `automation`'s SQL on `inbox_items` and `ai`'s reads of it.

### What fails at start

`resolveComposition()` (`@buffcore/server`) checks the composition once, when the API, the worker, a CLI command that opens the app or a test app starts, and stops it with a message naming the module and what to do, when:

- a key is listed twice, a required module isn't composed, or BuffCore is outside a module's `requires.buffcore`;
- `requires` form a cycle (named, `a → b → a`);
- a table, a route (method and path), an event, a job or a registry entry is declared by two modules (both named), or a route has no good name;
- an event declares more than its `subject` and `props`, or a job's `every` isn't a cron pattern, its `tries` isn't a whole number, or its `on` names an event no composed module declares;
- an extension (made with `defineExtension`) names anything without its key, keeps tables without answering privacy's export and delete, holds a sensitive kind its `reads` doesn't name, has `plugin` or `hooks`, or declares more than the product's grant in `buffcore.config.ts` ([EXTENSIONS.md](EXTENSIONS.md#writing-and-installing-one-as-built-f26));
- a registry's owner refuses an entry (a notification kind without channels, say);
- settings don't fit their module's schema, or name a composed module that has none.

Modules are composed after the modules they require, otherwise in the order listed (BuffCore's first, as `buffcoreModules` returns them). The result is indexed once (routes and actions by key, jobs, events and their subscribers, registries and settings), so finding a route, a job, an event or a hook's answers no longer scans the module list. `has(app, key)` answers whether a module is composed; `product.features` turns BuffCore's features on, and stays the answer for a flag with no module of its own (`in-app-notifications`, `api-keys`, `mcp-server`).

## What stays in products

- Domain models and engines (a tutoring app's Learning Map, learner model, tutor) and product-only admin views (Lesson Studio).
- Visual identity and characters (a tutoring app's Cobalt theme, Pebble, avatars, math blocks).
- Policy values: prices, retention periods, consent wording, who may message whom, supported languages.
- Translations of its own strings and content, and a glossary per language (a tutoring app: math vocabulary matching local schools).
- Mechanisms one product uses: a tutoring app's seat pools, waitlist lanes, sponsors and referral rewards (its `growth` module).

When a second product needs one of these, it moves into BuffCore through a decision record and a release.
