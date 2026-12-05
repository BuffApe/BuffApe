# Features: turn on what you use

BuffCore offers many features and keeps adding them. A product turns on only the ones it needs. Everything else stays out of that product: not built, not tested, not migrated, not shown to its agent. BuffCore keeps improving every feature in its own release cycle, and a product picks up a feature whenever it chooses to turn it on.

Example: BuffCore may one day handle customer-service phone calls. A product that never needs them never builds, tests or thinks about them, while BuffCore keeps that feature maintained for the products that do.

## One file says what a product uses

```ts
// buffcore.config.ts in the product repository (a tutoring app, for illustration)
export default defineProduct({
  buffcore: '0.6.0',
  platforms: ['web', 'ios', 'android'],
  locales: ['en', 'es'],      // right-to-left turns on only if a right-to-left locale is listed
  features: [
    'profiles', 'devices', 'consent', 'ai', 'generation', 'realtime',
    'push', 'in-app-notifications', 'uploads', 'automation', 'analytics', 'mcp-server',
  ],
});
```

**`trustedProxies`** (v0.8.1) is an optional list of proxy IP addresses or CIDRs, IPv4 or IPv6, for example `trustedProxies: ['192.0.2.50/32']`. Loopback is always trusted; unset or empty keeps that default. CIDR prefixes must be at least IPv4 `/8` or IPv6 `/32`. `defineProduct` refuses wider ranges, malformed entries, non-arrays, `true`, a CIDR prefix of zero and mapped IPv6 `/96` ranges that trust every IPv4 address, naming each bad entry and its limit. This is reviewed configuration in `buffcore.config.ts`, never an environment variable.

**`hardening`** is for a product that holds a secret in a process's memory for a moment. `refuseDebugOptions: true` (off by default) makes the API and each declared Node process refuse to start when Node's debugging or dump options reach them: `--inspect` and every `--inspect-*` (`--inspect-brk`, `--inspect-wait`, `--inspect-port`), `--debug-port`, the heap snapshot options (`--heap-snapshot-on-oom`, `--heap-snapshot-near-heap-limit`, `--heapsnapshot-signal`, `--heap-snapshot-on-gc`), `--diagnostic-dir` and `--report-*`, on the command line or in `NODE_OPTIONS`. A `NODE_OPTIONS` word with a `"` or a `\` is refused too, since Node reads quotes and escapes inside a word (`--in"spect"` is `--inspect`). `--cpu-prof` and `--heap-prof` stay allowed: they write sampled timings and allocation sites, not the heap's contents. On a server each process runs `node --disable-sigusr1 --import=data:… <entry>` (in the compose file): no signal turns the inspector on later, and the imported refusal exits 1 naming the option before any product code loads, as it does when the inspector is listening or a report is set to be written whatever the spelling. `--inspect-brk` and `--inspect-wait` pause Node before any code runs, so whatever starts the process must refuse them first: `ape dev` refuses every listed option in the shell's and `.env`'s `NODE_OPTIONS`, and `ape server setup` in the settings file's, before starting or writing anything. A launcher BuffCore doesn't control (your own container, a process manager) must start Node with none of them and add the same two options (`refuseDebugImport()` from `@buffcore/config`). `coreDumps: true` keeps core files on a server; by default the API, each declared process and container, and the `ape` tools service run there with `ulimits: { core: 0 }`, so a crash writes no core dump of its memory. Development keeps Docker's default: its containers hold seed data only, and a developer may want a core file. The compose file records the `hardening` it was written for, and `ape deploy` refuses a server whose file says otherwise or nothing (one from before hardening), pointing to `ape server setup`. Out of its reach: root on the host (it can read any process's memory); a `--require` or `--import` in `NODE_OPTIONS` of a file in the image, which runs before the refusal; the host's core-dump handler (`core_pattern`): a piped one (systemd-coredump, apport) decides for itself what it keeps; and Postgres, Redis and Caddy, which keep Docker's default core limit.

**`server.systemPackages`** (Unreleased) lists Debian packages the API's own programs need in the server image, for example `server: { systemPackages: ['openssh-client'] }` for `ssh` started with a fixed argument list. `ape deploy` and `ape build server` install them in the image's last stage (`apt-get install -y --no-install-recommends`, the apt lists removed after), as root before the image drops to the API's user. Each name must match `^[a-z0-9][a-z0-9+.-]{0,61}[a-z0-9+]$`; `defineProduct`, the build and deploy refuse any other with a plain sentence, before anything is built. A name may not end in `-`, which apt-get reads as remove (`g++` is fine). A package that can't be installed fails the build, and so does one apt-get took as a pattern: each name must then be installed by that exact name. No image is made without them. The image's `ape.system-packages` label names the list, and the installed versions (`dpkg-query -W`, read from the image without pulling or network) are recorded beside it, in `ape build server --json` and `ape deploy --json` (`systemPackages`; `--local` reads them from the approved image, `unchanged` from the image this computer built last time, null when they can't be read). A changed list is a changed image; an empty or missing list builds exactly the image it built before. A program the API starts is a package here, not a service in `processes`.

The same file may declare **`processes`**: what runs beside the API, declared once (W6). `ape dev` runs each without reload, its output prefixed by its name; CI (`ape services up`), `ape server setup` and `ape deploy` run the same; backups hold the volumes; `ape services` lists them with their sizes. Names are lowercase, unique, and not `api`, `admin`, `app`, `postgres`, `redis`, `rustfs`, `caddy` or `ape`. Each is one of two kinds:

- **A Node process:** `entry`, a `.ts` file relative to the API's folder.
- **A container:** `image`, an image pinned by its digest, or `build`, a folder of the product with a Dockerfile (`services/<name>`, its build context, built from the commit for a deploy); `health`, a command run inside it that exits 0 once it is healthy (required); `size` (required); `port`, which it publishes on 127.0.0.1 only, the same in development, CI and on the server, so the API calls `http://127.0.0.1:<port>` (1024 to 65535, not the server's own 4300, 5432, 6379 or 2019, and one container each); `volume`, the folder inside where it keeps data, a named Docker volume (`<product>-<name>`) that survives restarts and deploys and is in every backup. A container gets none of the product's settings or secrets, and doesn't beat into Status: Docker checks its health ([ADMIN_SHELL.md](ADMIN_SHELL.md#operations-v01-v03-v06)).

Either may give **`size`**, `{ cpus, memoryMb }`, its limit (a container's in development too, a Node process's on the server; a Node process without one counts as 0.5 CPU and 512 MB and runs unlimited), and **`count`**, how many run in production (1 by default; development and CI run one; a container with a port runs once). `defineProduct` names whatever is wrong when the product starts.

```ts
processes: [
  { name: 'worker', entry: 'src/worker.ts' },   // [worker] runs apps/api/src/worker.ts
  {
    name: 'speech',
    build: 'services/speech',                    // or image: 'python:3.13.9-alpine@sha256:…'
    port: 4410,
    health: ['python', 'health.py'],
    size: { cpus: 0.5, memoryMb: 512 },
    volume: '/data',
  },
],
```

The worker (v0.4) is the first: `ape create` adds it, and generation runs, agent runs and replay comparisons run on it ([MODULES.md](MODULES.md#the-manifest)). Adding a service is a change of `type: hosting`; the `ape-add-service` skill walks through it.

**`ape services [--json]`** lists every process the product runs, the API first, with its kind, where it comes from (its entry, image or folder), its size (`sizeFrom`: `declared`, or `default` for an estimate), its count, port and volume, and the totals per environment: `development` (one of each, as in CI) and `production` (each `count` times), each as `instances`, `cpus` and `memoryMb`. Postgres, Redis and the bucket are not counted. `ape manifest` carries the same as `services`. **`ape services up`** starts the Docker services file (`infra/docker/compose.yml`) with the containers, written as Compose services into `.ape/compose.yml` beside it in the same Compose project, built when they have a Dockerfile, and waits until each answers healthy: what `ape dev` does first, and CI's first step (`pnpm services:up` in a product). Containers keep running with the Docker services when `ape dev` stops.

`ape enable <feature>` and `ape disable <feature>` edit this file (below). It is the first thing a plan decides, and the first thing an agent reads.

### The platforms

`platforms` is `web` always, plus `ios` and `android` when the product has a phone app: `ape create <name> --platforms web` starts without them (the default is all three), and `ape enable ios --id <reverse.domain.id>` or `ape enable android --id <id>` lists one later and sets its store ID. The store ID lives only in `apps/app/app.json` (`expo.ios.bundleIdentifier`, `expo.android.package`), starts as `com.example.<name>`, and cannot change after the first store release, so `ape enable --id` replaces only that placeholder (a real ID changes only with `--force`, before the first release). `ape disable ios` removes the entry and nothing else; `web` cannot be turned off. `ape build ios|android` refuses an unlisted platform, and a store build (iOS except `--builder mac --simulator`; Android when `APE_ANDROID_KEYSTORE` is set) while the ID is still a `com.example.` placeholder.

## What "off" means

A feature that is off:

- **isn't built:** its server modules aren't loaded, its screens and admin rail entries aren't bundled, and its native modules and phone permissions aren't in the app (no push setup without push);
- **has no tables:** its migrations never run;
- **isn't tested:** the product's tests, checks and CI matrix skip it (no right-to-left checks without a right-to-left language, no phone builds for a web-only product, no checks for languages the product doesn't offer);
- **isn't in the agent's view:** `ape manifest` and `ape mcp` cover only what's on, so the agent never plans around unused features;
- **isn't in its upgrades:** `ape upgrade` applies only the migrations and upgrade notes of features that are on.

**What stays even when a feature is off:** a few conventions that cost nothing and keep the door open. Strings still go through `t()`, styles still use start and end instead of left and right, and screens are still views. Turning a feature on later then needs no rewrite.

## What is always on (the core)

Every product has the core, because the rest builds on it and the law expects parts of it:

- accounts for adults: sign-up (open to anyone, with a code sent by email; the app's sign-in screen offers "Create an account"), sign-in and password reset, nothing to turn on or build ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#flows)); operators with 2FA and roles, audit;
- privacy basics: export, deletion with a hold, finite retention, sensitive marks;
- one language with `t()` and `Intl`; one theme with light, dark and high-contrast modes;
- the web app shell and the admin console with its inbox;
- content versions and sets, and the prototype (development only);
- events, error tracking, search for lists, kill switches (v0.3), maintenance mode and service status (v0.6) and health; later, feature flags and the command bar when a product needs them;
- notifications: email for sign-in and system messages through the provider an Owner turns on in Admin › Services, a delivery log and each person's settings (push and the in-app list are features);
- the REST API conventions and OpenAPI;
- the `ape` CLI, `ape mcp` and the core skills.

## The catalog

Features a product can turn on, with what each needs. The list grows with every BuffCore release.

| Feature | Adds | Needs |
|---|---|---|
| `ios`, `android` (platforms) | Native apps through Expo and EAS; turned on with `ape enable ios\|android --id <id>` (above) | — |
| More `locales` | Each extra language: catalogs, the translation workflow, checks for that language | — |
| Right-to-left | Mirrored layouts and their checks; on when a right-to-left locale is listed | A right-to-left locale |
| `profiles` (v0.2), `devices` (v0.5) | People without passwords (e.g. children), with settings and test profiles; device pairing and the profile gate | `devices` needs `profiles` |
| `consent` (v0.5) | Consent kinds, records and verification, legal texts per language, the receipt email | `profiles` when a kind is about a profile |
| `safety` (v0.6; a feature since F2.5) | Safety flags in the inbox's Safety view: raised by product code or a "Report a problem" category, paging the Owners, decided by a person | — (a report category that lands as a flag needs it) |
| `ai` | Purposes and profiles, calls (streamed, with tools, from v0.3), the AI log; from v0.4 providers called directly, candidate models chosen by policy, agent runs, switching a purpose's profile after a replay comparison, AI › Profiles and Usage and costs | The worker (v0.4), for agent runs and replay comparisons |
| `generation` (v0.4) | Generation runs on the worker, AI QA with regeneration, the QA report in set review, provenance, AI translation of published sets | `ai`, the worker |
| `realtime` (v0.3) | Live sessions over WebSockets | — |
| `push`, `in-app-notifications` (v0.5) | Push messages through FCM, APNs or web push, each a service the Owner turns on; the in-app list (a bell) | — |
| `lifecycle-messages` | Email sequences, unsubscribe, announcements | — |
| `uploads` (v0.5) | Private uploads processed by a job | — |
| `automation` | Actions, autonomy dials, playbooks, AI-drafted replies to reports, the weekly summary | `ai` |
| `assistant` (v0.8) | The in-app assistant: operator-scoped reads, answers and plans approved once | `ai`, `automation`, a personal AI class (channels and consent come from `connect`'s discovery reads when the product has `connect` on) |
| `analytics` | Counts over events and live sessions (people active, sessions, use by language) | — |
| `billing` (v0.7) | Stripe subscriptions, trials, pause, cancel, refunds and invoices, on the money ledger (F3). Not built yet: until it is, a product takes Stripe payments with the extension `@buffcore/payments` (`pnpm ape add @buffcore/payments`), which moves onto the ledger then. An extension is not a feature, so `features` never lists it ([its README](../packages/payments/README.md), which also ships in the package: `apps/api/node_modules/@buffcore/payments/README.md` once added) | — |
| `site`, `help` | Marketing pages and blog; the help center and `llms.txt` | — |
| `api-keys`, `mcp-server` (v0.6) | Machine credentials; the app's MCP server. What may leave through them is `connect: { allowOut }` in this file | — |
| `ai-gateway` (v0.6) | BuffCore's AI gateway for any app, over an OpenAI-compatible endpoint, with gateway keys | `ai`, `api-keys` |
| `machine-keys` (v0.7) | Keys an account holds for the machines of one of its parts, which sign in as the `machine` actor on the routes that name it ([CONNECT.md](CONNECT.md#machine-keys-v07)) | — |
| `mailboxes` (v0.8) | Guarded IMAP reading and SMTP sending with encrypted credentials, a count of open readers and a status line. Settings: `settings.mailboxes` (`perAccount`, `total`, `maxMailBytes`). | The worker and the core `notifications` module, already on |
| `webhooks`, `connected-apps` | Signed webhooks; app-to-app connections | `api-keys` |
| `orgs` (Scale) | Organizations, school sign-in, rosters, white-label | — |

**Support, campaigns, phone and chat are open extensions, not features**: BuffApe writes them on these building blocks (`inbox`, `notifications`, `lifecycle-messages`, events), and BuffCore adds what they need to the blocks.

`@buffcore/affiliates` is an optional server extension, off until added, requiring `@buffcore/payments`: links, seller of record, commission ledger and Owner review, silent by default ([setup](../packages/affiliates/README.md)). It is not a `features` key.

## The in-app assistant

Run `pnpm ape enable assistant`. It enables `ai` and `automation` too, and no machine door: when the product has `connect` on (through `api-keys`, `mcp-server` or another feature), its discovery reads give the assistant the channels and who agreed to them; without it, the assistant answers from the product's other reads. New products keep it off until enabled, like every optional feature. Where the product calls `buffcoreModules`, pass `assistant: { class: 'assistant' }`. The named AI class must declare `personal: true`: the feature refuses to start otherwise, because questions and reads about people require audited access in AI > Calls. Its `assistant.ask` agent uses the usual published AI profile and fixtures under that key ([AI_GATEWAY.md](AI_GATEWAY.md)); the dependent AI and automation features use their normal configuration.

An operator posts a question (1 to 2,000 characters) to `/v1/admin/assistant/asks` (`assistant.ask`) and polls their own ask by ID (`assistant.get_ask`). `/v1/admin/assistant/purpose` supplies the purpose's data-class line. With the feature off, its routes, jobs and table are absent. The console renders immediately; it adds the rail row only with the feature on and a successful purpose read.

The ask and its job commit together. The worker rebuilds the operator from live identity rows; losing any held role, disabled access or missing two-step sign-in fails a pending ask with `asker_gone`. AI being unavailable or failing also ends in `failed`. Losing a role does not revoke access to an already answered ask: that operator already saw it and may reread it for its 30-day lifetime.

Tools are only the operator's reachable GET reads with an AI door, whose `carries` are allowed by **both** the purpose class's `receives` and `connect.allowOut`. Each read calls `runAction` as the operator, naming `assistant.ask` in the audit screen. The answer records actual reads. Channel capabilities and consent counts come from successful discovery reads, never generated identities or channels.

The model reads and drafts only. Draft steps are checked for reachability, an action mark, an AI door, both data gates and valid input. Refused steps retain their reason and, for invalid input, its field path. Outside agents use their own assistant and call the offered actions directly, so these routes have no AI door.

**A plan approved once (AO5).** Propose a plan (`assistant.make_plan`) copies the checked draft onto the ask's `plan` JSON. Only the asker may read, edit input or time (`assistant.edit_step`), remove a step or discard the unapproved plan. The sheet edits labelled top-level body fields from the action schema; params, recipients and unseen fields stay unchanged. Raw JSON is behind Advanced. Edits run the same checks again. Times beyond 30 days from the ask's creation are refused at edit and approval. Approval (`assistant.approve_plan`) checks every step again and refuses any kept-out step or an empty plan. The button approves once, with no confirm dialog. The record uses BR27's unchanged `approvalSchema`, kind `plan`, one signature naming the operator ID, time and SHA256 fingerprint of the ordered action keys, inputs and times. A product plan has no Git commit: `commit` holds SHA1 of that same canonical artifact. Prototype and brand signatures retain their Git meaning. A separate approval ID names the record in the audit.

`assistant.run_plan` runs the steps in order through `runAction` as that operator. Before each step it rebuilds live identity and checks the whole fingerprint, reach (including part rights), the AI door, both data gates and input. A time in the future queues a delayed job in the lock's transaction, without reusing the currently running job's key. Failure or refusal stops the plan; later steps stay `not-run`. A durable attempt marker and a lock serialize retries and concurrent jobs. An interrupted attempt stops with an unknown outcome instead of repeating a send; the action receives a stable per-step `ctx.job.key` for provider idempotency. Inspect the result before approving a new plan.

Always-human steps open their own rules approval; rules that ask first return their usual `Waiting`. The plan pauses at either. Decide it in Approvals, then choose Go on (`assistant.continue_plan`). Rules' inbox resolution (`approved` or `edited`) and the successful action audit are the decision and completion signals. Approvals already ran that step; Go on queues only the remainder under the original plan approval. A rejected decision stops the plan. Each step writes an `assistant.plan_step` audit with its outcome, step, plan approval and operator, without input; the usual action audit remains. A completion observer failure is logged and leaves the plan waiting; it never fails an action's audit. The page shows the attempt time and recorded state.

Costs and reach come from code: `AI_SQL.calls` supplies the ask's recorded costs by its `refs.ask`, counted once in the plan total; an action may declare a total `action.sendMicroUsd` (the additive `AssistantSendCost` type). Without a declaration its send cost is unknown. Distinct strings in `input.body.recipients` count recipients; absent or unrecognized recipients mean unknown, including the plan's total if any step is unknown. These are recipients listed in the input, without any claim of consent. Only discovery counts describe consent. Generated summaries supply no counts or costs.

Stop the plan (`assistant.stop_plan`) belongs to the asker. It withdraws a held action that has not started; an action already running finishes and keeps its outcome. Later steps stay `not-run`. A stopped plan cannot continue. If an action in Approvals fails after Stop was requested, the plan keeps tracking its reopened call; Stop again withdraws it and Approvals shows it as declined. A withdrawn call counts as declined where actions are counted too (Automation › Dials, the weekly summary).

Asks expire after 30 days; running and waiting plans remain until they end. Deletion follows the operator through privacy hooks. Account exports include the asker's own words (id, question, state and dates), approval IDs and times, and each step's action key and state, never inputs, answers, reads or discovery results. Unique entity properties `askText`, `askAnswer` and `askPlan` mark sensitive payloads over the `question`, `answer` and `plan` columns; operator IDs are not contact data. A failed outcome stores its reason in the answer JSON; the API exposes the failure separately with `answer: null`.

**The founder example (AO6).** The playground's `intake` module has one form, “How often would you order?” (`weekly`, `monthly`, `rarely`), and synthetic seeded respondents. It is composed when `consent` and `mcp-server` are on. Its audited `intake.list_answers` read carries contact data; `intake.email_members` sends operator-authored copy through notifications, checking each respondent's live membership, personal `intake_email` consent and message preferences. Machines and agents ask first. Discovery maps email to that consent kind; the playground explicitly allows these synthetic contacts out and into its personal assistant class. There is no separate form screen.

The fixture tests cover the assistant's single plan approval, a refused step for an operator without the action's role, and an outside MCP SDK client using OAuth and Approvals. To run the standalone eval from the repository root (PowerShell; no dev server needed):

```powershell
$env:DATABASE_URL='postgres://buffcore:buffcore-dev@localhost:4332/buffcore_ao6'
$env:REDIS_URL='redis://localhost:4379'
$env:APE_S3_ENDPOINT='http://localhost:4390'
$env:APE_AI_MODE='fixture'
pnpm --filter playground exec tsx evals/founder-example.ts
```

For a live run, a person supplies `ANTHROPIC_API_KEY` in the process environment, sets `$env:APE_AI_MODE='live'` and `$env:APE_ALLOW_LIVE_AI='1'`, then runs the same command. It uses the published `assistant.ask` profile through the AI module, prints the answer, plan and actual email recipients, and exits nonzero on any failed outcome check. Running it approves the synthetic plan once. Both modes create and drop a throwaway database and use the test email outbox: even live AI never emails real people. The eval script is outside `pnpm test`; it never reads a key file.

## Turning a feature on or off

**On** (`ape enable <feature>`), in the product's normal loop:

1. The plan names the feature; its requirements are turned on with it (`ape enable devices` turns on `profiles` too). A feature newer than the product's pinned BuffCore is refused: pin that release first.
2. If it adds screens, they appear in the prototype first and are approved there ([PROTOTYPE.md](PROTOTYPE.md)).
3. A feature with settings gets them where the app is composed: `profiles` takes `{ displayPrefix, settings }`, `devices` `{ pairing, gate }`, and so on ([MODULES.md](MODULES.md)).
4. `ape migrate` runs its migrations; its admin screens and setup steps appear (for example, Stripe keys for `billing`), and its tests join the product's suite.

**Off** (`ape disable <feature>`): the code stops loading, and a feature that needs it must go first. One that never held data simply disappears. If it holds data, the tables stay and the person chooses (always human):

- **delete its data** after an optional export; or
- **keep it dormant:** the code stops loading, but its privacy hooks keep running, so exports, deletions and retention still cover that data. Not built yet: today a module's hooks do not run while it is off, so export or delete its data first.

## What this asks of BuffCore

- **Every feature works alone,** with only what it declares it needs. Features never reach into each other; optional cooperation goes through hooks (e.g. `automation` drafts replies to the inbox's reports when `ai` is on).
- **BuffCore tests three shapes on every release:** everything on (the playground), the core alone, and each feature with only its requirements.
- **Upgrade notes name the feature** they affect, so products skip what doesn't concern them.
- **New features arrive off.** An upgrade never turns anything on.

## Not to be confused with

| | Is | Example |
|---|---|---|
| **Feature off** | Not part of this product at all | A product without `billing` |
| **Kill switch** | A feature that is on, stopped for now, with a fallback | An AI purpose off → its fallback |
| **Feature flag** | A feature that is on, shown to some people | A new screen for staff first |
