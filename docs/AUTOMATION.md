# Automating the business

How BuffCore lets AI run the day-to-day work of a business while people keep the decisions that matter. Two modules deliver it: `inbox` (v0.2, growing through v0.7) and `automation` (v0.6 and v0.7).

**The idea:** every business task becomes a function, a playbook and a dial. AI does the task, the playbook says how, the dial says how much it may do alone, one inbox catches the rest, and the log shows when a dial can go up.

## The five pieces

The studio's development levels are separate from business automation dials. The studio delegates
only pre-production loop choices to Autopilot. A plan approval is a person's at every level, except that Autopilot may approve a prototype
version through a fresh approver turn (an AI approval, [WORKBENCH.md](WORKBENCH.md));
release, money and production actions still wait for a person. The behavior and recorded choices
are in [WORKBENCH.md](WORKBENCH.md).

### 1. Actions

- **One function per business action:** refund a payment, resend an invite, publish a set, reply to a parent.
- **Four doors, one function.** The admin button, the API, an MCP tool and an AI agent call the same function, so the same permission check, rules, limits and audit apply to all four ([CONNECT.md](CONNECT.md)). Each action has one key, `<package>.<name>`, at every door.
- **An MCP call is an AI acting for the signed-in operator** (v0.6), within that operator's role. The action's rules decide whether it runs, waits for a person (as a draft to edit, or to approve as it is) or is refused ([rules and approvals](#rules-and-approvals-as-built-f24)). An `alwaysHuman` action never runs at once for a machine or an agent: it always waits for a person, who approves it in the inbox (a high-risk one waits as a Draft, which they may edit). A person approves inbox items only in the admin console; no API or MCP call can approve one ([CONNECT.md](CONNECT.md)).
- **Declared in the manifest.** An action is a route marked `action`, with `risk: 'low' | 'high'` and, where needed, `alwaysHuman` ([MODULES.md](MODULES.md)).

### 2. Playbooks

- **Plain-language Markdown rules** per business area: support, content, billing, marketing, operations. Example: "Refund up to one month without asking if the family asks within 14 days."
- **Agents follow them;** people read the same file. The app's MCP server also serves them as MCP prompts (v0.6), so an operator's AI assistant follows the same rules.
- **Beta:** files in the product's repository, changed by pull request. **Launch:** edited in the admin console (Automation › Playbooks), with versions, history and roll back like any content item ([CONTENT_PIPELINE.md](CONTENT_PIPELINE.md)).
- **The files:** one Markdown file per area in the product's `playbooks/` folder (`automation: { playbooksDir }`, from the API's folder), named for the area in lower case: `support.md` is the area `support`. The first `# ` heading is the title. Files are read once at start, so a change shows after a restart; a missing folder is an empty list, and anything that isn't a plain file named like an area (a folder, a link, `Support.md`) is skipped.
- **Reading them:** `playbook(ctx, area)` (from `@buffcore/modules/automation`) gives an agent or an AI purpose one playbook; `GET /v1/admin/playbooks` and `GET /v1/admin/playbooks/:area` list and read them for the Owner and, offered to machines (`mcp: true`, nothing sensitive), for API keys and MCP. An area that is not a file's name, such as a path, is refused.

### 3. One inbox

Everything that needs a person lands in one queue:

| View (item kind) | Holds | From |
|---|---|---|
| Reviews (`set_review`) | Content sets waiting for approval | v0.2 |
| Support (`report`) | "Report a problem" reports; conversations | v0.6; v0.7 |
| Safety (`flag`) | Safety and moderation flags, with severity and paging | v0.6 |
| AI drafts (`ai_draft`) | What an agent, an API key or an MCP client asked to do, waiting at Draft or Ask first | v0.6 |
| Alerts (`alert`) | Operations | v0.6 |

- **Each item** has a subject, priority, assignee, status and, when the law sets one, a due date (e.g. a privacy request).
- **Paging:** high-severity flags (the product's `pageAt`) page every Owner by email and push, and once more after 15 minutes if nobody touched them ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#safety-flags)).
- **Moderation is not a module.** Flags come from product rules and an AI classification purpose (e.g. a tutoring app's `safety.classify`).

### 4. Autonomy dials

One setting per action:

| Dial | What the AI does |
|---|---|
| Off | Nothing; people do the task |
| Draft | Prepares the work; a person finishes and sends it |
| Ask first | Proposes the exact action; a person approves with one click, and it runs |
| Act and report | Does it, then lists it in the inbox for a person to review or undo |
| Act | Does it; it shows in the log and the weekly summary |

- **v0.6 builds Off, Draft and Ask first.** Act and report comes at Launch, with dial suggestions from the log, and Act at Scale.
- **The default follows risk:** high-risk actions start at Draft, low-risk ones at Ask first.
- **`alwaysHuman` actions** can't go past Ask first.
- **Only a person changes a dial,** in Automation › Dials. Every change is audited.
- **A dial is a rule** (F2.4): the action's rule for machines and agents on every input. Rules say more than dials (a condition on the input, people too, who approves); the rules editor waits for its prototype, and until then an Owner sets rules through `PUT /v1/admin/rules/:action` ([below](#rules-and-approvals-as-built-f24)).

### 5. Proof from the log

- **Every approval, edit, rejection and undo** is already in the audit log.
- **Suggestions (Launch, v0.7):** when an action is approved unchanged, say, 95 times in its last 100, the console suggests raising its dial. When rejections or undos rise, it suggests lowering it. A person decides.
- **New models:** when one arrives, replay recent cases before switching ([AI_GATEWAY.md](AI_GATEWAY.md)).

## Business agents

An agent run is a **purpose + profile + playbook + allowed actions.** The allowed actions are filtered by the dials and by the purpose's class: an agent never gets an action whose data its class may not receive.

| Agent | Does | A tutoring app purpose |
|---|---|---|
| Support replies | Drafts or sends answers from the support playbook and the help center | `support.draft_reply`, a call in v0.6 ([below](#drafted-replies-and-the-weekly-summary-as-built-v06)). A tutoring app's class doesn't receive a child's words, so its reports wait for a person |
| Content QA | Reviews each generated item during a generation run and flags what fails; a person approves the set (v0.4) | `content.qa` |
| Marketing drafts | Drafts posts, emails and pages under brand rules | `marketing.draft` |
| Operations investigator (Launch) | Reads alerts, logs and recent deploys; names a likely cause. Until then alerts are plain inbox items | — |
| Weekly business summary | Reads dashboards, the inbox, AI costs and dial suggestions; writes one page for the owner | `ops.weekly_summary`, a call in v0.6 ([below](#drafted-replies-and-the-weekly-summary-as-built-v06)) |

- **Where they run:** in a job on the worker (`ai.agent()`, [AI_GATEWAY.md](AI_GATEWAY.md#agents-and-calls-with-tools)). Content QA is the first agent built. Its code names its actions ([below](#dials-and-ai-drafts-as-built-v06)); there is no allowlist of actions to configure.
- **Logged:** every run is a row in `ai_calls`, with its steps and tool calls. Every action it asks for is audited with the agent (its purpose) as the actor.
- **Limited:** each purpose has a kill switch and a daily cost cap ([AI_GATEWAY.md](AI_GATEWAY.md)).

## How the dials move

| Area | Beta | Launch | Scale |
|---|---|---|---|
| Support replies to customers | Draft | Act and report on common questions | Act; people take escalations |
| Content | AI generates and QAs; a person approves sets | Same | Same |
| Marketing content | Draft | Ask first | Act within brand rules and budget |
| Lifecycle messages | Fixed templates | AI personalizes inside templates | AI proposes and tests new sequences |
| Billing | Rules only, no AI | Refunds within playbook limits | Retention offers, dispute replies |
| Operations | Plain alerts in the inbox | Alerts with a likely cause (the operations investigator); automatic rollback when a deploy fails its checks | AI investigates and proposes a fix |
| Engineering | Agents build from approved plans | Same, plus BuffCore upgrades | Small fixes shipped after tests and approval |
| Insight | Weekly business summary | Answers questions | Spots changes, proposes experiments |
| Child safety, consent, privacy sign-off, deleting data, large refunds, security | People, always | People, always | People, always |

## Always human

These actions are marked `alwaysHuman` in BuffCore. Their dial stops at Ask first:

- Child safety.
- Consent.
- Privacy-request sign-off.
- Deleting data.
- Refunds above the playbook limit.
- Security and access changes.
- Publishing content to end users, approved by set ([CONTENT_PIPELINE.md](CONTENT_PIPELINE.md)).
- Publishing or rolling back an AI purpose's profile, which changes what runs it ([AI_GATEWAY.md](AI_GATEWAY.md#switching-a-purpose)).

A product adds its own actions to the list in its manifest.

Sending people's data to a new extension destination also always needs a person: no agent choice, flag or CI run approves it ([EXTENSIONS.md](EXTENSIONS.md#writing-and-installing-one-as-built-f26)).

## The owner's job at Scale

AI runs the day-to-day. People handle exceptions, safety, relationships and taste. The owner:

- **sets goals;**
- **writes playbooks and limits;**
- **clears the inbox;**
- **reads the weekly summary.**

## As AI gets more capable

- **Swap models, don't rewrite.** Profiles are settings, tested by replay comparison.
- **Delete scaffolding.** With each model generation, remove extra prompt steps and workaround checks. Better AI should make BuffCore smaller. (Code still decides correctness where a product says so.)
- **Turn dials, not code.** More autonomy where the log proves it.
- **Plain text wins.** Playbooks, docs and plans are Markdown.
- **What doesn't change:** a product's hard rules. (Example: a tutoring app's code decides correctness, audio stays ours, and people decide on child safety.)

## How it is built

One small module on parts BuffCore already has:

| Piece | Built from |
|---|---|
| Actions | Routes marked `action` in the manifest; one handler serves the button, the API, MCP and agents |
| Rule step | The one pipeline in `@buffcore/server` asks the `rules` package about every call to an action, through every door, after access and before the handler ([CONNECT.md](CONNECT.md#one-action-four-doors)). Run, wait for a person (an inbox item), or refuse. |
| Rules | The `rules` table: an Owner's rules by action, replacing its packages' defaults; a dial is one of them |
| Playbooks | Markdown files (Beta); content items with versions (Launch) |
| Inbox | One `inbox_items` table, with views per area |
| Agents | The `ai` module's profiles and agent runs ([AI_GATEWAY.md](AI_GATEWAY.md)) |
| Proof | A query over the drafts' resolutions; each approval and rejection is also in the audit log |
| Weekly summary | A scheduled job: code gathers the week, one call writes the page, emailed to the Owners and shown on the Overview |

### Rules and approvals as built (F2.4)

The `rules` package is core: every product composes it.

Rules count a delegated flow's actions as `machines` even though its audit names the member. An `ask_first` stop holds the step for the person to perform at the usual door. See the trust boundary and handler obligations in [The supported seam](EXTENSIONS.md#the-supported-seam).

- **A rule** is data a person reads: `{ action, who?, when?, do, approvers?, edit? }`. `who` lists `people` (members and operators, in the app or the console), `machines` (API keys, MCP clients, and an actor kind a package adds unless its package says it is a person, [IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#actors)) and `agents`; none means everyone. `when` lists conditions `[field, comparison, value]` on the input as the route checked it (`['body.amount', '>', 100]`; `=`, `!=`, `>`, `>=`, `<`, `<=`; numbers with numbers, text with text; a missing field never matches), all of which must hold. `do` is `run`, `approve` (wait for one of `approvers`, roles, the Owner by default and always; `edit: true` lets the approver change the body first, a draft) or `refuse` (`403 rule_refused`).
- **An action's rules** are a list, and the first that matches a call decides. A package gives defaults: `contributes: [defaultRules.add({ action: 'bookings.book', when: [['body.party', '>', 8]], do: 'approve', approvers: ['staff'] })]` (from `@buffcore/modules/rules`; one package per action, checked at start). An Owner's rules for an action replace its defaults: `GET /v1/admin/rules` lists every action with its rules in force and its defaults; `PUT /v1/admin/rules/:action { rules }` sets them, `{ rules: null }` goes back to the defaults (Owner, always human, audited as `rules.set_rules`). The rules package's own actions and the legacy `automation.approve_draft` and `automation.reject_draft` take none (earlier saved rules are ignored), so nobody can lock rules or approvals away or hold a private reason. Approvals remains available to the roles recorded on an open hold until it closes, even when its old rule is no longer in force. Calls read the Owner's rules through a cache of 5 seconds (`RULES_CACHE_MS`), as Services' fields are read: an edit takes effect at once on the API instance that saved it, and within 5 seconds on the others.
- **With no rule that matches,** a person's call runs, as before F2.4, and a machine's or an agent's waits for an Owner (a high-risk one as a draft to edit). **People meet rules too**: an Owner's rule can hold a person's call. **An `alwaysHuman` action never runs for a machine or an agent:** a rule that says `run` makes it wait instead. (The contract's `then` is `do`, since a lint every product runs refuses an object with a `then` key.)
- **The rule step** runs after access and before the handler, for every call to an action at every door (HTTP, MCP and `runAction`); reads and non-action writes never meet it. A held call answers `202 { waiting: { itemId, displayId } }` (replayed as 202 for the same `Idempotency-Key`) and is audited as the caller's with `detail: { waiting }`; a refused one is `denied`. Without the `rules` package (a bare kernel), people run and machines are refused.
- **Approvals** are the rules package's service: `requestApproval(ctx, { action, input, approvers, edit })` opens an inbox item through the inbox's own service, as the action's rule does. It is kind `ai_draft` (v0.6's name), which Automation › Approvals lists; `detail.heldBy` keeps the rule that held it, for the screen to say why it waits. Its subject is the action's title; its ref is the action's first path parameter as the audit names it (`reportId` → `report:<id>`), else `action:<package>.<name>`, so closing everything about a thing closes its waiting calls too; an `accountId` or `profileId` parameter, else the account of who asked (a member's, or the one an added kind acts for) and the profile who asked (an added kind whose `subject` is `profile`), makes it the item's, so deleting that person deletes it; a machine's goes with its account only. Its `detail` holds the action, the input, the caller (by IDs), the caller's actor as they asked (`actor`: IDs, roles, the door), the approvers and `edit`.
- **Approving re-checks who asked**: an API key still live (`connect` answers the rules package's `requesterLive`), an operator still active, a member still signed up, an added kind still let in by its package (`requesterLive` again: `connect` for a machine key not revoked or expired with its account live, `devices` for a device's grant and a profile still on it; a kind nobody answers for is gone). One gone is refused (`409 requester_gone`) and the call stays open, for a person to decline.
- **A member's own AI client or key waits for that member** (the user door, [CONNECT.md](CONNECT.md#the-user-door-v07)): its call that waits by default (no rule held it, or always-human) has the reserved approver `requester`, needs no Automation screen, is an `own_ask` item the console's Approvals doesn't list, and the member approves or declines it in the app's notifications; a rule's own approvers stay as the rule says.
- **A call waits only where someone can approve it**: where a screen lists waiting calls, Automation › Approvals. So a call waits only when `automation` is composed (`APPROVALS_SCREEN`); without it, a call its rule would hold, a machine's, an agent's or a person's, is refused instead (`403 rule_refused`, `rules.errors.noApprover`: no one can approve it yet).
- **A person decides it** only in the console: an operator with an approver role (an Owner always), signed in with two steps, never through a key or MCP. `POST /v1/admin/approvals/:itemId/approve { body? }` runs the action once, through `runAction`, as the person who asked: their actor as they asked (an API key's roles, an MCP client's door, a member's account, an agent's purpose), so a member's own route still acts for the member's account, with `ctx.approval` set so its rule lets it through. Its audit row is theirs and names the approver beside them (`detail: { approval, approvedBy }`; the row's time is when). A body that differs (when `edit` allows) makes it `edited`. The item closes before the action runs, so two people can't both run it; if the action fails, it opens again and the error is the approver's. `POST …/reject` closes it, audited as `rules.reject_call`.

A person may give an optional `decisionNote` when approving or rejecting through either the rules or legacy automation routes. It is trimmed, blank means absent, and at most 1,000 trimmed characters are accepted, including on internal service calls; invalid notes raise `400 validation_failed` without echoing the note. It is plain text in the existing inbox decision field, separate from the held action's body and edited input; no required-reason policy exists. Only the authorized opened `Draft` returns it to a decider (the Owner-only, audited inbox read returns it as `note` too), never the list's `DraftRow`. It stays out of logs, audit details, analytics and AI payloads. A failed action reopens the item with its prior note restored; a retry cannot inherit the failed attempt's reason.

### Dials and AI drafts as built (v0.6)

- **Which actions have a dial:** those machines and agents can reach: offered (`mcp: true`) and carrying only kinds the product lets out (`dialActions(app)`). An action's dial is its rule for machines and agents on every input (`{ who: ['machines', 'agents'], do }`: Off is `refuse`, Draft `approve` with `edit`, Ask first `approve`); with none, the default by risk (high: Draft, low: Ask first). An action whose rules run machines' calls has no dial and isn't listed. Automation › Dials reads `GET /v1/admin/automation/dials` (offered, so an MCP client may read it too): each action's dial, its default, the dials it may have, the last change and its records. `POST /v1/admin/automation/dials/:action { dial }` changes one (Owner, always human, audited as `automation.set_dial`): it sets that rule among the action's rules, before any catch-all that would shadow it.
- **A waiting call** is the rules package's approval (above), which AI drafts list.
- **A person ends it** in the console (Owner): `GET /v1/admin/automation/drafts` (waiting oldest first, `?status=resolved` newest first) and `/:itemId` (with the action's effects and undo, below; an audited read when the action `carries` a kind). Approve (`POST …/:itemId/approve`) and Reject (`POST …/:itemId/reject`) decide it as the rules' approvals do; a rejected reply to a report also marks the report. A resolution, `approved`, `edited` or `rejected`, is the dial's record: the dials count them over 30 days (`dialRecords(ctx, since)` for the weekly summary).
- **What a draft shows:** the action's title from its module's catalog (`<module>.actions.<name>`, else the key), and what running it changes: an action says so when it is bound, `handle(route, handler, { describe: async (req, ctx) => ({ effects, undo }) })`, in the reader's language.
- **Agents:** `actionTools(ctx, { purpose, actions })` gives an agent its actions as tools named as MCP names them (`<module>_<name>`), whose input is the route's parts and the playbook rule the model cites. Each call is the agent's (`{ kind: 'agent', id: <purpose> }`) through `runAction`, so it meets the doors and the action's rules and answers `{ waiting: { displayId } }` (no record ID reaches the model), `{ done: <answer> }` where a rule lets agents run it, or `{ refused: <code>, details? }`. An action that isn't offered, or carries a kind the purpose's class doesn't `receive` (`ai` classes), throws before the model sees a tool. Code that writes the text itself calls `proposeAction(ctx, { purpose, action, input, rule })`, which returns `{ waiting: { itemId, displayId } }` or `{ done }`, or throws as the route would.

### Drafted replies and the weekly summary as built (v0.6)

The report and summary purposes are calls, each in the class the product gives it (`automation: { classes: { 'support.draft_reply', 'ops.weekly_summary' } }`): code gathers what they need, one call writes the text, and with the purpose off (its kill switch, a cap, a failure) no model is called.

- **Replying to a report** is the action `inbox.reply_to_report` (`POST /v1/admin/inbox/:itemId/reply { text }`, Owner, high risk so Draft, offered, carrying nothing: the reply is a person's or an agent's words). It emails the reply and closes the report as `replied` ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#report-a-problem)). A person may call it directly; a machine's or an agent's call waits in AI drafts.
- **The draft:** a report that lands in Support calls `inbox.onReport` in its transaction. When the class of `support.draft_reply` `receives` every sensitive kind a report holds (its text: `content`), `automation` marks the report `drafting` (Support shows it) and queues `automation.draft_reply` with the report's item ID only, as the system. Otherwise nothing is queued, no model sees the report, and it waits for a person (a tutoring app). The job waits for the report's transaction, and drafts nothing for a report closed meanwhile or when the action's rule refuses agents (its dial is Off). One call writes the reply from the category, the text (stored redacted in `ai_calls`), the `support` playbook and the reporter's language; the model may leave a report to a person (`reply: null`), as a playbook may say. A report whose text holds an email address or a phone number is refused by the AI input check, so it waits for a person too (a playbook a purpose reads must hold none either). The reply is proposed with `proposeAction` and waits as a Draft whose ref is `item:<reportItemId>`, citing the playbook rule; a person edits and sends it from AI drafts, and it runs as the agent that asked, with that person as its approver (the report closes `resolvedBy` the approver). `drafting` ends either way. Where no draft comes, the report's item says why in `detail.noDraft` (Support's rows carry it as `noDraft`): `kept` (the class doesn't receive what reports hold), `off` (the dial is Off), `declined` (drafting ended without a draft: left to a person, refused by the input check, or AI off or failing) or `rejected` (a person rejected the draft); a draft arriving clears it, and the Owner replies by hand from the report's page.
An extension can add a conversation to its inbox kind: it keeps the messages and offers a reply action taking `{ params: { itemId }, body: { text } }`. After storing a contact's message it calls `askForDraft(ctx, itemId)` in that transaction. `automation` answers `inbox.onMessage` by queuing one `automation.draft_conversation` job per item, as the system. The job skips closed items and kinds without a conversation; it records `off` when the action's rule refuses agents, or `kept` when the class of `support.draft_reply` cannot receive every sensitive kind in the conversation's `holds`. Otherwise that same class runs the new call purpose `automation.draft_conversation`, from the ordered messages and support playbook, in the contact's language. Message text is redacted in stored AI payloads. A reply is proposed through the extension's action and waits in AI drafts under its rules, citing the playbook rule; `detail.drafting` and `detail.noDraft` work as for reports. Add a starting AI profile, fixtures and replay test set for the new purpose; the automation class setting stays the same. The extension supplies its own panel; there is no built-in conversation view.

- **The weekly summary:** the job `automation.weekly_summary` runs on the product's schedule (`automation: { summaryEvery }`, a cron pattern in UTC, default Monday 12:00, `0 12 * * 1`) for the seven UTC days before the day it runs. Code counts the week (`WeekNumbers`): people active and live sessions (from Analytics, null without the `analytics` feature or without `realtime`), reports, flags raised and how many high, inbox items waiting, AI cost, new kinds of error, backups and restore tests that worked or failed, and what people did with AI drafts. One call of `ops.weekly_summary` per active Owner's language writes two to four paragraphs from the numbers, the week before's and the drafts' records by action title (the business's own words); never a name or a person's words. The week is kept in `automation_summaries`, once: running again for a week already written does nothing. Every active Owner gets it by email (`automation.weekly_summary`, which they may turn off), in their language: the page for it, then the numbers; with no page, the numbers alone.
- **The Overview reads** `GET /v1/admin/automation/summary` (Owner): the latest week's dates, numbers, when it was written and the page in the reader's language, `paragraphs` null when none was written in it (the numbers alone); `week` is null until the first is written.

## Releases

| Release | Stage | Delivers |
|---|---|---|
| v0.2 | Beta | Inbox with reviews |
| v0.4 | Beta | Agent runs on the worker; Content QA, the first business agent; a replay comparison before a purpose switches model |
| v0.6 | Beta | Inbox flags with paging, "Report a problem", AI drafts; `automation`: actions, dials at Draft or Ask first, playbooks in the repository, the weekly summary; actions through the app's MCP server; playbooks as MCP prompts |
| v0.7 | Launch | Support conversations in the inbox; playbooks edited in the admin console; dial suggestions from the log |
| Later | Scale | Per-area agents at higher dials |
