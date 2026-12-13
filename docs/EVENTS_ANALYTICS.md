# Events and analytics

How a product records usage and turns it into dashboards. It is first-party, so a product that must not run third-party analytics SDKs (a tutoring app, a children's app) needs none. It is sized for about 100 concurrent users: typed event names, batch-inserted into one Postgres table, and dashboards as SQL queries. A tutoring app's events are in EVENTS_ANALYTICS.md in its own repository.

| Module | Owns | Release |
|---|---|---|
| `events` | Typed event names about a subject, the tracker, `emit`, batch insert into `events`, deliveries to subscribers | v0.1; subjects and subscribers F2.3 |
| `analytics` | Counts as queries over events and sessions (v0.6); funnel, retention, revenue, AI cost per customer (v0.8) | v0.6; v0.8 |

**The studio's own usage events** (the community loop) are not a product's: they live in `@buffcore/analytics`, a package with no dependencies that a plain Node server can use too. It holds the one list of events (`EVENTS`, with types derived from it), the batch check both the sender and the home run (`checkBatch`: at most 100 events, an unknown event or a bad property drops the event, an undeclared property is left out, `{ accepted, dropped }`), the install ID's rule over two stores (`settle`, `reset`), the sample shown at the ask (`sampleEvents`) and the public list, [EVENTS_LIST.md](EVENTS_LIST.md), written from the list by `pnpm --filter @buffcore/analytics events-list` (a test fails when it drifts). Events not yet sent are named in the list's Not sent yet note (`NOT_SENT_YET`), and leave it as the studio's pieces land; the sample shows only events that are sent, and the check still accepts every declared event.

### The package's collector, metrics and charts

The same package lets a plain Node server receive those batches and read them back, still with no dependency.

- **Stores.** A store is `{ dialect, query(text, params) }`. `sqliteStore(file)` comes from `@buffcore/analytics/sqlite` (Node's built-in `node:sqlite`, so the main entry never loads it); `postgresStore(client)` takes any client with `query(text, params)`, such as `pg`'s. `setup(store)` creates the three tables, `usage_events`, `usage_merges` and `usage_forgotten`, when they are missing.
- **Collecting.** `collect(store, body)` takes the body a sender posts, runs `checkBatch`, writes one row per kept event (install, session, project, version, name, `at`, properties as JSON, when it was received) and answers `{ accepted, dropped }`. A malformed envelope keeps nothing. An `install_merged { from }` event records a merge: the replaced ID counts as the same person in every metric. `forget(store, id)` deletes one ID's events, its merges and any other install's `install_merged` event that names it. The forgotten ID is kept, alone, so a late batch under it is dropped: `collect` answers `{ accepted: 0, dropped }` for it. The ID is random and personal to no one. Rows stay in the file until the database is vacuumed.
- **Metrics as data.** `measure(store, metric, { from, to })` answers a description, the range from inclusive to exclusive: `{ kind: 'count', event }`, `{ kind: 'people', event? }` (distinct installs, merges resolved), `{ kind: 'breakdown', event, by }`, `{ kind: 'funnel', steps: [a, b, c] }` (people who did each step after the one before, within the range) and `{ kind: 'trend', event }` (each UTC day, empty days as 0). `metricSql(metric, dialect, range)` gives the SQL alone. Both stores give the same answers.
- **Charts.** `numberChart`, `lineChart`, `barsChart` and `funnelChart` return SVG strings to put in a page as they are: sized by `viewBox`, an image with its title for screen readers, words escaped, numbers through `Intl`, colours from `--chart-1`, `--chart-2`, `--chart-grid`, `--chart-text` and `--chart-muted` with fallbacks. The words come from the caller, already translated.

```ts
import { collect, funnelChart, measure, setup } from '@buffcore/analytics';
import { sqliteStore } from '@buffcore/analytics/sqlite';

const store = sqliteStore('usage.db');
await setup(store);
await collect(store, body); // { accepted, dropped }
const range = { from: '2026-12-01T00:00:00Z', to: '2026-12-08T00:00:00Z' };
const funnel = await measure(store, { kind: 'funnel', steps: ['create_finished', 'deploy_finished'] }, range);
const svg = funnelChart({
  title: 'From create to deploy',
  steps: funnel.kind === 'funnel' ? funnel.steps.map((s) => ({ label: s.event, value: s.people })) : [],
});
```

### Usage sharing in `ape`

`ape` sends those events only after the person says yes, once per computer (`ape usage on`, or the studio's ask); until then, and after `ape usage off`, nothing is recorded or sent.

- **Never sent:** code, the app's data, prompts or an agent's conversation, file names, paths, keys, emails, error messages. Only the list's values: choices, ranges, flags, counts, versions. No ID is tied to an email.
- **Off switches,** whatever the answer: `DO_NOT_TRACK=1`, `APE_USAGE=0`, a CI run (`CI` set) and an empty `APE_COMMUNITY_URL`.
- **How it goes:** every event passes through one function, `track` (`packages/cli/src/usage.ts`), which checks it against the list and writes it to `usage-log.jsonl` beside `community.json` in `ape`'s config folder (the last 1000 entries, each `waiting`, `sent` or `not sent`). The local `ape` process, never a browser, sends it every few minutes and when a command or the studio ends: at most 100 events a batch, about 300 a day, to `POST <home>/api/usage` with `{ install: { id, since }, session, project?, version, events }`. A failed batch waits and is dropped after a day; 429 waits five minutes. The day's share counts events by when they were sent. Turning sharing off, or an off switch, drops what waits: it never leaves later. The answer and the ID are read again before each batch, so off or a new ID stops a flush already sending.
- **IDs:** the install ID is in `community.json` and the studio page's storage (C5's rule settles the two, `POST /api/usage/install`); `reset-id` and `forget` record when (`resetAt`), and a copy dated before that is ignored, so the page's copy doesn't bring the replaced ID back (a reset can still be lost, below); `session` is new for each command run or studio start; `project` is kept in the product's `.ape/usage-project` (ignored by git).
- **Who:** the studio's server sends `studio`; an `ape` command sends `agent` when `APE_SURFACE=agent` is set in the agent's settings, `terminal` otherwise; every `ape mcp` tool is `agent`.
- **The person's commands:** `ape usage` (the answer and the last lines), `ape usage on | off | log [--json] | sample | reset-id | forget`. `reset-id` makes a new ID and drops what waits. `forget` asks the home to delete what was sent under the current ID (`POST <home>/api/usage/forget`) whenever the home ever took a batch under it (`sharedFrom` in `community.json`), the log holds a sent entry or the answer is on; it clears the sent entries from the log, drops what waits and makes a new ID. Before asking, it marks the ID in `community.json` (`forgetting`): until the home answers, nothing is recorded or sent under any ID, by any `ape`. If the home can't be reached, the mark and the old ID stay and `ape usage forget` asks again for that ID; `ape usage on` says to finish the forget first. `forget` contacts the home even under `DO_NOT_TRACK`, `APE_USAGE=0` or CI, because it is the person's own deletion request (and only when something may have been sent). Events sent under an ID reset earlier can't be deleted from here. `ape mcp` offers none of them: turning sharing on is the person's own act.
- **Limits** (two `ape` processes at the same instant, no lock): two flushes can send the same event twice; an event recorded as sharing is turned off can wait and leave if sharing is turned back on before the next flush; a log or settings write can lose another process's event or field written in the same moment, so a reset made in the same few milliseconds as another `ape` process's write can be lost: run reset again; a flush's final log write can undo another process's drop on off or reset, so events recorded under the old ID could leave under the new one; the day's share can be off by one batch.

## What is not an event

- **The session log** (`realtime`) holds de-identified session content for replay and resume, with its own retention (a tutoring app: same as transcripts, 90 days proposed). Opening a replay is an audited read. See [REALTIME.md](REALTIME.md).
- **AI calls** are logged in `ai_calls` with purpose, tokens and cost; dashboards read it directly.

## Pipeline

```
app, admin, site: sdk.track(name, props)     server: emit(ctx, name, { subject, props })
  batched (≤ 20 events or 5 s), queued on the device, retried    │ through ctx.em: commits with
        ▼                                                        │ the write that caused it
  POST /v1/events (≤ 100 per batch): check name and props,       │
  stamp receivedAt                                               │
        └───────────────────────┬────────────────────────────────┘
                                ▼
     one batch insert into "events" (idempotent on event id), and in the same transaction
     one job per subscriber of each new event (MODULES.md: jobs with `on`)
```

At a few hundred events a minute, a direct insert is fast. Partitions and rollups come back only when volume needs them.

## Event shape

```ts
Event {
  id: uuidv7              // made on the client; removes duplicate retries
  name: 'profile_added'   // object_action, past tense
  at, receivedAt: iso     // client time, server time
  actor: { kind: 'member' | 'profile' | 'operator' | 'system', id: pseudonymousId }
  subject?: { type: 'note', id }  // what it is about: a package's noun and its ID
  accountId?, sessionId?  // internal IDs, never names
  app: { surface, version, platform, locale }     // surface: the product's apps (a tutoring app: student, parent), 'admin', 'site', 'api'
  props: { … }            // typed per name
}
```

**`locale` is standard.** It is the person's language (`es-US`), set by the client or, on server events, from the request context. Sign-up and session events always carry it, so every dashboard can show usage by language.

**The apps' own events** (`POST /v1/events`) still send `profileId` and `deviceId`: the profile becomes the subject (`profile`), the device a prop (`deviceId`), so the table has no column for either.

## Declaring events

Each module lists its events in its manifest (`events`): each with the type of its subject and its typed props, `{ note_created: { subject: 'note', props: { titled: 'boolean' } } }`. The API rejects unknown names, invalid props and a subject of another type, and counts the rejections; `emit` throws for them.

**Subscribers.** A job with `on: '<event>'` runs once for each such event, with the event as its payload (`EventDelivery`: id, name, at, subject, props), as the actor who emitted it. Its delivery is queued in the transaction that records the event, so it exists exactly when the event does; it retries like any job, so it must be safe to run twice ([MODULES.md](MODULES.md#the-manifest)). The playground's `notes.ready` tells an account's members about a note written on a shared device.

| Area | Core events |
|---|---|
| Built (v0.1) | `app_opened`, `member_signed_up`, `member_signed_in`, without props for now (the sign-up source and whether it had a referral code join `member_signed_up` at Launch) |
| Built (0.8.19) | `email_delivered`, `email_bounced` (kind), `email_complained`, about the notification row and naming its account. Recorded from Amazon SES's delivery events |
| Not built yet | `profile_added`; `content_run_started`, `content_run_finished`, `set_approved`, `set_published`, `set_rolled_back`. The module that fires one declares it, when a dashboard or a product needs it |
| Billing (v0.7) | `plan_viewed`, `checkout_started`, `trial_started`, `subscription_started` (plan, interval), `plan_changed`, `subscription_paused`, `subscription_cancelled`, `payment_failed` |
| Site (v0.8) | `site_page_viewed` (page, source) |

Waitlist, seat and referral-reward events belong to the product (a tutoring app's `growth` module).

## Dashboards

Dashboards are SQL queries in the `analytics` module, next to the metric definitions, so every screen agrees. Some read a module's own tables (`ai_calls` for AI cost, `subscriptions` for revenue). Products add theirs the same way (a tutoring app: learning outcomes).

| Stage | Dashboards |
|---|---|
| **Beta** (v0.6) | Active users, sessions, usage by language (AI cost is AI › Usage and costs) |
| **Launch** (v0.8) | Sign-up funnel, retention, revenue and churn, AI cost per customer |
| **Scale** | Plain-English questions (read-only, no personal data), alerts on unusual changes, experiments |

**Beta's counts (v0.6).** One Owner-only route, `GET /v1/admin/analytics` (`analytics.get_counts`, offered to machines), answers the last 30 UTC days, today so far included. Counts only: no ID or name leaves.

- **People active** today, in the last 7 days and in the last 30, and each day: the people with one of the product's activity events (the composition's `settings: { analytics: { activity } }`, default `['app_opened']`). A person is the profile an event is about (its subject), else its actor; only members, profiles and devices count, never operators, agents or anonymous visitors.
- **Live sessions** (with `realtime`; `null` without it): `rt_sessions` started each day, previews left out, and the minutes of those that ended.
- **People by language:** those active in the last 30 days, by the `locale` of their latest activity.
- **AI cost** is AI › Usage and costs ([AI_GATEWAY.md](AI_GATEWAY.md)), not repeated here.

They are plain queries on `events` (its `name, at` index) and `rt_sessions`: about 0.2 s for a year of 2 million events and 200,000 sessions.

**Core metrics.** Each product sets its core activity and activation milestone.

| Metric | Definition |
|---|---|
| Active users (day, week, month) | Did the core activity in the period (a tutoring app: learners who started a session) |
| Activated | Reached the activation milestone within 7 days of sign-up (a tutoring app: finished a first lesson) |
| Engaged / At risk / Dormant | Core activity in 3 of the last 4 weeks / none for 7–13 days / none for 14–30 days |
| Churned | Plan cancelled, or 30+ days inactive with no plan |
| Retention | Share of a sign-up week's users with core activity in week N |
| Sign-up funnel | Visit → account → profile → first use → activation → trial → paid; products name the steps |
| Referral share | Sign-ups with a referral code ÷ all sign-ups (a tutoring app's Launch target: ≥ 30%) |
| Revenue and churn | Monthly recurring revenue: new, expansion, cancelled |
| AI cost per customer | AI cost per paying account per month, by purpose |

## Privacy rules for events

- **No free text from people, ever.** Props are IDs, enums, numbers and booleans.
- **No device identifiers** beyond BuffCore's random device ID: no advertising IDs, fingerprinting or IP addresses. A coarse region comes from the account when needed (a tutoring app: the state).
- **Operators see aggregates.** Drill-downs go to IDs; names appear only in audited screens.
- **Deletion** re-keys a person's events to an anonymous ID, so totals stay true ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md)).

Later, when volume needs it: partitions and rollups on `events`, then a columnar store (ClickHouse or a warehouse) fed from Postgres. Clients, names and the event shape don't change.
