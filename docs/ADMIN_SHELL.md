# Admin shell

`@buffcore/admin-shell` is the admin console every BuffCore product starts from: the frame, the patterns every screen follows, the rail registry and the core screens. A product adds its own sections, screens, tabs and panels through the [extension points](ARCHITECTURE.md#extension-points); it never edits the shell.

- The console is desktop web (React DOM), composed with `createAdmin({ apiUrl, product, theme, sections, catalogs, appUrl, contentKinds, people, inboxKinds, overview, mode })`: it makes its own API client and translator, and products add rail sections and screens through `sections`. `mode` is the display mode it opens in until the operator picks one (the device's when absent). Components and tokens are in [THEMING_AND_UI.md](THEMING_AND_UI.md).
  - `appUrl` is where the product's web app runs, for the embedded preview.
  - `home` names a product section from `sections` or an installed extension's key (its first section). That section leads the rail and `/` opens its first permitted screen, or the next permitted screen in the rail; Overview keeps its own entry at `/overview`. A key naming both a product section and an extension is refused when `createAdmin` runs. An unknown or empty `home`, or a selected section with no screens, keeps the normal Overview start. Direct screen links and permission checks stay unchanged.
  - When the product's `root` names a package that answers the product's root (`root: 'site'`, written by `ape add @buffcore/site`), the console opens at `/app` instead of `/` (`CONSOLE_HOME_AT_ROOT` in `@buffcore/contracts/content`): `/app` acts as `/` did (the Overview, or with `home` the chosen home's first screen, or an operator's first permitted screen), `/` inside the console goes the same way, and the consent page's "Go to the console", the weekly summary's link, `ape owner add`'s sign-in line and `ape dev`'s ready line point there. The home-screen manifest's `start_url` is `/app` (its `id` and `scope` stay `/`, so a phone keeps the same app, and the push service worker's scope is unchanged). Every other screen keeps its path.
  - `contentKinds` says how to show each content kind: `{ tip: { label, Render?, Compare?, Edit?, publishNote? } }`, a translation key, an optional component for one value (without it the console shows the JSON; Content and set review use it, so it is where a product's own preview goes), an optional component that shows a draft beside the live version in its own layout (set review uses it instead of two `Render`s; the built-in `prototype` kind shows its screenshots this way), an optional editor and an optional translation key for what publishing does, shown in the approve dialog (the default says people using the app get the versions; the built-in `prototype` kind says the version becomes the approved design).
  - `Render` gets `ContentKindRenderProps`: `{ content, item?, version? }`, where `item` is `{ key, locale }` and `version` is `{ id, versionNo, state, setId }`, on the item page, compare and set review. To show a draft in the app beside it, give `PreviewFrame` the draft's set (`version.setId` when `version.state` is `draft`).
  - `Edit` is the whole page Content › Items opens for "Edit draft" (`/content/items?item=<id>&view=edit`), in place of the JSON editor (a tutoring app: Lesson Studio). It gets `{ item, content, onSave, problem, onCancel }`: the item with its versions, what the edit starts from (the draft, else what is live), `onSave(content)` (the console asks first, then saves; the server checks the content against the kind's schema), `problem` (why the last save was refused: the server's message and the fields it names) and `onCancel`. A saved draft takes the operator back to the item. Build the page with `Page`.
  - `people` adds tabs to the People screens: `{ accountTabs, profileTabs }`.
- **The prototype** is a separate export, `@buffcore/admin-shell/prototype`: the viewer at `/prototype` and bare scenes at `/_scene`, for the development server only ([PROTOTYPE.md](PROTOTYPE.md)). It also exports `SetReviewView` and `DeviceFrame`, for a product's console scenes that show its app.
- **Role labels** are strings like any other: `admin.roles.<role>` in the product's catalog (a tutoring app: `admin.roles.curriculum`).
- **The visual design lives in the prototype** (BuffCore's playground, [PROTOTYPE.md](PROTOTYPE.md)). This document covers structure and behavior, not pixels.
- Each screen names the release that delivers it.

## Shell and patterns

| Pattern | Rule | Release |
|---|---|---|
| **Frame** | Top bar (product, environment badge, the light/dark toggle, the operator) + collapsible rail + page + action bar. The rail collapses on screens that need the full width. | v0.1 |
| **Operator menu** | Who is signed in, the display mode, and sign out. The top bar's `ModeToggle` flips light and dark in one tap, also on the sign-in card (`AppearanceControl`) before anyone is signed in; this menu keeps "Same as this device" and "High contrast", and both choices are saved as before. For an operator who can see Status, Alerts: two switches, urgent alerts and the daily digest, each saved on its tap and put back, saying so, when the save fails (`AlertsRow`, `useAlerts`). For an Owner, "Get pages on this device" (`src/push/`), where safety pages and urgent alerts come ("Pages on this device"). "Your sign-in" opens the operator's own passkeys and two-step sign-in (`/your-sign-in`, outside the rail; [IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#operators-passkeys)). | v0.1; pages v0.6; alerts v0.7.3; toggle v0.7.5; your sign-in W17 |
| **Environment badge** | Always visible. Production is quiet; development, previews and staging are loud. The console reads its environment and the API's address when it starts, from `/console.json` (`withConsoleSettings`, [ARCHITECTURE.md](ARCHITECTURE.md#environments-and-deployment)); staging and production have no builder switches. | v0.1, W7 |
| **Find (Ctrl/Cmd+K)** | The header's Find button and shortcut open a local page picker. It matches the translated labels of permitted rail pages and their sections, including extensions. Up/Down select, Enter opens, Escape closes and restores focus. | v0.8.11, FU56 |
| **Roles** | Every screen and action declares its roles ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md)). Out-of-role actions show disabled, with the reason. | v0.1 |
| **Audit line** | "This view is audited" on every screen that triggers a named sensitive read. | v0.1 |
| **Confirm dialog** | Every write states what will change, the undo, and that it is recorded in the audit log. Danger styling for destructive actions. | v0.1 |
| **Lists, not spreadsheets** | Records are sortable lists with a detail view. Nothing is edited inline; every change goes through a named action. | v0.1 |
| **Language** | The console's own UI stays English for now, but every string goes through `t()` so it can be translated later. Dates, numbers and money use `Intl`, in the operator's time zone. | v0.1 |
| **RTL-ready layout** | Logical start and end properties only, never left and right; icons mirror where meaning needs it; layouts tolerate strings about 35% longer ([LOCALIZATION.md](LOCALIZATION.md)). | v0.1 |
| **Views** | A screen is a container that reads the API and a view that draws it (props in, UI out). **A view includes its own `<Page>`,** so a prototype scene shows the whole screen ([PROTOTYPE.md](PROTOTYPE.md)). | v0.2 |
| **Versions** | One history for every publishable thing (content items and sets, AI profiles, playbooks): draft, published, previous; compare; roll back. | v0.2 |
| **Embedded real-app preview** | Content review embeds the app's web build (`PreviewFrame`), signed in with a preview token, so operators see what users get. A product replays live sessions from their log (v0.3). | v0.2 |
| **Honest status** | Healthy, Degraded, Down and Unknown each have their own icon and label. Unknown is never green. | v0.6 |
| **Portal reuse** | Some screens can later be scoped to one organization for its own admins. Costs, safety flags and AI traces never appear there. | Scale |

## Rail registry

With no saved choice, the rail starts collapsed below 640 CSS px and expanded at wider widths; a saved open or collapsed choice always wins, and resizing never changes it.

The rail is built from sections registered in the console, not from the server's manifests (the API bundle never pulls in React). The Overview comes first, then the product's sections, then BuffCore's.

- **Groups** (v0.7.3). A section may name a group (`group`, a translation key, as its `label` is). The rail shows the ungrouped sections first, where they were; then the groups the product and its extensions name, in the order first named; then BuffCore's: Members, Product and System (`admin.rail.group.members`, `.product`, `.system`). A section naming a group already there joins its end (`@buffcore/waitlist` joins Members), so a group's sections always come one after another. A group's heading shows once above them, as a thin line when the rail is folded and on a phone.

- **BuffCore registers core screens** in `core-sections.ts`. A screen shows only when its feature is on (Revenue needs `billing`; People › Profiles needs `profiles`).
- **Products register their own sections and screens** (a tutoring app: Learning) with `createAdmin({ sections })`, **tabs** on People's account and profile views (`people`) and **content kinds** (`contentKinds`). **Overview panels** (`overview`: `{ key, title, Panel }`) and **inbox kinds** (`inboxKinds`, e.g. `{ flag: { Panel } }`: the `Panel` gets the opened `item` and shows the moment in context on its page) are v0.6's. A flag a report raised shows what was reported when the product gives no panel. A section of one screen may go without a title (`label`), as the Overview and Analytics do.
- **The console opens on the first screen in the rail** the operator may use: the Overview for the Owner, else the product's first section, or People when it has none.
- **A screen may be shown by what `GET /v1/me` says** instead of roles (`shown: (me) => boolean`), and to anyone else it isn't shown at all: Approvals (an Owner or a rule's approvers) and Who can do what (whoever may change rights in an account they're in, [IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#rights-in-an-account-w9)). The server still checks every call.
- **Labels.** Products relabel core terms (a tutoring app: accounts are households, managed profiles are learners).

**Core rail:**

```
Overview
‹product›    Sections the product registers (a tutoring app: Learning), then their groups
Members
  People       Accounts · Profiles
  Who can do what
  Inbox        Reviews · Safety · Support · Alerts
Product
  Content      Items · Sets · Runs · Translations
  AI           Calls · Profiles · Usage and costs
  Analytics
  Automation   Approvals · Rules · Playbooks
System
  Operations   Errors · Status · Failed jobs · Kill switches
  Admin        Operators and roles · Invite codes · API keys · Audit log · Services · Environment

Launch adds  Revenue · Site · Help; Admin › Connections · Webhooks
Scale adds   Organizations · Messaging
```

## Core screens

### Overview (v0.6)

The Owner's first screen, read again on every visit and each minute.

- **High-severity flags pinned** at the top while the inbox lists them open, oldest first; one opens on its Safety page. Deciding it unpins it.
- **What waits in each view:** open items in Safety (with how many are high), Support, Approvals (with `automation`), Alerts and Reviews (content sets). The inbox has no counts route, so each count is one page of up to 100 open items, read "100+" past that. A line opens its view.
- **AI spend** (with `ai`): today against the sum of the purposes' daily caps, and this month, from AI › Usage and costs' route.
- **Status in a few lines:** each process, the database and Redis, the AI providers as one line and the backups as one (the last backup and restore test), each as its worst part; a channel with no service on is left out. Unknown is never green. "All status" opens Operations › Status.
- **The weekly summary** (with `automation`): the last full week's numbers from `GET /v1/admin/automation/summary` (active people only with `analytics`, sessions only with `realtime`) and its page in the reader's language, or the numbers alone when none was written in it ([AUTOMATION.md](AUTOMATION.md#drafted-replies-and-the-weekly-summary-as-built-v06)). Without `automation`, or before the first week's is written, it says no week has ended yet.
- **Products' panels** after BuffCore's (`createAdmin({ overview })`, a tutoring app: Learning), each under its title.

### People (v0.2; actions v0.5–v0.6)

- **Accounts:** search by display ID, or by a member's name or email (part of one is enough). The list is newest first. Opening an account is an audited read: its facts (display ID, kind, created, time zone, language), its members (name, email, role; "Not confirmed" with **Resend the email check** for one who hasn't confirmed their address, v0.6), when `profiles` is on its managed profiles, and its open inbox items (a click opens one in the Inbox).
- **Profiles** (with the `profiles` feature): search by name or display ID, a filter for test profiles, and "New test profile" (it asks first; a test profile has no account). Opening a profile is an audited read: its facts and settings, its account, and its **Access** (v0.6): Active with **Pause**, or "Paused since" a date with **Resume**. A write's answer updates the page; the person isn't read again.
- **Product tabs** go beside Details on an account or a profile, through `createAdmin({ people: { accountTabs, profileTabs } })`. A tab is a screen that gets the account's or profile's ID (a tutoring app: learning map, evidence timeline).
- **BuffCore's account tabs (v0.5),** after the product's: **Devices** (with `devices`: each device by name, who set it up, the profiles it may act as, last used; remove one after asking), **Consent** (with `consent`, read only: each record's kind by its label in the reader's language, its method by the product's catalog name, `admin.consent.method.<key>`, or by key; the text's version and language; who gave and withdrew it), **Privacy** (export the account's data or delete it after asking, with the product's days; cancel a held deletion from its banner; download a ready export, an audited read) and **Messages** (the delivery log: each kind by its name, the recipient, the channel and what happened; a queued message is "Waiting to send"). People show by name, never by ID ("No longer here" once gone).
- **Not built yet:** a member's sign-in method; recent live sessions.
- **Safe actions (v0.6):** resend the email check, pause and resume a profile, remove a device. Each asks first in the console, saying what changes and how to undo it (removing a device with v0.5's words), and is an audited write; through a machine door it waits in Approvals ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#authorization-in-code)). Products add their own (a tutoring app: move grade). Hold and export lengths are product policy ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md)).

### Inbox (v0.2; v0.6; v0.7)

One queue for everything that needs a person ([AUTOMATION.md](AUTOMATION.md)). Each item has a subject, priority, assignee and status; a due date comes with the items that have legal deadlines (v0.7). The list shows open or resolved items, filtered by kind. Assign and unassign ask first, like every write.

| View | What it holds and does | Release |
|---|---|---|
| **Reviews** | Content sets. The **set review** shows each item's draft beside what is live (the kind's `Render`, or JSON), and from v0.4 the QA report (summary and cost; per item passed, regenerated or flagged, with why each try failed; one item sent back with a note regenerates while the set waits). The reviewer opens any item, previews it in the real app, removes items or sends the set back with a note, and **approves the set** (the confirm says what goes live and that rolling the set back undoes it). A published set can be rolled back from here. | v0.2 (sets); v0.4 (QA report) |
| **Safety** | Flags: open ones highest severity and oldest first, decided ones newest first. A flag's page (audited read) shows the product's panel, who has it, and the decision (Resolved or Not a concern) with a required note, asked first. Paging for the product's severities. | v0.6 |
| **Alerts** | Operations alerts (`kind: 'alert'`), each closing by itself when the problem is over. The first: an AI purpose reaching its daily cost cap, one per purpose and day ([AI_GATEWAY.md](AI_GATEWAY.md)); it names the purpose and day, and opens that purpose in AI › Profiles. | v0.6 |
| **Support** | "Report a problem" reports, open ones oldest first, each with where its reply stands (being drafted, a waiting draft that opens in Approvals, sent, or none); a report's page (audited read) shows what the person wrote; where no draft waits it says why (drafting off, reports kept from AI, a draft rejected, or left to a person) and the Owner writes the reply there, in the report's language, asked first: it is emailed and the report closes as replied (`reporter_unreachable` when nobody is left to email); or closes it without a reply with a note, asked first (v0.6). Email conversations tied to accounts: thread, internal notes, saved replies, linked account; privacy requests with their legal deadline and checklist (v0.7). | v0.6; v0.7 |

**A product's own kinds** (e.g. a tutoring app's `evidence_review`) open on a plain page: the item's facts, the product's `Panel` for the kind (`inboxKinds`) under them when it gives one, then the detail its module wrote. The panel acts through the product's routes, which close the item with `resolveByRef`; a `useAction(api, route)` that succeeds re-reads the item, so the page shows it closed.

"Report a problem" from the apps lands in Safety or Support, as the product sets. In the app it is a sheet over the current screen: Settings offers it, and a product opens it from any screen with `useReportProblem()` from `@buffcore/app-shell` (optionally naming what it is about, `open('session:<id>')`).

**Names, not IDs.** The lists name operators, API keys and profiles from their own lists; they never open an account, so a member who reported or an account a flag is about shows as ""An account" or "A member" there. A flag's or a report's page, already an audited read, opens the account to name its holder and the member who wrote (recorded too). A product names its flag types, report categories and draft fields in its catalogs as `admin.inbox.flagTypes.<type>`, `admin.inbox.categories.<key>` and `admin.inbox.fields.<key>`; a key shows as it is otherwise.

### Content (v0.2; v0.4)

From the `content` module ([CONTENT_PIPELINE.md](CONTENT_PIPELINE.md)). The product registers item kinds, sets, checks and the roles that may use these screens.

- **Items and sets** (v0.2), for the Owner. **Items** lists every item in every language by kind, language and key, marking outdated translations. An item shows its draft (else what is live), its other languages and its history with each version's set; "Compare versions" puts two side by side, "Edit draft" edits the JSON (or the kind's `Edit`), and "Add a language" starts a translation from what is live. **Sets** lists sets by state and kind; "New set" starts one, and a set takes drafts that are in no set yet ("Add drafts"), is submitted for review (approval happens in the Inbox's set review) and, while its versions are still the live ones, rolls back. Every write asks first and is audited by the server. The address keeps the filters and the open record (`?item=`, `&view=edit`, `&view=compare&start=&end=`; `?set=`), so a product screen can link to them.
- **Runs** (v0.4, with `generation`): start a run (its kind, the new set it writes into, its input as JSON) with a cost estimate; each run's status, cost and the drafts it wrote, with code checks, tries and AI QA per item; cancel while it works. Starting and cancelling ask first. A working run is read again every few seconds; `?run=<id>` opens one. A translation run shows here like any run; v0.4 starts one from its route (`POST /v1/admin/generation/sets/:setId/translate`), with no button in the console yet.
- **Provenance** (v0.4, with `generation`): one click ("Where it came from") from an item's shown version to its run, profile versions and models, checks and QA result, hand edits and approver.
- **Translations** (v0.6): coverage per language for the apps' strings and for content (missing and outdated variants); AI drafts missing strings into a draft catalog (`ape i18n translate`), and draft catalogs and translated content go to review as sets; the glossary per language. The screen lists each language against the source; one language (`?language=es`) lists its missing strings (the English text when the console has the string's catalog, else only the key) and its content missing or out of date, each opening its item. Legal texts are translated by a qualified human, never AI alone ([LOCALIZATION.md](LOCALIZATION.md)).

Approval happens in the inbox's set review.

### AI (v0.3; v0.4)

From the `ai` module ([AI_GATEWAY.md](AI_GATEWAY.md)).

- **Profiles** (v0.4, `/ai/profiles`, Owner): each purpose's class, kind, published version and history (`?purpose=`). Draft a new version (`&step=draft`: one to three candidate models, how one is chosen, instructions, limits; each edit is saved after a short pause, and only with every limit in range), run a **replay comparison** (`&step=replay`: answers side by side with check results, cost and time, read again while it runs; a side that never answered says so), publish, roll back; publish and roll back ask first. Who published or compared shows by name, never by operator ID. A model whose provider the class doesn't clear shows disabled, with the reason.
  - **Routes** (`@buffcore/contracts/ai`, under `/v1/admin/ai/profiles`): `GET` (`{ items: PurposeRow[] }`; a purpose that hasn't run yet has its starting profile saved as version 1, as its first call would), `GET /:purpose` (`ProfileHistory`: the draft, then each version by when it was last published), `GET` and `PUT /:purpose/draft` (`ProfileDraftPage`: the draft beside the published version, its `changes` and `replay` summary, the model `catalog` with prices, measured p50 and per-call cost for this purpose and each model's `problem`, and the `instructionVersions` in code; `PUT` takes a `ProfileSpec`), `DELETE /:purpose/draft`, `POST` and `GET /:purpose/draft/replay` (`ReplayComparison`), `POST /:purpose/publish` and `POST /:purpose/roll-back` (`{ version }`, the version published before the current one), both answering `ProfileHistory`. A version's `by` is an operator ID (null when the product's code published it). Writes are audited with who; publish and roll back are `alwaysHuman`. Refusals: `profile_refused` (with `problems`), `replay_needed`, `draft_unchanged`, `replay_no_cases`, `roll_back_stale`.
- **Calls** (built in v0.3 at `/ai/calls`, Owner): every call, newest first, filtered by purpose, result and `ref` (any reference the product attached, e.g. a session ID; the filters stay in the address), with totals for the filters (calls, cost, tokens, p50 and p95 time); a call with steps (streamed, with tools, an agent run) is marked as streamed. `?call=` opens one: why it ended as it did and what answered instead, input, its steps and tool calls, output, its facts, the checks the product noted on it ([AI_GATEWAY.md](AI_GATEWAY.md#streamed-calls)) and the other calls of its request. Opening a call whose class is `personal` is an audited read, and the page shows the audit line. Products show a call in their own screens with `CallDetail` (`callId`, `onBack`). Later: filters by profile version, provider, model and time. Payloads disappear after their retention; the row stays.
  - **Routes** (`@buffcore/contracts/ai`): `GET /v1/admin/ai/calls` (`AiCallRow` pages; `purpose`, `status`, `ref`), `GET /v1/admin/ai/calls/totals` (`CallTotals`, the same filters) and `GET /v1/admin/ai/calls/:callId` (`{ call: AiCallDetail, sameRequest, audited }`).
- **Usage and costs** (v0.4, `/ai/usage`, Owner): spend today and this month; the last 30 days by day; this month by purpose, class, provider and model (`?by=`), each with calls, cost, tokens and its share; each purpose's daily cap beside today's spend. The route answers any period (30 days by default): the screen reads the last 30 days, the days since the 1st and today. Per session and per active user wait for AI cost per customer (v0.8). A cap reached opens an alert in Inbox › Alerts. Drill-downs go to IDs, never names.
  - **Route** (`@buffcore/contracts/ai`): `GET /v1/admin/ai/usage?days=30` (`days` 1–90) answers `AiUsage`: `today` and `thisMonth`, then `byDay` (every day of the period, oldest first, zeros included), `byPurpose` (with the purpose's class now), `byClass`, `byProvider` and `byModel` (biggest spend first), and `caps` (each purpose with a daily cap: `capMicroUsd`, `spentTodayMicroUsd`). Each total is `UsageTotals`: `calls`, `costMicroUsd`, `tokensIn`, `tokensOut`. Every logged call counts, as in Calls; a call that never reached a provider (switched off, capped, refused) is a call at no cost. A day is the one the daily cap counts; a purpose no module declares any more is class `''`.

### Analytics (v0.6; v0.8)

From the `analytics` module ([EVENTS_ANALYTICS.md](EVENTS_ANALYTICS.md)): a few fixed counts at v0.6 (people active, live sessions, use by language; AI cost is AI › Usage and costs, linked from the screen when `ai` is on); funnel, retention, revenue and churn, and AI cost per customer at v0.8. Products add dashboards (a tutoring app: learning outcomes).

### Automation (v0.6; v0.7)

From the `automation` module ([AUTOMATION.md](AUTOMATION.md)).

- **Approvals** (E5, in place of Inbox › AI drafts): for an Owner and a rule's approvers (`GET /v1/me`'s `operator.approves`: a rule in force names one of their roles), the calls an action's rule held for a person that they decide (`GET /v1/admin/automation/drafts`: an Owner every one, another operator those whose approvers name one of their roles; opening another is refused), waiting oldest first or decided newest first, each with who asked by name and through which door (the app, the console, an API key, an AI assistant for its person, an AI agent) and why it waits (the rule that held it, in words). Opening one (`?item=<id>`; an audited read when its action carries a sensitive kind) shows what it does, its input and who may approve; Edit (when its rule lets the approver edit the body's text), Approve or Decline, each asked first, through the rules package's `approve_call` and `reject_call`. Approved, it runs once as the person who asked, and the audit log names the approver beside them; a requester gone meanwhile (key revoked or expired, operator removed, member deleted) is refused (`409 requester_gone`) and the call stays open to decline.
  - **Evidence and reason (E14):** `createAdmin({ approvalEvidence })` accepts components keyed by an existing action key. The matching panel follows the effect summary and receives `ApprovalEvidenceProps` (`id`, `actionKey`, authorized displayed `fields`). It uses `useAdmin().api` for the product's routes and owns loading and error states; it grants no approval rights. No matching panel adds no space. There is no extension registry or generated loader.
  - **Reason** is optional for approve and decline. The drawer controls `decisionNote` separately from edited action input. Authorized opened history shows it as plain text beside who decided and when; list rows do not carry it. Storage, limits and failure restoration are in [AUTOMATION.md](AUTOMATION.md#rules-and-approvals-as-built-f24).

- **Rules** (E5, in place of Dials): every action and its rules in words, first match first (`GET /v1/admin/rules`), its package's defaults or the Owner's own and who changed them by name. Edit opens a sheet: who a rule is about, its conditions on the action's input fields (`fields` in the row), and whether the call runs, waits for a person (who may approve, may they edit) or is refused; an always-human action never offers "runs at once" to machines or agents. Saving, or going back to the package's defaults, asks first with the rules in order (`PUT /v1/admin/rules/:action`). The dials' routes stay for v0.6's clients.
- **Playbooks** (v0.6): the product's playbooks (`GET /v1/admin/playbooks`) by title and area (also its MCP prompt's name), each read in full at `?playbook=<area>` (`/:area`), read-only. The Markdown shows as text (headings, lists, bold), never as HTML, so nothing in a file can run. Edited and versioned here from v0.7.

### Operations (v0.1; v0.3; v0.6)

- **Errors** (v0.1): error groups by last seen (title, where, count, people affected, releases), a group's occurrences with the scrubbed stack and request ID, resolve and ignore.

- **Failed jobs** (E5): the dead-letter list (`GET /v1/admin/ops/jobs`, as `ape jobs` shows it): jobs that failed after their retries, the latest first, with their scrubbed error, how many times they ran and the day they are dropped (30 days after the last try). Run again or Drop, each asked first (`POST …/:jobId/retry`, `…/drop`). Not offered to machines.
- **Kill switches** (v0.3): every switch and whether it is off; while off, its work stops and its fallback answers. Switching one asks first. "Last change" names the operator, or says they're no longer one; never an ID. While any switch is off, a banner over every Owner screen names it, with a way to Kill switches.
  - **Which switches:** one per AI purpose, keyed by the purpose (`notes.title`; off, `ai.run` answers `killed` with the fallback, [AI_GATEWAY.md](AI_GATEWAY.md#limits-and-kill-switches)), plus the ones a module names in its manifest's `switches` ([MODULES.md](MODULES.md#the-manifest)), e.g. a tutoring app's `speech` for its speech service (→ device voice or Quiet mode). A tutoring app's AI tutor is its purpose `tutor.turn` (→ authored lines only). No switch per provider: switch the purposes.
  - **Routes** (`@buffcore/contracts/ops`): `GET /v1/admin/ops/switches` lists them (`SwitchRow`: key, kind, description, off, who changed it last and when; the banner reads the same list). `POST /v1/admin/ops/switches/:switch/off` and `/on` are always-human Owner actions, audited as "switch notes.title" with who and when.
  - **In code:** work checks `isOff(ctx, key)` from `@buffcore/modules/ops`, which reads `ops_switches` through a cache of 5 seconds, so a change reaches every API instance within seconds. An undeclared key throws.
- **Flags** (when a product needs them): feature flags, on or off.
- **Maintenance** (v0.6): the kill switch `apps`, switched off with an optional "back by" time (`?backBy=` on the switch-off route). While it is off, member, device and profile requests answer 503 `maintenance` with a fixed notice in the reader's language and the time (in UTC; `details.backBy` for the app to show in its own zone); live sessions can't start. The admin console (operators), sign-in and password reset (`/v1/auth/*`), health, webhooks and the public `GET /v1/maintenance` (`{ maintenance, backBy }`, which the apps check) keep working, and the console shows its switch banner. The app asks nothing while the apps are on: the first call that meets the 503 puts its notice in place of the app, and only while the notice shows does it ask `GET /v1/maintenance`, every 30 seconds and on Try again, coming back when the apps are on. Switching back on reaches every API instance within 5 seconds. In the console, switching `apps` off asks with a choice of "back by" (none, or 30 minutes to 8 hours from when the Owner says yes), and its row shows the notice's time while off.
- **Status** (v0.6): API, worker, the product's declared processes, database, AI providers, email, push; plus backup and restore-test results; plus the lines modules and extensions add (v0.7.3). Honest by rule: what nothing tells us is Unknown, never green.
  - **Processes** beat every 15 s into Redis (`startServer` beats as `api`, or as the `name` a side service passes; `startWorker` as `worker`): Healthy under 45 s old, Down after that or once stopped, Unknown when never seen. The list is `api` and the product's Node `processes`; a container doesn't beat (Docker checks its health in `ape dev` and each deploy), so it isn't listed.
  - **The database and Redis** are Healthy when they answer, else Down.
  - **AI providers** (each a published profile names or a recent call used), **email and push** read the last 15 minutes of `ai_calls` and the delivery log: nothing is Unknown, 20% failed is Degraded, all failed is Down. Calls that never reached a model (switched off, capped, refused) don't count, nor messages failed for want of a service. A channel with no service on is Off; with nothing sent, a failed last test is Down.
  - **Backups** read `ops_backups`: a line for the last backup and one for the last restore test ([ARCHITECTURE.md](ARCHITECTURE.md#environments-and-deployment)). None run is Unknown; a failed last run is Down, with its reason (e.g. `wrong_key`, `counts_differ`) and when the last one worked; one that worked but is late (a backup after 48 hours, a restore test after 8 days) is Degraded.
  - **A module's or an extension's lines** (v0.7.3, BuffApe's request): it adds checks to ops' registry, `contributes: [statusChecks.add({ 'payments.events': { name: 'payments.status.events', check, screen: '/ext/payments' } })]` (`@buffcore/modules/ops`), each keyed under its own key (an extension's must be). `name` is a string in its catalog; `check(ctx)` answers `{ state, value?, lastSeenAt? }` (`CheckResult`): a state of the five, the one value that matters formatted in the reader's language (`ctx.t`, `Intl`), and when it last heard from what it watches (null: never). Every check runs on read, in parallel, on its own entity manager, an extension's as the extension (`outbound(ctx)` reaches only its granted hosts). **One line per item** (next v0.7.x, BuffApe's request): for things that come and go at run time (machines, devices, connected services), `check(ctx)` may answer a list of `CheckItem`s, `{ key, name, state, value?, lastSeenAt?, screen? }`. Each is a line keyed `<check key>.<item key>` (item keys unique within the check), its `name` shown as given (data, not a catalog key), its `screen` else the check's. Items come worst first, then by name; the item key `more` is reserved (an item keyed so makes the answer out of shape); past `ITEMS_SHOWN` (50) the worst 50 show, then one line `<check key>.more`, "and N more", with the worst state among the rest. An empty list is one Off line under the check's own name. An item a check stops answering drops its line, and an incident it opened stays open until that line returns healthy. A check that throws (logged once until it answers again, by its key and the error's name, never its message), answers out of shape (duplicate item keys included) or takes over 2 seconds is one Unknown line under its own name. Lines come by module (named by its string `<key>.name`, else its key), the module with the worst line first and its worst line first: down, degraded, unknown, healthy, off. `@buffcore/payments` adds "Stripe events": when the worker last read Stripe's events (healthy within 5 minutes, then down; unknown before the first read; down with a live key refused here; off while payments are off), the mode as its value.
  - **Route** (`@buffcore/contracts/ops`): `GET /v1/admin/ops/status` (`OpsStatus`: processes, stores, ai, channels, backups, modules), Owner only, offered to machines (`ops_get_status`). In code, `opsStatus(ctx)` from `@buffcore/modules/ops`: the route, the MCP tool and the screen read it, and a job calls it with `{ app }` (modules' lines then in the product's first language).
  - **The screen** shows what the route answers, nothing more: first what to look at (anything Down, then Degraded or Unknown, the backups and modules' lines included, a module's line named "Module: line"; "everything checked is healthy" only when it all is), then each module's lines (a line's name opens the screen it gives), then a row per process, store, provider and channel (a channel named by its services that are on). A line shows its age when the checks ran ("Last heard 4 seconds ago", `Intl.RelativeTimeFormat` in the reader's language), never the clock time; the time of the check is at the top. Names come from the catalogs (`admin.ops.status.process.<name>`, `admin.ops.status.provider.<key>`, `admin.services.names.<key>`; a product adds its own), else as the server gives them. "Check again" asks again.

### Admin (v0.1)

- **Operators and roles:** operators, their roles, 2FA status, last active, active sessions, sign out. Owner only.
- **Invite codes:** create a sign-up code (shown once) with its uses and expiry. Owner only.
- **API keys** (v0.6): a tab per door that is on (`?tab=`): **API keys** with `api-keys` (each by name and prefix, whose it is by name with the roles it carries, whether it works now and why not, when it stops and was last used), **Gateway keys** with `ai-gateway` too (the same, with this month's spend from `GET /v1/admin/gateway/spend`) and **MCP clients** with `mcp-server` (each by name and client ID, where it returns people, who registered it, how many people it acts for now). An operator shows by name, or "No longer an operator"; never an ID. Making a key or registering a client fills a sheet, then asks first (cancelling returns to the sheet); revoking asks first. A new key or client secret is shown once, with Copy: it lives only in the screen's state (never the query cache, never logged) and is gone after "I've copied it". Owner only ([CONNECT.md](CONNECT.md)).
- **The OAuth consent page** (v0.6, with `mcp-server`): `<admin>/oauth/consent`, where the sign-in library sends a person with its signed request. After sign-in and two-step sign-in (outside the console's rail), it names the client (`GET /v1/auth/oauth2/public-client`), who is signed in with their roles, what the client can and can't do, and the host it returns to; Allow or Deny sends `POST /v1/auth/oauth2/consent { accept, oauth_query }` and goes to the URL the server answers. A sign-in too old to allow it (`NOT_AN_OPERATOR`) is told to sign in again; a link without a signed request or naming no known client says it doesn't work. Anyone not an operator sees the console's "not an operator" page.
- **Audit log:** filter by actor (operator, agent, client, system), action, object, screen and time.
- **Services** (v0.5): the providers modules register in their manifest's `services` (email, push, and sign-in: Apple and Google, E2), by channel, each with its status, fields, Turn on or off (asks first) and Test. Owner only; never offered to machines.
  - **Honest status,** from on and the last test: off; on, not tested yet; on, test passed (when); on, test failed (when, with the provider's reason). Changing a field clears the last test, and a test's result is kept only for the fields it tested. A test runs on or off, so credentials can be checked before turning a service on. A secret shows only as set, and a new value replaces it (an emptied secret input saves nothing). A field the service makes itself says so and never blocks turning on. A service that needs another on first (`needs`: Google needs Apple) says to turn that one on first, and can't be turned on until it is (`service_needs`); the one it needs can't be turned off while it is on (`service_needed`). With no sign-in service on, people sign in with their email, and nothing fails. Email sends through one service at a time (`ONE_SERVICE_CHANNELS` in `@buffcore/server`): while one is on, another's page says to turn that one off first and can't turn it on (`channel_taken`, naming the one on). A service may refuse settings it can't use in this environment (`refuse`: SMTP with no security in production), with a reason that names the field and never a value: turning it on, testing it and saving it while it's on answer `service_refused` with that sentence, and a send fails with it. A field with `choices` is a select (SMTP's security), each choice labelled `<label>.<value>`; a service's `note` is one line under its name (SMTP reports no deliveries or bounces). "Last change" names the operator, or says they're no longer one; never an ID. In production, a channel with none on says its messages fail. The address keeps the open service (`/admin/services?service=resend`).
  - **Routes** (`@buffcore/contracts/services`): `GET /v1/admin/services` lists them (`ServiceRow`: key, channel, label, on, lastTest, fields with their `choices`, `needs`, `note`, who changed it last and when; and `noneOn`: what a channel with none on does here). Labels are translation keys in the admin catalog: `admin.services.names.<service>` and `admin.services.fields.<service>.<field>`. `PATCH /v1/admin/services/:service` sets fields (an empty value clears one); `POST …/:service/on`, `/off` and `/test`. A service turns on only with every field it needs (`service_incomplete` names the fields), except fields marked `generated` (web push's keys), which its `generate` makes the first time it is turned on or tested, never replacing a value. Each change is audited as "service resend", without values.
  - **A service with several channels** (designed 2026-11-01; built with the first provider that needs it). A provider that sends more than one channel behind one key declares its channels as a list; its fields are set and tested once. A channel that sends through one service at a time (email) picks its service among those on that send it, the pick stored per channel; turning the picked one off leaves the channel with none until another is picked. Push stays one service per platform.
  - **In code:** a module reads a service's fields with `serviceConfig(ctx, key)` from `@buffcore/modules/ops`: the fields while it's on, null while it's off, through a cache of 5 seconds like kill switches. An undeclared key throws.
- **Environment:** which environment this is, and its configuration (no secrets), including where email goes: the email service that's on, or the test outbox, files in development, nowhere in production.

### Launch screens (v0.7–v0.8)

- **Revenue** (v0.7): plans, subscriptions and failed payments, read from and acted on through Stripe (refund within limits, pause, cancel). The console never edits a subscription record. Products set plans and prices.
- **Site** (v0.8): marketing pages, pricing and blog posts from Markdown, with sign-up sources.
- **Help** (v0.8): help-center articles and the staff handbook from Markdown, and searches that found nothing.
- **Admin › Connections** (v0.7): connect another BuffCore app: register each other as OAuth clients, choose the actions and resources allowed, subscribe to each other's webhooks. Owner only.
- **Admin › Webhooks** (v0.7): outgoing endpoints with the event names they receive, the signing secret, and a delivery log with retries.

### Scale screens

- **Organizations:** list, organization detail (contract, seats, contacts, data agreement), roster import, branding and white-label.
- **Messaging:** one timeline per account, segments, broadcasts and campaigns.

## What a product supplies

| Product supplies | Example (a tutoring app) |
|---|---|
| Rail sections and screens | Learning: Curriculum, Learning Map, Learner model, Lesson Studio, Sessions |
| Labels for core terms | Households, learners, Safety |
| Roles | Curriculum, Support, Analyst |
| Tabs on People | Learner tabs: learning map, evidence timeline |
| Names for its consent methods and services | `admin.consent.method.<key>` (a card check); `admin.services.names.<service>` and `admin.services.fields.<service>.<field>` for a service it registers |
| Overview panels | Learning |
| Inbox kinds and flag types | Distress, harm, personal info shared |
| Content kinds and sets | Lessons, map, curriculum layers; sets per subject and grade |
| Kill switches with fallbacks | AI tutor → authored only; detours → core path |
| Supported languages and glossaries | Parent languages by stage; math vocabulary per language |

The console's Vite app adds one plugin: `adminConsole({ name })` from `@buffcore/admin-shell/vite` in `plugins` (the product template has it). It serves BuffCore's files at the console's root, in development and in the build, so a product copies none: Firebase's service worker (`/firebase-messaging-sw.js`) for pages on this device, and a web app manifest (`/manifest.webmanifest`, linked from the page) so the console added to a phone's home screen opens as an app; `name` is the name under its icon.

## Components

Generic components in `@buffcore/admin-shell`; the full list is in [THEMING_AND_UI.md](THEMING_AND_UI.md).

| Component | Renders | Release |
|---|---|---|
| AdminFrame, Rail, ConfirmDialog, EnvBadge, AuditLine, Page, Sheet | The shell | v0.1 |
| CommandBar | Find a person, a record ID or a screen | When needed |
| DataList | Sortable record lists; below 480 px of its own width each row stacks as a card (`narrow="scroll"` keeps the table, scrolling in its panel); tabs and sort headings wrap within targets sized with `control-lg`, and tabs support arrow, Home and End navigation | v0.1 |
| JsonView, TextArea, PreviewFrame | Any value as JSON (the default view of content); a labeled box for a note; the real app in a frame | v0.2 |
| Metrics, Meter, DayBars, SparkBars, Markdown | Numbers side by side; a share or a cap used; a value by day; a small run of bars under a number; a playbook's Markdown (headings, lists and bold, never HTML) | v0.4; v0.6 (SparkBars, Markdown) |
| StackBar, Funnel, Heatmap | The v0.8 dashboards | v0.8 |

**`PreviewFrame`** shows the product's web app (`createAdmin({ appUrl })`) in a phone or tablet frame, as the operator's own user with no account data. Its props, all optional: `setId` (show that set's drafts), `profileId` (a test profile), `path` (where in the app to open, such as `/settings`; the start by default) and `device` (`phone` or `tablet`; the operator can switch). It asks for a preview token and renews it every 13 minutes, reloading the app; the token's rules are in [CONTENT_PIPELINE.md](CONTENT_PIPELINE.md#preview-drafts-in-the-real-app). The app reads the set and test profile it shows from `useMe().preview`. Without `appUrl` it says so.

**`Page`'s `margin`** is a second column at the inline end, beside the content and its action bar (set review puts the preview there).

**Version history and compare** belong to Content › Items, not to shared components: compare shows two versions side by side (each through the kind's `Render`), not a diff.

Components only one product needs stay in that product (a tutoring app: GraphView, EvidenceTimeline, TraceTurn).

## Open design questions

Found while designing a product's admin on this shell. Decide before the release that builds the screen.

1. **Writes without confirm dialogs** (e.g. "Not a concern", Send reply, "Confirm and start" a paid run). Decide which need one; all operator writes are audited regardless. (Assigning an inbox item asks first: see [Inbox](#inbox-v02-v06-v07).)
2. **Missing audit lines** on organization detail and support conversations, which show personal data.
3. **An audit sample shows a first name**, against "no personal details beyond the object reference".
4. **Shared queries for counts.** Overview and Content must read the same query for items waiting. (The Overview reads the inbox list itself, open items by kind.)
