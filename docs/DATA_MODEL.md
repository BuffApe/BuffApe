# Data model

BuffCore's core concepts and the tables its modules own. Columns listed are the important ones, not the final schema; once code exists, the entities are the source of truth.

- **A module owns its tables.** Other modules call its service, never its tables.
- **Products add their own tables,** and extension columns on core tables where noted. They are described in the product's docs .
- **A column before a table, JSONB before a child table**.

## Glossary

| Term | Meaning |
|---|---|
| **Account** | The ownership and billing unit: a household, company or individual. (a tutoring app: a household) |
| **Member** | An adult with credentials who belongs to an account. (a tutoring app: a parent or guardian) |
| **Managed profile** | A person without credentials, such as a child, acting only through a device a member authorized. (a tutoring app: a learner) |
| **Device grant** | A member's revocable authorization for a device to act as chosen profiles. |
| **Pairing code** | A short-lived code that gives a new device a grant. (a tutoring app: the family code) |
| **Profile gate** | The PIN that guards leaving profile mode. (a tutoring app: the parent PIN) |
| **Operator, role** | Staff using the admin console; a role says what they may do. Core role: Owner; products add a few. |
| **Sensitive mark** | A kind on an entity field that drives redaction, AI limits, export, deletion and retention. Unmarked fields are ordinary. |
| **Item, version, set** | Anything publishable; its states (draft, published, previous); a product-defined group reviewed and published together. (a tutoring app: "Math · Grade 4 · Unit 3") |
| **Generation run, QA report** | One AI job that writes drafts into a set; AI QA's summary of the set, per item passed or flagged. |
| **Purpose, purpose class** | A named AI job (`content.qa`); a product-defined group that decides which providers it may use. (a tutoring app: child-facing, authoring) |
| **AI profile** | The versioned choice for a purpose: runtime, one to three candidate models (provider and pinned model), how one is chosen, instructions, limits. |
| **Inbox item** | Anything that needs a person: set review, AI draft, conversation, privacy request, safety flag, alert. |
| **Action, dial, playbook** | One function per business action; how much an agent may do alone (v0.6: off, draft, ask first; act and report and act come later); Markdown rules agents follow. |
| **Real-time session** | A live session over one ticketed WebSocket, with a session log. (a tutoring app: a tutor session) |
| **Locale, locale variant** | A person's language (`es-US`; fallback `es-US` → `es` → `en`); a translated copy of a content item. |
| **API key, gateway key, MCP client, connection** | An operator's key for a script; a key that reaches only the AI gateway; an OAuth client an Owner registers for an operator's AI assistant; a link between two BuffCore apps (v0.7). |
| **Notification kind, service** | A kind of message a module declares, with who may receive it and on which channels; a provider (email, push) an Owner sets up and turns on in Admin › Services. |

## Conventions

| Topic | Convention |
|---|---|
| IDs | UUIDv7 keys. A short `display_id` where operators need one: a prefix and six letters and digits that are easy to read out loud, e.g. `IN-7KQ2MD`. Core prefixes: `IN` inbox items, `CS` content sets; the product sets the prefix for accounts and profiles (a tutoring app: `H-` households, `L-` learners) |
| Time | UTC `timestamptz`; shown in the viewer's time zone |
| Money | Integer micro-dollars for AI costs (`cost_micro_usd`); integer cents with a currency code for prices |
| Locale | A BCP 47 tag (`es-US`) on people and on records rendered for them. Text people write is stored as written. |
| Secrets | Credentials BuffCore must present later (OAuth tokens, webhook signing secrets, connection credentials, a service's keys) are encrypted at rest with a key from the environment (v0.1). Credentials it only checks (API keys, codes, device grants, PINs, the OAuth tokens it issues) are stored hashed; OAuth client secrets are encrypted, as the sign-in library compares them in the clear. |
| Search | Trigram indexes (`pg_trgm`) for names, emails, display IDs and content keys. Full-text only over the word columns a query names, in the reader's language and worked out at query time, so there are no stored vectors. No search service (v0.2). The helper is `matchText` in `@buffcore/db` |
| Names | `snake_case` in SQL |
| Deletion | Accounts and profiles carry `deleted_at`; jobs remove marked fields by kind |
| Volume | Plain tables. Later: monthly partitions for `events`, `ai_calls`, `audit_log` and `session_log`, when volume needs them |

## The versioning pattern

One shape for every publishable item, so one set of screens (history, compare, preview, publish, roll back) serves them all. The `content` module owns it; the flow is in [CONTENT_PIPELINE.md](CONTENT_PIPELINE.md).

```
content_items     id, kind (declared by a module), key, locale, source_item_id (locale variants),
                  live_version_id, draft_version_id            unique (kind, key, locale)
content_versions  id, item_id, version_no, state (draft | published | previous), content (JSONB),
                  set_id, source_version_id (the version a variant was made from),
                  edited_by_hand, checks (JSONB: code → reason or null, at the last save),
                  run_id (the generation run that wrote it), qa (JSONB: passed, attempts, reasons by try),
                  created_by, created_at, published_at
content_sets      id, display_id, kind (product-defined), title, locale (a translation set),
                  state (drafting | qa | in_review | published | rolled_back), note (the last send-back),
                  approved_by, approved_at, published_at, created_by, created_at
```

- **Publishing is per set.** Approval publishes every version in the set; the old live versions become `previous`. Rolling back the set restores them. Nothing is deleted.
- **Provenance is columns:** who made and approved a version, and whether it was edited by hand. v0.4 adds the generation run, the check and QA results on versions, and a `qa` state on sets; the QA report is read from them, not stored.
- **Locale variants (v0.2):** a translation is its own item with its `locale` and `source_item_id`, published through a translation set (e.g. "Math · Grade 4 · Unit 3 · Spanish") by the same flow. The rules are in [CONTENT_PIPELINE.md](CONTENT_PIPELINE.md#translations).
- **Modules declare item kinds** in their manifest (`contributes: [contentKinds.add({ … })]`, [MODULES.md](MODULES.md)); a tutoring app's are lessons, curriculum layers, the Learning Map, templates, learner-model versions and avatars. Core kinds: `prototype` (v0.2), a prototype version with its commit, screenshots and check results, approved like any set ([PROTOTYPE.md](PROTOTYPE.md)); `legal` (v0.5, declared by `consent`), a legal text (consent wording, a privacy notice, terms) with a title and a plain-text body, a variant per locale, translated by people only; message templates (v0.7).
- **AI profiles and playbooks** use the same three states.

## Core tables by module

| Module | Table | Key columns |
|---|---|---|
| the kernel (F2.3) | `buffcore_jobs` | The job queue ([MODULES.md](MODULES.md#the-manifest)): name, key (one waiting job per name and key), payload (IDs), actor, account_id (nullable: the account a job enqueued from an account-bound extension handler carries), locale, request_id, state (waiting, dead), attempts, run_at, last_error (scrubbed), failed_at, created_at. A job's row goes when it is done. |
| `identity` (v0.1) | `users` | email (citext), name (mark: `contact`), email_verified, locale. Better Auth also owns its session, account, verification, 2FA and (v0.7) passkey tables. |
| | `operators` | user_id, roles[], status, last_active_at |
| | `accounts` | display_id, kind, time_zone, default_locale (for new profiles), signup_source, signup_ref_code (referral code on the sign-up link; the product decides what it means), deleted_at, roles (W9: the account's changed presets and its own roles, each with the action keys it gives). Products add columns (a tutoring app: state_code). |
| | `account_members` | account_id, user_id, role (their role on the whole account: `owner`, a preset, or the account's own; a tutoring app: guardian; empty for single rights only, BR47), rights (W9: single rights besides it, each an action's or a role's key, on the account or on one part of it), is_primary |
| | `invite_codes` | code_hash, created_by, uses_left, expires_at |
| | `account_invites` | BR47: account_id, invited_by, invite_email (citext; mark: `contact`), role (or none), scope (a part and the rights on it, or none), invite_token_hash (mark: `secret`), expires_at, created_at, accepted_at, revoked_at; deleted 30 days after accepted, revoked or expired |
| | `part_offers` | BR48: account_id (source), offered_by, part_type, part_id, offer_email (citext; mark: `contact`), offer_token_hash (mark: `secret`), expires_at, created_at, accepted_at, revoked_at, to_account_id (on acceptance); deleted with either account or the deleted sender/recipient, or 30 days after accepted, revoked or expired |
| `audit` (v0.1) | `audit_log` | at, actor_kind (operator, member, profile, device, agent, client, system), actor_id, via (the door and credential used, if any: `api-key:<key>`, `mcp:<client>`), action, object_type, object_id, screen, result, detail (JSONB, e.g. approved unchanged; never personal details) |
| `ai` (v0.1; v0.3; v0.4) | `ai_profiles` | purpose, version_no, state, runtime, candidates (v0.4: one to three `{ provider, model }`), choose (v0.4: `listed`, `cheapest`, `fastest`), instructions (prompt version in code), limits, published_by, published_at, created_by (v0.4: who started a draft), replay (v0.4: a draft's replay comparison: who started it, against which published version, on which cases, running or done; its answers are `ai_calls` rows with `refs.replay`) |
| | `ai_calls` | One row per attempt of a call or agent run (a candidate that hands over has its own row): purpose, profile version, runtime, provider, model (the one that served it), fallback_used (the call handed over, or the product's fallback answered), locale (target language), input and output (redacted per class; deleted after retention), steps (v0.3: each step's text and tool calls, for streamed calls, agent runs, calls with tools and, from v0.4, research calls with the pages each step cites; null for other one-shot calls), checks (v0.3: the product's, by code name and result), tokens, cost_micro_usd, latency_ms, status, refs (v0.4: indexed by `run`; v0.6: a gateway call's key, `gatewayKey`) |
| `events` (v0.1) | `events` | See [EVENTS_ANALYTICS.md](EVENTS_ANALYTICS.md) |
| `errors` (v0.1) | `error_groups` | fingerprint, title, status (open, resolved, ignored), first_seen_at, last_seen_at, count, first_release, last_release |
| | `error_events` | group_id, at, release, source (api, worker, admin, web, ios, android), route_or_screen, request_id, actor_id, stack, tags (JSONB); kept 30 days, at most 100 per group |
| `profiles` (v0.2) | `profiles` | display_id, account_id (empty for a test profile), display_name (mark: `contact`), locale, settings (JSONB, checked by the product's Zod schema; mark: the product's optional `ProfilesConfig.settingsKind`, otherwise unmarked), is_test (synthetic data only), paused_at (v0.6: paused by the Owner, null while active), deleted_at, created_at, updated_at. Trigram indexes on display_name and display_id. A product keeps the fields it queries in its own table keyed by `profile_id` (a tutoring app: grade, level band, state, school). |
| `content` (v0.2; v0.4) | `content_items`, `content_versions`, `content_sets` | [The versioning pattern](#the-versioning-pattern) |
| `generation` (v0.4) | `generation_runs` | display_id, kind, purpose, set_id, input (JSONB, as the kind's input schema read it), redo (JSONB: the item sent back and the reviewer's note), status (queued, running, done, cancelled, failed), estimate_micro_usd, cost_micro_usd (the sum of its `ai_calls`, stored when it ends), error, started_by, started_at, ended_at |
| `inbox` (v0.2; v0.6; v0.7) | `inbox_items` | display_id, kind (`set_review` from v0.2; `flag`, `report`, `ai_draft` and `alert` from v0.6; later conversation and privacy_request; or product-registered), subject, priority (normal, high), status (open, resolved), assignee_id, ref (what it is about: `content_set:<id>`), detail (JSONB), account_id, profile_id, created_at, resolved_at, resolved_by, resolution; severity (a flag's: low, medium, high) and decision_note (a decided flag's or a closed report's note, marked `content`) (v0.6). `due_at` arrives with privacy requests (v0.7). |
| | `problem_reports` (v0.6) | "Report a problem": item_id (its inbox item, about `report:<id>`, in Support or as a flag), category, report_text (marked `content`), ref (what it is about, e.g. `session:<id>`), locale, user_id or profile_id (who sent it), account_id, created_at. The item holds its state. |
| `realtime` (v0.3) | `rt_sessions` | user_id (who started it), profile_id, preview (a test profile only), started_at, ended_at, outcome (the product's word, e.g. completed). A product keeps its own fields in its own table keyed by the session (a tutoring app: lesson and profile versions, talk mode). |
| | `session_log` | id (the message's own, so duplicates are ignored), session_id, seq (its place in the session's log, unique per session; a server message carries it as its `seq`), sender (client, server), at (when logged), payload (the message as it travelled, JSONB, mark: `content`). Every message on the socket but `hello`; text only. |
| `ops` (v0.3; later) | `ops_switches` | key (a purpose's key, or a switch a module names), off, changed_at, changed_by, back_by (v0.6: the time the Owner expects the apps back, set when `apps` goes off). A switch with no row is on; the audit log keeps the history |
| | `ops_services` (v0.5) | key (a service a module registers, e.g. `resend`), enabled, fields (plain, JSONB), secrets (the secret fields as one JSON value, encrypted), tested_at, test_ok, test_reason, changed_at, changed_by. A service with no row is off; a change of fields clears the last test |
| | `ops_backups` (v0.6) | One row per run of `ape backup` or `ape backup test`, written when it ends, for Status: kind (`backup`, `restore_test`), at, ok, reason (a failure's code, e.g. `wrong_key`), object_key (the backup's object in the bucket, or the one a test restored), bytes, counts (rows per table: a backup's, taken in the dump's snapshot; a test's, as restored). Never the key. Listing and restoring read the bucket, never these rows. Rows over 30 days old are removed after each backup |
| | `feature_flags` (later) | key, state |
| | Heartbeats (v0.6, Redis, not a table) | one hash, `<prefix>heartbeats`: a field per process name holding its last beat (at, release, stopped, and whether it runs jobs) |
| `connect` (v0.6; v0.7) | `api_keys` | kind (`api`, `gateway`), name, prefix (the key's first characters), key_hash (SHA-256, unique), operator_id (who made it; a key carries only roles they still hold), roles[] (an API key's; none for a gateway key), created_at, expires_at, last_used_at (to the minute), revoked_at |
| | `machine_keys` (v0.7) | An account's keys for the machines of one of its parts ([CONNECT.md](CONNECT.md#machine-keys-v07)): name, prefix, key_hash (SHA-256, unique), account_id, part_type and part_id (indexed together), created_at, expires_at, last_used_at (to the minute), revoked_at. Deleting the account deletes its rows. |
| | OAuth clients and tokens | Better Auth's OAuth provider tables (`oauth_*`): clients (registered by an Owner, secret encrypted), consents, hashed access and refresh tokens bound to the app's MCP server |
| | `webhook_endpoints` (v0.7) | url, events[] (event names), secret (encrypted), status, created_by |
| | `webhook_deliveries` (v0.7) | endpoint_id, event_id, attempt, status, response_code, next_attempt_at, delivered_at |
| | `connections` (v0.7) | other app's name and URL, client ID and credentials there (encrypted), the client registered for it here, allowed actions and resources, webhook subscriptions, status, created_by |
| `devices` (v0.5) | `devices` | account_id, name (mark: `contact`), profile_ids[] (the profiles its grant may act as), secret_hash (the grant, SHA-256; unique), created_by (the member who set it up), created_at, last_seen_at (moved at most every 5 minutes while used). Only devices in profile mode have a row; removing one deletes it. Pairing codes live only in Redis ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#devices-in-profile-mode)). |
| | `profile_gates` | account_id (one PIN per account), pin_hash (scrypt, keyed with the server's secret). An account without a row has no PIN, so it can't use profile mode yet. Wrong tries and the lockout live only in Redis ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#devices-in-profile-mode)) |
| `consent` (v0.5) | `consents` | account_id, profile_id (when the kind is about a profile), kind, method (a tutoring app: card_check, kba), reference (the method's evidence reference, never card data), text_version_id, text_version_no and text_locale (the exact `legal` version read, and its language), given_by, given_at, withdrawn_at, withdrawn_by. One record in force per account, profile and kind. Launch: terms and privacy-policy acceptance are records of kinds `terms` and `privacy_policy`. |
| `notifications` (v0.5; v0.7) | `notifications` | One row per message per channel, the delivery log and the in-app list: kind, channel (email, push, in-app), recipient_kind (member, operator, device), recipient_id, account_id (none for an operator), profile_id (the profile the message names), locale (the recipient's, read when sent), status (queued, held, sent, delivered, bounced, failed), reason, message_id (the email provider's), data (until sent), title, body and link (in-app only), read_at, created_at, updated_at. Marked `contact`: data, title and body (the properties `renderData`, `inAppTitle` and `inAppBody`). Who a kind may reach is its `to` (a tutoring app: adults, and a parent's reminder to a child's device). v0.7 adds `announcements` (in-app) and `sequence_enrollments` (account, sequence, next step and when, why it stopped). |
| | `notification_settings` | user_id (a member or an operator), off (channels turned off, by kind), quiet_hours (from, to, time zone) |
| `push` (v0.5) | `push_tokens` | A push token and who it reaches: kind (fcm, apns, web; the kind's service sends it), value (the native token, or a web subscription as JSON; unique per kind), recipient_kind (member, operator, device) and recipient_id (a user or a device), account_id (a device's, for privacy), created_at, updated_at. A token belongs to whoever registered it last; a provider's dead answer deletes it. Marks: value `contact` |
| `privacy` (v0.5) | `privacy_requests` | type (export, deletion), account_id, profile_id (a profile's deletion), status (waiting, ready, done, cancelled, failed, expired), asked_by and asked_by_kind (who asked, as on audit rows), asked_at, hold_until (a deletion), file_key and expires_at (an export's ZIP), ended_at. A deletion that has run keeps its row with the account or profile ID (and a member who asked) replaced by its anonymous ID. Due dates and inbox items from v0.7. |
| `uploads` (v0.5) | `uploads` | account_id (none for a kind the product owns), profile_id (the profile it is about; none for the account's own), kind (the product's), status (waiting, processing, ready, failed), type (the stored file's media type: the original's, then the processed file's), created_at, delete_after (the kind's days after the upload, when the row and its files go; 9999-12-31 for a kind kept until deleted), bytes (the processed file's size), uploaded_by (who stored a file the product owns: a person, a profile, or `system`; a person's ID is anonymized with them). The files live in private storage under `uploads/<id>/`: the original until it is processed, then the processed file. The row holds no content, so nothing is marked ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#uploads)) |
| `rules` (F2.4) | `rules` | action (`<package>.<name>`, the key), rules (the Owner's list for it, JSONB: `who`, `when`, `do`, `approvers`, `edit`), changed_at, changed_by. Only actions an Owner changed have a row; the others have their packages' defaults, in code. A waiting call is an inbox item (kind `ai_draft`). |
| `automation` (v0.6; v0.7) | | Its dials are rules (F2.4, `automation_dials` moved into `rules`). A dial's record is its AI drafts' resolutions (`inbox_items` of kind `ai_draft`), not stored twice. |
| | `automation_summaries` | One weekly summary per week (v0.6): week_from (the key, `YYYY-MM-DD`, UTC), week_to, numbers (the week's counts, JSONB), pages (paragraphs by language, JSONB; none with AI off), written_at. Counts and the business's words only, so nothing is marked. |
| | `playbooks` | key, area, version_no, state, body (Markdown). v0.7; before that, files in the repository. |
| `assistant` (v0.8) | `assistant_asks` | One operator's ask: id, operator_id (unmarked ID), question (`askText`, `content`), state (`asking`, `answered`, `failed`), answer (`askAnswer`, JSONB, `content`: checked answer or failure reason), call_id (`ai_calls`), created_at, answered_at. `assistant/0002-plans` adds nullable plan (`askPlan`, JSONB, `content`): ordered steps, their states, one BR27 plan approval and its ID, measured AI cost, optional stop requester and time. No separate plan store. Off by default; privacy exports contain the question, metadata and plan approval/step facts without inputs; deletion follows the operator, retention is 30 days except for running and waiting plans. |
| `billing` (v0.7) | `subscriptions` | account_id, profile_id (per-profile plans), plan_key, interval, price_paid_cents, provider_customer_ref, provider_ref, state (trialing, active, paused, past_due, cancelled, ended), period_end, paused_until. Products add columns (a tutoring app: sibling, founding_price). |

- **Billing:** plans are product settings (key, Stripe price IDs, trial days, limits), not a table . Stripe is the source of truth; BuffCore stores what it confirms, never card numbers.
- **Site and help (v0.8):** pages, blog, help articles and the staff handbook are Markdown in the repository. The only table is `testimonials` (quote, display name, consent date, withdrawn date).
- **Inbox views** (Reviews, Support, Safety, AI drafts, Alerts) filter `inbox_items` ([AUTOMATION.md](AUTOMATION.md)). AI details are in [AI_GATEWAY.md](AI_GATEWAY.md); real-time in [REALTIME.md](REALTIME.md).
- **No table of their own (v0.6):** `analytics` (plain queries over `events` and `rt_sessions`) and `gateway` (each call is an `ai_calls` row, the key in `refs`).
- **Later (Scale):** `orgs` tables (organizations, memberships, contracts, rosters, brands) and a nullable `org_id` where needed.

## SQL relations for product reads

These owner-exported subqueries select only their listed columns. Trusted server callers enforce account and operator access before reading; the relations grant no access themselves.

| Relation | Columns |
|---|---|
| `PROFILES_SQL.live` | `id`, `account_id`, `locale`, `paused_at`, `display_name`, `settings`, `is_test`; excludes profiles waiting to be deleted, includes paused profiles. `display_name` carries `contact`; `settings` carries the configured `ProfilesConfig.settingsKind`, if any. A route returning either declares its kind in `carries` |
| `PROFILES_SQL.all` | The same columns, including profiles waiting to be deleted, for historical list joins |
| `REALTIME_SQL.sessions` | `id`, `profile_id`, `started_at`, `ended_at`, `preview`, `outcome` |
| `REALTIME_SQL.log` | `session_id`, `seq`, `at`, `kind` (the message's `t`); no payload or turn words |
| `AI_SQL.calls` | `id`, `at`, `purpose`, `profile_version`, `provider`, `model`, `status`, `latency_ms`, `cost_micro_usd`, `refs`, `tokens_in`, `tokens_out`, `fallback_used`, `checks`; no input, output or steps |

`findProfiles` and `listProfiles(em, { accountId?, isTest?, live? })` return deep copies of settings as plain records for the product to parse; an account scope excludes test profiles. `live` excludes pending deletion, not paused profiles. `seedProfile(em, input, app)` validates settings with the app's schema and creates a display ID with its configured prefix; updates refuse mismatched ownership or test status, preserve the display ID, and change name, locale and settings. A test profile belongs to no account; other new profiles require a live account. The caller flushes what seeds write, in its transaction. Products keep lesson and other session-specific fields in their own table keyed by session ID, and call metadata such as redo in `refs`.

## Sensitive marks and retention

Fields are ordinary unless marked sensitive. A mark sits on the entity field with a **kind** from a short list.

- **BuffCore's own fields use two kinds:** `contact` (names, emails, addresses) and `content` (what a person said, typed or uploaded). A product may rename them and add its own (a tutoring app: `contact`, `child_content`, `learning_record`).
- **Marks drive** redaction in logs and error reports, which AI purpose classes may receive a field, export, deletion and retention. The `privacy` module enforces them; there is no conformance check.

**Retention** is product policy, set per kind and per log table (`privacy: { retention }`), and usually needs legal review. BuffCore's defaults are finite, so a product that sets nothing keeps less, not more ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#retention-export-and-deletion)).

| What | Retention | BuffCore's default | A tutoring app value |
|---|---|---|---|
| `contact` | Set by the product | Until the account or profile is deleted | Life of the account |
| `content` (session log, transcripts, support messages) | Set by the product | Session log 90 days | Transcripts 90 days |
| Uploads | The kind's `keepDays` | Per kind | Photos deleted once extraction is confirmed, at most 7 days |
| Product kinds | Set by the product | Until the account or profile is deleted | `learning_record`: life of the account |
| AI payloads | Set by the product; row, tokens and cost stay | 30 days | 30 days |
| Notifications (the delivery log and in-app list) | Set by the product | 90 days | Not set yet |
| Exports (the ZIP to download) | Set by the product | 7 days | 7 days |
| `events` | Set by the product | 25 months | 25 months |
| `audit_log` | Set by the product | 7 years | 7 years |
| Billing records | As tax and accounting require | — | Same |

**Deletion.** Deleting a managed profile removes its marked fields and the product kinds marked for deletion, through each module's answer to privacy's `onDeleteSubject` or profiles' `onDeleteProfile` hook point. Events, AI cost rows and audit rows stay, re-keyed to an anonymous ID. Backups catch up within the stated window ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md)).
