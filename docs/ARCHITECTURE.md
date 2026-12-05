# Architecture

A product on BuffCore is BuffCore's modules plus the product's own. BuffCore supplies the server, the admin console shell and the app shell; the product registers what is unique to it.

## The shape of a product

```
 App (Expo: iOS, Android, web)            Admin console (web)
 @buffcore/app-shell + product screens      @buffcore/admin-shell + product screens
        │ HTTPS · WebSocket
        ▼
 API process ── worker process ── product processes (optional)
 BuffCore modules + product modules, one codebase
        │
        ▼
 PostgreSQL · Redis · S3 storage · AI providers (through the `ai` module, text only)
```

Composition in code (illustrative):

```ts
// product repo: apps/api/src/app.ts
export default defineApp({
  product, // buffcore.config.ts
  modules: [
    ...buffcoreModules(product, {  // the core and the features that are on, with their settings
      identity: { roles: ['curriculum', 'support', 'analyst'] },
      ai,                         // child-facing and authoring classes, each with its cleared providers
    }),
    curriculum, tutor,            // the product's modules
  ],
  settings: { analytics: { activity: ['lesson_done'] } }, // by module, checked against its schema
});
```

The composition is checked once at start, and stops there on anything declared twice or missing ([MODULES.md](MODULES.md#what-fails-at-start)). The admin console and the app shell are composed the same way, from each module's manifest ([MODULES.md](MODULES.md)).

## Module anatomy

BuffCore modules and product modules have the same shape:

```
<module>/
  manifest.ts    what the module adds to the app
  entities.ts    MikroORM entities; sensitive fields are marked here
  migrations/    reviewed SQL with up and down, listed in index.ts, namespaced to the module
  routes.ts      route handlers
  service.ts     functions other modules call
  jobs.ts        queue processors and schedules
  admin/         admin screens (React DOM)
  app/           app screens (React Native)
  locales/       translation catalogs: English source in code, JSON per locale
  *.test.ts
```

- **A module owns its tables.** Other modules call its service, and react to it through hooks.
- **One action, four doors.** A business action is one function. The admin button, the REST API, an MCP tool and an AI agent all call it, with the same role check, autonomy dial and audit ([CONNECT.md](CONNECT.md), [AUTOMATION.md](AUTOMATION.md)).
- **BuffCore never imports product code.** Products extend it only through the extension points.

## Core and features

`createApp` reads the product's `buffcore.config.ts` and loads the core plus only the features turned on: their entities, migrations, routes, jobs, screens and native modules. Everything else is left out of the build ([FEATURES.md](FEATURES.md)).

## Extension points

A product never edits BuffCore code. It customizes through:

| Mechanism | Examples |
|---|---|
| **Configuration** | Roles, profile labels, consent kinds, sensitive-field kinds and retention, AI purpose classes, plans and prices, who may message whom, supported languages, which sensitive kinds may leave through MCP and the API (default: none) |
| **Registration** (the manifest) | Entities, routes and actions (and which are offered over MCP), jobs, events, AI purposes, notification kinds, services (providers an Owner turns on), settings, admin screens and People tabs, app screens; entries in other modules' registries and hook points (`contributes`, [MODULES.md](MODULES.md#registries-and-hook-points)) |
| **Hooks** | Hook points of the packages they are about ([MODULES.md](MODULES.md#hook-points-by-owner)): `profiles.onCreated`, `profiles.onDeleteProfile`, `privacy.onExportAccount`, `consent.onWithdrawn`, `safety.onFlagDecided`, `billing.onSubscriptionChanged` (v0.7) |
| **Slots** | Admin: tabs on People, Overview panels. App: settings sections, account screens. |
| **Theme tokens** | Brand, type, color and spacing values on BuffCore's semantic token names |

If these can't express a need, the product files a [product request](RELEASES_AND_UPGRADES.md#product-requests).

## Data stores and processes

| Store | Holds |
|---|---|
| **PostgreSQL 18** | The single system of record: everything durable, including events, the job queue, the AI log, audit and session logs. Search too: the `matchText` helper on trigram and full-text search, no search service (v0.2; rules in [DATA_MODEL.md](DATA_MODEL.md#conventions)). Partitions only when volume needs them. |
| **Redis 8** | Rate limits, WebSocket fan-out, short-lived tickets, cache, heartbeats. Never the only copy of anything. Every key and channel starts with the app's prefix (`APE_REDIS_PREFIX`), so several apps can share one Redis ([MONOREPO.md](MONOREPO.md#environment)). |
| **S3 API** | Uploads, assets, exports, backups, through `@buffcore/storage`: private objects only, read through the API. RustFS in development and on a single server; any S3 service as a stack grows. |

One image, a start command per process, sharing modules, Postgres and Redis:

- **API:** HTTP and the WebSocket. From v0.6 it also serves the app's MCP endpoint (`/mcp`) for MCP clients and other apps ([CONNECT.md](CONNECT.md)).
- **Worker:** jobs (from v0.4), schedules (v0.5) and event subscribers (F2.3), from the job queue in Postgres (`buffcore_jobs`, the kernel's one table): a job is queued in the transaction of the write that caused it and done in the transaction of its own writes, tries again after a failure or a crash, then waits in the dead-letter list (`ape jobs`); any number of workers share the queue ([MODULES.md](MODULES.md#the-manifest)). A job runs under the request ID of the request that queued it, so its AI calls and errors carry that ID.
- **Product processes** (optional): what the product declares in `processes`: Node processes from the same image (e.g. a tutoring app's speech service), and containers, an image pinned by digest or one built from a Dockerfile, each with its health check, size, count, port on 127.0.0.1 and volume ([FEATURES.md](FEATURES.md#one-file-says-what-a-product-uses)).

**API conventions** (v0.1), fixed now because they are hard to change later: the `/v1` prefix, cursor pagination, one error shape (code, message key, details), idempotency keys on writes, a request ID on every response, and rate limits per caller. The OpenAPI 3.1 document is generated from the route schemas (`/v1/openapi.json`).

**Shared foundations** (v0.1):

- **Request context:** every request gets a request ID, its actor (member, device or profile, operator, API key or agent run) and its locale. The context follows the work into jobs, logs and AI calls.
- **Outbound HTTP:** calls to outside services go through one helper with timeouts, retries and logging. Tests use its fake; they never call a live outside service.
- **Secrets at rest:** secret fields (OAuth tokens, webhook secrets, connection credentials, an email or push service's keys) are encrypted with a key from the environment. API keys, pairing codes, device grants and PINs are stored hashed.

Tables: [DATA_MODEL.md](DATA_MODEL.md). Sessions: [REALTIME.md](REALTIME.md). AI: [AI_GATEWAY.md](AI_GATEWAY.md).

## Notifications and observability

- **Email**, **push** and an **in-app list** (a bell), with preferences, quiet hours and a delivery log (v0.5). A module declares its kinds of message and calls `notify`; every message renders in the recipient's language. Each channel sends through a provider an Owner turns on in Admin › Services, behind one small interface per channel and one file per provider: Resend or any SMTP server for email; Firebase Cloud Messaging for push on iOS, Android and the web, with APNs directly and web push (VAPID) as alternatives. With none on, tests keep messages in memory, development writes files, and production fails the message honestly. Lifecycle sequences, unsubscribe and in-app announcements at Launch.
- **Who may receive what is product policy.** A kind names the recipients it may reach and `notify` refuses any other. A tutoring app never messages children itself, but lets parents message their own child.
- **Logs** (pino) carry the request context and correlation IDs; sensitive fields are redacted from logs and error reports. Traces and metrics use OpenTelemetry.
- **Errors** are tracked by BuffCore itself (the `errors` module): captured on the server and in the apps, scrubbed, grouped, emailed to the Owner when new, and shown in Operations › Errors.
- **Health:** `/health` says what it checked and how each went: the database, Redis and, when one is set up, the bucket. A check that fails or takes over 3 seconds is `down`, and any `down` answers 503, never healthy. It also gives the job queue's numbers, `queue: { waiting, oldestWaitSeconds }`: the ready jobs no worker has claimed, and how long the oldest has waited (`null` when they couldn't be read, which never makes it unhealthy), so a host can tell when workers fall behind (W7). Each process writes a Redis heartbeat, and the service status screen (v0.6) reads them with recent AI calls and deliveries, showing unknown as unknown, never green ([ADMIN_SHELL.md](ADMIN_SHELL.md#operations-v01-v03-v06)).

## Environments and deployment

Behind a reverse proxy on another machine, name its address or network in [`trustedProxies`](FEATURES.md#one-file-says-what-a-product-uses) in `buffcore.config.ts`. The proxy must append the address it sees to `X-Forwarded-For`, or replace the header with that address. Fastify reads the chain from the right, stopping at the first untrusted hop; limits, sign-in records and websocket upgrades use that resolved `request.ip`. Keep the named networks limited to proxies you control.

| Environment | Data and keys |
|---|---|
| **Development** (a laptop or the project's development server) | Seed scenarios, sandbox keys, AI fixtures by default. AI agents work here. |
| **CI** | Throwaway services, fixtures, no live AI |
| **Staging** (`APE_ENV=staging`, a server of its own) | Production's setup (secure cookies, real email and push services, no pseudo-languages, its own secrets), with sample data (`ape seed`) and providers' test keys. The console says "Staging" (W7) |
| **Production** (a separate production stack) | Real data, production keys, no AI agents |

- **Staging or production for a server of your own?** Staging for a server you and your team try the product on (a test server, a lab on your network): sample data (`ape seed`) and providers' test keys are allowed, and sign-up needs no bot check keys. Production for the server real people sign up on: it refuses to start without the bot check's keys (Cloudflare Turnstile), takes live keys and has no sample data. Say which in the settings file: `APE_ENV=staging` (give it with `--env .env.staging` to `ape server setup`); a file without it is production. Both run production's setup, so both need an email service turned on before anyone signs up (the first Owner, below).
- **One image runs in both.** The image names no server: the console reads its addresses and environment when it starts, from `/console.json` beside its files (`{ apiUrl, appUrl, environment }`, through `withConsoleSettings` in `@buffcore/admin-shell`), and the API reads its settings. `productionSetup(env)` (`@buffcore/config`) says whether an environment runs production's setup (staging and production).

- **A production server** is a plain Ubuntu machine (24.04 or later) that `ape server setup` prepares over SSH and `ape deploy` ships the product to.
  - **`ape server setup <ssh destination>`** (v0.6) takes `--domain <name>` (HTTPS from Let's Encrypt once the name's DNS points at the server) or `--network-only <address>` (an address only your network reaches, such as a test server: HTTPS from Caddy's own certificate authority, which a browser trusts once it trusts the root that setup says how to fetch), and `-i <key>` as `ssh` does. Every step is safe to run again, which is how a setting or a process changes (a process no longer declared is stopped and removed).
  - **Settings and secrets** come from a file on the developer's computer (`--env <file>`, `.env.production` by default, never committed) that names the bucket for uploads and backups (`APE_S3_*`), sign-up's bot check (`TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`, which production needs) and the product's own settings. The bucket is the person's to make, S3-compatible, at another provider than the server's so that backups are off-site; nothing makes it, and setup checks from the developer's computer that it answers to the key (as the API's `/health` will) before changing anything: one that answers no (missing, or the wrong name, key or region) is refused, one the computer can't reach is only said. Setup makes `APE_AUTH_SECRET`, `APE_ENCRYPTION_KEY`, `APE_BACKUP_KEY` and `APE_DB_PASSWORD` when the file lacks them and adds them to it: keep a copy of the file offline. It decides the rest (production, or staging when the file says `APE_ENV=staging`; the address as `APE_API_URL` and `APE_ADMIN_URL`; for a product with a web app, `APE_APP_URL` is the file's, which must be another HTTPS host or port on this server, else `https://<address>:8443`; the API on 127.0.0.1:4300, the stack's database and Redis) and sends the result on SSH's input straight into `/srv/<product>/.env`, which only root reads: no secret is on a command line or in a log.
  - **What it installs:** Docker and Compose from Ubuntu's packages (once; setup never upgrades them), a firewall (ufw) letting in only SSH, 80 and 443, and the web app's port when it has its own (a rule already letting SSH in is kept), and in `/srv/<product>/` a compose file and a Caddyfile. Every service shares the host's network and listens on 127.0.0.1, except Caddy on 80 and 443, and no port is published, so the firewall alone decides what gets in; a container the product declares has a network of its own and publishes its port on 127.0.0.1 only, with no settings from `.env`. Postgres and Redis run the images of the product's development services, named by the digest the developer's Docker has (Caddy, and the image's Node and Docker CLI, by digests BuffCore names), so the server runs exactly those. Caddy sends the API's paths (`/v1`, `/health`, `/mcp`, `/.well-known`) to the API, answers `/console.json` itself from the server's settings (the console's addresses and environment), and serves the admin console's files (`/srv/<product>/admin`) for the rest, with their security headers ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#security-headers-and-limits)), so the console and the API share one address. The web app's files (`/srv/<product>/app`) are a site of their own at `APE_APP_URL`, with HTTPS the same way, `Strict-Transport-Security`, `nosniff`, a referrer policy that sends sign-up's bot check the page's origin, and `frame-ancestors` letting only the console frame it (its preview); the app calls the API at the console's address.
  - **The server itself:** SSH takes keys only and no root login, in `/etc/ssh/sshd_config.d/00-ape.conf`, checked with `sshd -t` before SSH reloads (a reload ends no session). A setup that came in as root keeps root's key login, so the next setup or deploy gets in; setup says so. Security updates install themselves every day (Ubuntu's `unattended-upgrades`, security only); a kernel update waits for a reboot you choose.
  - **The product's image** is `<product>`, built by `ape deploy` on the developer's computer and loaded on the server, never pushed to or pulled from a registry. It is built from the commit (`git archive`, without prototype screenshots), so no uncommitted file, `.env` included, can reach it. It installs only what the API's package and the product's root package depend on (pnpm's `--prod`, filtered to those two), so the API's package lists `@buffcore/cli`, whose `ape` the server runs, and the root lists `@buffcore/config` in its `dependencies`, which its `buffcore.config.ts` imports; the admin console is built in a stage of its own, with the API's dependencies too (it may import the API's route contracts), naming no server (it reads `/console.json` when it starts), and only its files are kept; the web app likewise, Expo's web export as `ape build web` makes it, built with a stand-in API address (`https://ape-api.invalid`) that deploy replaces with the server's when it copies the files out. So the same image runs on a staging server and a production one. Its working directory is the product's root, with `ape` on the `PATH` and the Docker CLI; it runs as `node`, and `APE_RELEASE` is the commit, which `/health` answers. Compose runs the API (`node <api folder>/src/server.ts`: Node runs the product's TypeScript as it is, and BuffCore's packages are JavaScript; in BuffCore's own repository they are TypeScript, `.tsx` included, so its image sets `NODE_OPTIONS=--import=tsx` and every process runs through tsx, as in development) and each declared Node process from it (a declared size is its limit, `count` its copies), each declared container from its pinned image or the image deploy loads for it (`<product>-<name>`, never pulled), with its size, count and named volume (`<product>-<name>`), the same services `ape dev` runs ([FEATURES.md](FEATURES.md#one-file-says-what-a-product-uses)), and `ape` for one-off commands run by root (`docker compose run --rm ape <command>`), the only service given Docker's socket, so a backup runs `pg_dump` in the Postgres image (`APE_PG_IMAGE`).
  - **Backups:** `/etc/cron.d/<product>` runs `ape backup` every night at 08:30 and `ape backup test` on Sundays at 09:30, server time (UTC on cloud images). What they say goes to the journal (`journalctl -t <product>-backup`); each run is a row Status shows, which says when one is late.
  - **`ape deploy <ssh destination>`** (v0.6, `-i <key>` as `ssh` does) asks the server for its address, what its API runs and which services its stack has. When the stack runs other processes than `buffcore.config.ts` declares (one added or removed since setup), or the product has a web app its Caddyfile doesn't serve (a setup from before), it is refused before any step: run setup again first. When the API already runs this image (the same commit and versions), it changes nothing and only checks health and the processes, once. Otherwise it builds the image for the server's processor, and the image of each container with a Dockerfile from its folder of the same commit, and sends them over SSH (`docker save`, gzipped, into `docker load`) under tags of their own (`<product>:<source>`, `<product>-<name>:<source>`). On the server, one deploy runs at a time (a lock: a second one stops, changing nothing). The image that runs now is kept as `<product>:previous` (and each built container's as `<product>-<name>:previous`), and with it `ape backup` runs before anything changes; a container's volume is never removed, so its data survives the deploy. Before the backup it asks the running image what it reads (`ape migrate reads`: the tables and columns its entities map), and before migrating the new image checks the pending migrations against it (`ape migrate check`, below): one that takes any of it away stops the deploy, nothing migrated or restarted (exit 2 with `--json`), and a check that could not run fails it the same way; with no release running, nothing reads the schema, so nothing is refused. Then it migrates with the new image (`docker compose run --rm ape migrate`, BuffCore's migrations first), copies the console's and the web app's files into `/srv/<product>/admin` and `/srv/<product>/app` when they changed (an image without a web app leaves that folder empty), restarts what changed and removes a process no longer declared (`docker compose up -d --wait --remove-orphans`, which waits for the API's and each container's health check; each old process is stopped gracefully, an init passing the stop signal on, with 30 seconds to finish its requests and jobs), checks `/health` through Caddy and HTTPS from the server, then watches every process of the product (the API, each Node process, each container) for 15 seconds: each must be running, healthy if it has a health check, and not restarted, so a worker caught in a crash loop fails the deploy even when the API answers. Then it removes the images nothing runs. **When the new release doesn't pass, the previous one runs again**, with its console's and web app's files, and is checked the same way; the check kept the migrations to additions, so it runs on the migrated database. **A first deploy has no previous one:** what it started is stopped and removed, both folders are emptied and its logs kept in `/srv/<product>/failed-deploy.log` (root only), so nothing of it runs or is served, and the next deploy is a first deploy again (`failed`, exit 1). A migration that fails restarts nothing; on a first deploy, a deploy that stops leaves no `<product>` image tagged, so setup run again starts nothing. Files changed since the commit stay on the developer's computer, and it says so. Nothing it sends or prints is a secret: it reads only the two addresses and the deploy key (a public key) back from the server's `.env`. `--json` prints one result line for tools ([AI_NATIVE.md](AI_NATIVE.md#machine-readable-output)); the exit code is 0 when the new image runs healthy (or already ran), 1 when it failed (also when it went back to the previous one: `result` says `rolled_back`), 2 when it was refused before any step. `--local` ships the product's image only: a container built from a Dockerfile keeps the image the last `ape deploy` sent.
  - **Build once, then run that image:** in a clean product checkout, `pnpm ape build server --json` builds HEAD through the same Dockerfile and build step as `ape deploy`, without shipping it. The product is tagged `<product>:<commit>` (the full SHA), and each container with a Dockerfile in `processes` is tagged `<product>-<name>:<commit>`; pinned container images are left alone. The platform is `linux/amd64` by default; `--platform <os/arch>` chooses another. Its success JSON line is `{ ok: true, image, id, commit, containers: [{ name, image, id }], systemPackages }`, the last the installed versions of `server.systemPackages` by name (`{}` for none; [FEATURES.md](FEATURES.md#one-file-says-what-a-product-uses)); failures and refusals print `{ ok: false, error }` on stdout, while build progress goes to stderr. Every `id` is the image's config digest (`sha256:<digest>`), stable across Docker's classic and containerd image stores and after save/load; the approval check uses this same rule. Exit 0 means built, 1 a build or image inspection failed, 2 refused (Docker unavailable, no product, or tracked files changed; commit them first). Move the images to the server yourself, check the commit with `ape catalog verify`, and have a person sign an approval naming the product image's ID and commit. Run that same product image with `ape deploy --local <image> --approval <file>` on staging, then production; neither step rebuilds it. The existing `--local` limit still applies: built containers keep the images the last SSH deploy sent.
  - **`ape deploy --local <image> --approval <file>`** runs the same steps on the server itself, for the machine's own agent, so nobody opens SSH into it: the image is already on the machine (`<image>` is how Docker there names it), and the steps run as root (sudo) with Node and `@buffcore/cli` on the machine. The approval is a small JSON file: `{ "approval": "<JSON text>", "signature": "<base64>" }`, where the text holds `product`, `image` (the image's config digest, `sha256:…`), `commit` and `expires` (an ISO time), and the signature is Ed25519 over that text's UTF-8 bytes, exactly as the file holds it. The server checks it against `APE_DEPLOY_PUBLIC_KEY` in its settings (the raw 32-byte public key, base64; set it in the settings file and run setup), and refuses, before any step and changing nothing, an approval that is unsigned, signed by another key, expired, or for another image.
  - **`ape migrate check [--reads <file>]`** (W7) refuses a pending migration that takes away what the running release reads: one that drops or renames a table or column it reads, changes such a column's type (a longer `varchar`, or `text`, is fine), makes it required (`set not null`), or adds a required column without a default to a table it reads (its inserts leave it out). What it reads is `ape migrate reads`'s line of JSON (`--reads -` takes it on the input); without it, everything the database has counts, and `{"reads":{}}` says no release runs. It exits 2 when it refuses, so a deploy tells a refusal from a check that could not run (1). So a removal ships in two deploys: first the release that stops reading it, then the migration (expand, then contract, [RELEASES_AND_UPGRADES.md](RELEASES_AND_UPGRADES.md)). It reads plain statements, as `ape migrate create` writes them; a `do $$ … $$` block isn't read, and what a release reads by raw SQL rather than its entities isn't known.
  - **The first Owner:** `ape seed` is for development and staging, and an emailed code needs an email service, which only an Owner can turn on. So, once, on the server: `ssh -t <server> sudo docker compose -f /srv/<product>/compose.yml run --rm ape owner add <email>` (`--name <name>` is optional). It asks for their password twice without showing it (a script gives it on the input instead, never as an argument), refuses when an Owner already exists (`--another` adds one anyway) or the address already signs in, and is audited (`ape owner add`, by the command line). The Owner then signs in to the console, which asks them to set up two-step sign-in with an authenticator app before anything else. Then they turn an email service on (Admin › Services; Resend with its API key and the from address, or an SMTP server): sign-up, sign-in and password-reset codes go by email, a server has no `/dev/emails`, and until one is on none is sent ("No email service is on").
- The admin console and web app are static files. The admin top bar always shows the environment.
- **Building the apps for a release** (`ape build`, [AI_NATIVE.md](AI_NATIVE.md#the-ape-cli)):
  - **The web build's addresses.** `ape build web` bakes in `APE_API_URL` (the app's `EXPO_PUBLIC_API_URL`, the console's `VITE_API_URL`) and `APE_APP_URL` (the console's `VITE_APP_URL`), taken from the shell's environment first, then the product's `.env`, which names this computer. `ape deploy` builds and serves the console and the web app itself, so a server needs none of this. A phone build calls the same API: set `APE_API_URL` in the shell to `https://` plus the address given to `ape server setup` (an Android build, and an iOS build on a Mac with `--builder mac`, carry it); so does a web build hosted elsewhere, with `APE_APP_URL` its own address.
  - **iOS without an Expo account.** `--builder expo` signs with the person's own Expo login (`eas login`, or `EXPO_TOKEN`). `--builder mac` sends the commit to a Mac running BuffCore's build agent ([its README](../packages/build-agent/README.md)), at `APE_IOS_BUILDER_URL` with `APE_IOS_BUILDER_TOKEN`: with `--simulator` that Mac makes an unsigned build for the iOS Simulator, needing neither an Expo nor an Apple account (it can't be installed on a phone); without it the Mac runs `eas build --local`, which signs and needs `eas login` there and the app's EAS project (`eas init`). A build that installs on a phone always needs an Expo account.
- **Maintenance mode** (`ops`, v0.6): the kill switch `apps`; the apps' requests answer 503 and the apps show a fixed, translated notice; the admin console keeps working ([ADMIN_SHELL.md](ADMIN_SHELL.md#operations-v01-v03-v06)).
- **Backups** (`ops`, v0.6): `ape backup` dumps the database with `pg_dump` from the product's own Postgres image (in Docker, so its version matches the server's), counting each table's rows in the dump's own snapshot, and takes every upload (each object under `uploads/` in the bucket, listed with that snapshot), then the volume of each container that declares one, as its container has it then: a tar made by the Postgres image's `tar` in Docker (a volume not made yet is left out). It seals them with what a restore checks itself against (when it was taken, those counts, each upload's and volume's size), encrypts it all under `APE_BACKUP_KEY` (32 random bytes, base64; never the field-encryption key; kept offline too, since without it no backup can be read) and stores it under `backups/` in the bucket. It all streams: the dump and each file pass through in pieces, encrypted in 64 KiB chunks with AES-256-GCM, each with its own nonce and tag and checked before any of it is used, and reach the bucket a part (8 MiB) at a time, so neither memory nor disk ever holds a whole backup, and a backup that fails leaves no object. A backup needs nothing else: listing and restoring one takes only the bucket, the key and a Postgres server, so it works the day the server is gone. After each backup, the objects the bucket stored over 30 days ago are removed, whether or not a row names them, so a deletion reaches the backups within 30 days. Every backup holds every upload, so the bucket keeps about 30 copies of them. `ape backup test` restores the newest into a scratch database beside the live one (`<live>_restore_<random>`), compares each table's row count with the counts sealed in it, reads every upload back and compares each one's size with the list sealed in it, unpacks each volume into a scratch volume (`<volume>_restore_<random>`) and compares its size the same way, and drops the database and the scratch volumes, with any scratch a stopped test left; it never restores into a database it didn't make. `--json` prints one result line for tools ([AI_NATIVE.md](AI_NATIVE.md#machine-readable-output)). The dump is stored only encrypted: Docker keeps no log of it, and what `pg_dump` and `pg_restore` say is never shown or kept (it can quote a row). Each backup and test writes a row in `ops_backups` with its outcome or a failure's code, which Status shows ([ADMIN_SHELL.md](ADMIN_SHELL.md#operations-v01-v03-v06)). In production the server's cron runs them (above), into a bucket at another provider. Backups v0.6.0 made, held whole in memory, are still read.
- **Migration rehearsal** (`ape backup test --migrations`): the deployer runs this in the next release's image before releasing migrations. The newest backup is restored and checked in a `<live, first 40 characters>_rehearsal_<random>` database on the same server. Each rehearsal first drops leftover copies with that prefix, excluding the live database. Uploads are read and checked without writing to the bucket; volumes are checked in scratch volumes. Before applying pending migrations with the same runner as `ape migrate`, the migration connection must confirm `current_database()` equals the copy's name, even if an ORM environment setting overrides its URL. Every table is then counted. After closing the migration connection, a fresh admin connection drops the copy on success and failure. Any failure fails the rehearsal; if a drop cannot be confirmed, the report names the copy left behind and the next rehearsal sweeps it. The report contains only outcome, elapsed time, counts and that optional copy name ([AI_NATIVE.md](AI_NATIVE.md#machine-readable-output)); SQL and exception text are withheld because either can quote a row. This rehearsal writes no `ops_backups` record; plain restore tests still do.
- **Restoring a backup** (`ops`, v0.6): `ape backup list` shows the backups in the bucket, newest first: when the bucket stored each, its size and its object. `ape backup restore --into <name> [--object <key>]` restores the newest, or the one named, into a new database on the server `DATABASE_URL` names, then puts back each upload the bucket no longer has (never over one it has) and each container's volume that is empty or missing (never over one that holds data), and says how many. Neither opens the app, so neither needs the live database: when it is gone, point `DATABASE_URL` at the Postgres server to restore on (a fresh one will do); a database it names that isn't there is fine, since new ones are then made from the server's own `postgres` database. It refuses, before anything changes, a name that isn't a plain Postgres name (lower-case letters, digits and underscores, starting with a letter), the one `DATABASE_URL` names (even when it is gone), one starting with a restore test's or a migration rehearsal's prefix, or one a database already has; a missing or wrong key is refused before the database is made. The row counts must match those sealed in the backup; a restore that fails drops the database it made, never another. A restore writes no row: what it did is what it prints. The database is left for the Owner to switch to:
  1. Set `DATABASE_URL` to the new database: the address it was given with only the name changed, which the command prints with the password hidden.
  2. Run `ape migrate`, in case the code is newer than the backup.
  3. Restart the API, the worker and the product's processes (in development, `ape stop`, then `ape dev`).

  After switching, run `ape uploads orphans` to see what the restore left in the bucket: stored originals that no row names; it never removes by itself ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#uploads)). Anything written after the backup is not in the new database, and until the next backup Status shows the runs the backup knew of. The old database, if it is still there, stays until the Owner drops it. A restore that was stopped partway leaves its database: drop it before using that name again.
- **Launch:** deploys without downtime.

## Foundations checked against Laravel

Laravel 13 (March 2026) was compared section by section for foundations BuffCore missed. The rule: add now what is expensive to retrofit later; everything else waits for a real need.

**Already in BuffCore, under other names:**

| Laravel | BuffCore |
|---|---|
| Routing, middleware, requests, validation, Precognition | Fastify routes with shared Zod schemas (client and server validate the same way) |
| Migrations, seeding, factories, Eloquent, query builder, cache | MikroORM, seed scenarios, Kysely, Redis |
| Queues, Horizon, scheduling | Jobs and schedules in a Postgres table, retries and the dead-letter list (`ape jobs`) |
| Broadcasting, Reverb, Echo; events | `realtime`; hooks and domain events |
| File storage; mail, notifications | `storage`, `uploads`; `emails`, `notifications` |
| Authentication, Fortify, Socialite, Sanctum sessions; authorization | Better Auth; roles checked in code |
| Logging, errors, Pulse, Telescope, Nightwatch | The `errors` module, OpenTelemetry, service status, AI call explorer; `ape mcp` for agents |
| Pennant; Cashier, Spark; Nova | `ops` flags; `billing`; `admin-shell` |
| Artisan, starter kits, Sail, Forge, Cloud, Vapor | `ape` CLI, `ape create`, Docker, `ape deploy`, BuffApe |
| Dusk and testing helpers | Playwright, Maestro, Vitest, fixtures |
| AI SDK, vector search | `ai`, pgvector |
| Octane, Blade, Collections, Vite, MongoDB and similar | Not needed (Node and React equivalents, or not used) |

**Gaps added now:**

| Gap (Laravel) | BuffCore adds | Release |
|---|---|---|
| Localization | `t()`, catalogs, `Intl`, a language per person ([LOCALIZATION.md](LOCALIZATION.md)) | v0.1 onward |
| MCP, Boost, Sanctum API tokens, Passport | `ape mcp`; API keys, OAuth 2.1, the app's MCP server ([CONNECT.md](CONNECT.md)) | v0.1; v0.6 |
| API resources, pagination, URL generation | The API conventions and OpenAPI (above) | v0.1 |
| HTTP client | One outbound HTTP helper with a test fake | v0.1 |
| Encryption | Secret fields encrypted at rest; API keys hashed | v0.1 |
| Context | Request context in jobs, logs and AI calls | v0.1 |
| Search (Scout) | `matchText` in `@buffcore/db`, on Postgres; no search service | v0.2 |
| Maintenance mode | In `ops`, in every supported language | v0.6 |
| Notifications database channel | An in-app list beside email and push | v0.5 |

**Later, when needed:** image variants, flag targeting by account or percentage, slow-request and slow-query views, a JSON:API option. (Not from Laravel, at Launch: bot protection on public sign-up, and terms and privacy acceptance recorded with version and language.)
