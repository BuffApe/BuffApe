# Content pipeline

How anything that reaches end users is made, checked, approved, published and rolled back. One module delivers it: `content`.

| Release | Delivers |
|---|---|
| v0.2 | Items with versions and locale variants, sets (including translation sets), set review in the inbox, publish and roll back per set, embedded preview with token sign-in |
| v0.4 | Generation runs, code checks, AI QA, the QA report in set review, provenance; AI translation runs through the same flow |

**Two rules hold everywhere:**

1. **One versioning pattern** for everything publishable: one history, one roll back, one audit trail.
2. **People approve sets.** AI generates and checks; content reaches end users only when a person approves its set.

Examples come from a tutoring app and are labeled.

## Terms

| Term | Meaning |
|---|---|
| **Item** | Anything publishable: a lesson, a map, a curriculum layer, an email template |
| **Version** | One state of an item: draft, published or previous |
| **Locale variant** | An item's text in one language (e.g. `es-US`), with its own versions |
| **Set** | A product-defined group of items reviewed and published together |
| **Run** | One generation job that writes drafts into a set |
| **QA report** | AI QA's summary of a set, with a result per item |
| **Provenance** | Where a published version came from: run, profiles, QA result, approver |

## Items and versions

- **States:** draft → published → previous. Nothing is deleted.
- **One draft per item.** Saving it changes it in place; an item with no draft starts a new version.
- **Roll back** is per set ([Sets](#sets)).
- **Content** is JSONB on the version. Every save is checked against the item kind's schema, which a module adds to content's registry (`contributes: [contentKinds.add({ … })]`, [MODULES.md](MODULES.md#the-manifest)); content that doesn't fit is refused. Content can also be rows in the product's own tables keyed by version (e.g. a tutoring app: the Learning Map's nodes and links).
- **Sessions in progress finish on the version they started with.** Everyone else gets the new version at their next session (e.g. a tutoring app: a child mid-lesson finishes the old lesson).
- **Publish hooks** can start jobs (e.g. a tutoring app: publishing a map version starts a recompute). Not yet built.

The tables are in [DATA_MODEL.md](DATA_MODEL.md).

## Sets

- **The product defines how items group** (e.g. a tutoring app: by subject and grade, "Math · Grade 4", or one unit's lessons within it, "Math · Grade 4 · Unit 3").
- **A set can mix kinds:** lessons together with the map and curriculum changes they need.
- **States:** drafting → in review → published → rolled back. From v0.4, **qa** sits between drafting and in review: a generation run holds the set while it writes and checks its drafts, and the set's drafts refuse every other edit (saving, adding, removing, submitting, publishing) until the run hands it on. Only the run writes them: it passes its ID (`saveDraft(ctx, itemId, content, { runId })`, `createItem(ctx, input, { runId })`, `addVersion` and `submitSet` with `{ runId }`), which the version records; a run's draft is never marked edited by hand. A run takes hold with `holdSet` (from drafting, or from review) and lets go by submitting, which opens the review item only if none is open, or with `releaseSet` (back to review while its review item is open, else to drafting).
- **Publishing is per set:** every item in it goes live together.
- **Hand-made changes publish the same way.** A set can hold a single item.

Rules (v0.2):

- **A draft belongs to one set at a time,** and a set holds at most one version of an item.
- **Submitting** a set in drafting opens a `set_review` item in the inbox. Drafts can't be edited while their set is in review: send the set back (with the reviewer's note) and it returns to drafting.
- **A reviewer can remove a draft** from a set in review. The draft stays on its item.
- **Publishing is one transaction:** every draft goes live, each item's old live version becomes previous, the approver is recorded, and the review item in the inbox resolves. Sending back resolves it too.
- **Roll back puts back what was live before the set,** and only while the set is still live: once a later set has replaced one of its versions, the roll back is refused. An item whose first version the set published goes back to having nothing live.

## Reading published content

- **`GET /v1/content/:kind/:key`** answers anyone signed in (it is not public) with the published content in their language, or the nearest one along the fallback chain `es-US` → `es` → `en`; the answer says which locale it is and which version (`versionNo`), so a product can record the version a person saw. Nothing published is a 404. A live version its kind doesn't show now (the kind's `shown`, given the stored content: a publish record kind outside its window, such as a campaign page before its start or after its end) counts as none in its language, so the next language along the chain answers, as the public page falls back; a `shown` that throws fails the read (500).
- **A device in profile mode** reads it too (`actors: ['device', 'profile']`, [IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#devices-in-profile-mode)): a profile in its own language, a device before a profile is picked in the language it asks for. It never reads drafts: only a preview actor carries a set, and a device's actor never does. The content admin stays operator-only.
- **A product's own routes** read with `getPublished(ctx, kind, key)` from `@buffcore/modules/content`.
- **A preview of a set** reads that set's drafts in place of what is live.

## The flow

```
1 Generate ─▶ 2 Code checks ─▶ 3 AI QA ─▶ 4 Set review ─▶ 5 Publish
     ▲              │              │         (a person)
     └──── failed items regenerate, at most twice; then flagged
```

A set that people (or an agent through the same routes) write by hand skips steps 1 and 3: its drafts still get their code checks at every save, and it goes straight to set review, with no QA report.

1. **Generate.** A run (`content.generate.<kind>`, a `call` or `agent` purpose) writes drafts into a set. Runs are jobs on the worker. A run's input is JSON that the kind's `input` schema checks (text and links); files, and matching inputs to existing items so a run proposes only real changes, come when a product needs them. A generate purpose with `research: true` searches the web with its model's own search ([AI_GATEWAY.md](AI_GATEWAY.md#profiles)).
2. **Code checks** (product-registered, deterministic): schema, answers verified by code, references, copy rules. A check can compare with what is live (e.g. a tutoring app: a map change must not drop any learner's history). See [Code checks](#code-checks).
3. **AI QA.** An agent run (`content.qa`, guided by the product's QA playbook) reviews every item. It can call the kind's `qaTools`, such as a simulation that runs an item through the real runtime (e.g. a tutoring app: simulated learners take each lesson through the real tutor). Items that fail code checks or AI QA regenerate automatically with the reasons, at most twice; then they are flagged.
4. **Set review.** The set lands in the inbox (Reviews), with its QA report. The reviewer opens any item, previews it in the real app, removes items or sends the set back with a note, and **approves the set**. A single item can also be sent back to regenerate.
5. **Publish.** Approval publishes the set together.

### Generation runs

The `generation` feature (needs `ai`). The product names what runs generate:

```ts
generationModule({
  kinds: {
    // `output: generatedItems(tipSchema)` on the purpose: `{ items: [{ key, content }] }`
    tip: { purpose: 'content.generate.tip', input: TipRequest, tools: { lookup }, qaTools: { simulate } },
  },
  // AI QA (`content.qa`): its class, and its instructions by version, which are the QA playbook
  qa: { class: 'authoring', instructions: { v1: TIP_PLAYBOOK } },
});
```

The product gives `content.qa` (an `agent`) and `i18n.translate` (a `call`, for [translation runs](#translations)) a starting profile in `aiModule({ profiles })`, like its generate purposes. Adding a generated kind, step by step: the `ape-add-generator` skill.

- **Start** (`POST /v1/admin/generation/runs`, Owner, audited): `{ kind, title, input }`. The input must fit the kind's `input` schema. The run gets a new set titled `title` (its kind is the content kind), held in `qa` from the start, and a job on the worker. It records the estimate the person saw: `GET /v1/admin/generation/estimate?kind=` answers the mean cost and time of the last 20 answered calls of each purpose it calls (the kind's and `content.qa`), added up, or null while a purpose has none.
- **The job** calls the kind's purpose once with the input (and the kind's tools, in the set's language), `refs: { run }` on its `ai_calls` row. Each `{ key, content }` it answers becomes the run's draft in the set: a new item, or a new draft of an existing one (one whose draft is in another set fails the run). Their code checks run as they save. Then each item goes through its tries, one item after another, and the run submits the set for review and is `done`, in one transaction holding the run's row.
- **Tries.** A try runs the kind's code checks and, when they all pass, AI QA (a failing check skips it: the item regenerates anyway): the `content.qa` agent reads the item (`{ kind, key, locale, content, request, note? }`, `request` being the run's input) with BuffCore's `read_live` tool (what is live for a key, in the item's language) and the kind's `qaTools`, and answers `{ passed, reasons }`; a failure needs a reason. Its reasons are written in the language of the person who started the run. A failed try regenerates the item: the kind's purpose again, with the run's input and `redo: { key, content, reasons }` (a check's reason reads `code: reason`); the answer's item with that key (else its first) replaces the content. At most two regenerations: when the third try fails, the item is **flagged**. A regeneration AI can't answer usably (cut off, off the purpose's schema, refused) is a failed try with that reason ("no usable answer: …"): the item keeps its last saved try and the run goes on. So is an item BuffCore's input check won't give a model (text that reads as contact details): "AI QA could not be given it: …", and its regenerations can't be given it either, so it ends flagged for a person. A regenerated try is saved as the draft before its QA, so a QA tool that reads the draft reads what is under check. Each try's result is saved as it ends, as the version's `qa`: `passed`, `attempts`, and `reasons`, each `{ attempt, check, text }` (`check` is the failing check's code, null for AI QA). QA and regeneration calls carry `refs: { run, item }`. AI QA only checks: it flags, and a person approves the set.
- **Statuses:** queued → running → done, cancelled or failed. A run also answers its set's state now (`setState`): a done run's set may since be published, sent back or rolled back. A run's cost is the sum of its `ai_calls`, stored when it ends. A failed run keeps why (`error`) and lets go of its set, with the drafts and tries it saved; AI that can't answer fails the run, anything else also reaches Operations › Errors.
- **Cancel** (`POST …/runs/:runId/cancel`): a queued or running run ends `cancelled` and lets go of its set. Its job stops before its next AI call (it reads the run's status first); a call under way is aborted (the job looks every second), and it writes nothing more. What it saved stays in the set. A run that has ended is refused (`run_ended`).
- **Sending one item back** (`POST /v1/admin/generation/versions/:versionId/send-back`, Owner, audited): `{ note }`, for a version a run wrote, in a set in review. A new run (the earlier run's kind and input, and `redo: { itemId, note }`) holds the set in `qa` and puts the item through its tries, the first a regeneration with the note; the note leads every regeneration's reasons, and QA reads it. Then the set returns to review, its review item still open. The draft is regenerated in place, so its `run_id` becomes the new run's: the earlier run still lists the item (`movedTo` names the run that has it now, whose checks and tries it carries), and its counts leave it out of flagged. A version no run wrote is refused (`not_generated`), and so is a set not in review (`set_state`).
- **Reading:** `GET /v1/admin/generation/runs` (newest first; `kind`, `status`; each with its drafts and flagged count), `GET …/runs/:runId` (its input, estimate, error, `redo`, and the drafts it wrote, as in [the QA report](#the-qa-report-v04)), `GET /v1/admin/generation/kinds`.
- **Provenance:** `GET /v1/admin/generation/provenance/:versionId` ([Provenance](#provenance-v04)).

### The QA report (v0.4)

`GET /v1/admin/generation/sets/:setId/qa-report` answers `{ report }`, null for a set no run wrote:

- **Summary:** the run that wrote the set, and the cost of every run on it (generation, AI QA, regenerations, items sent back). Items passed, regenerated and flagged are counted from the items.
- **Per item:** its code checks, its tries (`qa`), what its own calls cost (AI QA and regenerations), and its result: `working` (a run on the set still has tries left on it; an item sent back shows the reviewer's `note`), `passed`, `regenerated`, `flagged`, or null when no run checked it (a hand edit, or a run that stopped first). A simulation's results are in the QA call's steps (AI › Calls).
- **Reviewer choices:** a rejected item leaves the set. An item sent back regenerates with the note, then goes through checks and AI QA again. A reviewer may approve a flagged item after reading its reasons: the set records who approved it, and the version keeps its QA result.

### Code checks

- **A kind declares them** where its module adds it (`contentKinds.add({ tip: { schema, checks } })`): `checks`, by short code (e.g. `{ length, no_links }`). Each is a `ContentCheck` from `@buffcore/server`: `(content, { kind, key, locale }) => string | undefined`, given the content as the kind's schema reads it, and answering with a reason it fails or nothing. Deterministic and quick: no network, no AI.
- **They run on every draft save,** by hand or by a run, and when a language variant starts. The results replace the draft's `checks`: every code, with its reason or null.
- **A failing check never refuses a save,** and publishing doesn't refuse it either: version rows (an item's history, a set's detail) carry `checks`, set review shows them, and the person approving the set decides. A run regenerates an item that fails them ([the flow](#the-flow)).

### Hand edits

- A person can edit any draft whose set is drafting (or that is in no set). The server checks every save against the kind's schema and reruns the code checks; a save clears the draft's QA result, since it was about other content.
- A version saved by a person is marked **edited by hand**.

### The hard limit

Content that reaches end users publishes only through a person's set approval. Publishing a set is an `alwaysHuman` action: its automation dial can't go past "ask first" ([AUTOMATION.md](AUTOMATION.md)). Approvals, rejections, publishes and rollbacks are audited.

## Translations

Content follows the reader's language ([LOCALIZATION.md](LOCALIZATION.md)).

- **Locale variants.** An item can have one variant per locale: the same kind and key in another language, its own item with its own versions. A reader gets their language's published variant, falling back `es-US` → `es` → `en` ([Reading](#reading-published-content)).
- **Starting a variant** needs a live source. Its first draft copies the source's live content, and the variant is published through a set like any item.
- **Outdated.** Each draft of a variant records the source version that was live when it was saved. A variant is **outdated** when its current version (the draft, else the live one) was made from a source version that is no longer the source's live version. The items list marks it.
- **A translation of a set is a set** (e.g. a tutoring app: "Math · Grade 4 · Unit 3 · Spanish"), and it goes through the same flow.
- **Translation runs (v0.4).** The Owner translates a published set into a language the product offers (`POST /v1/admin/generation/sets/:setId/translate`, audited): a run like a [generation run](#generation-runs) whose purpose is BuffCore's `i18n.translate` (in AI QA's class), into a new set in that language. Its items must be one kind in one language; the run's input is their live content, the target language and the glossary terms they use, and AI QA reads it as the run's request. Each answer becomes the draft of a language variant of its source item (made when missing). Each try runs BuffCore's translation checks (`shape`: same fields, lists and numbers; `placeholders`: the same ICU arguments; `glossary`: each term the source uses has its approved translation) and the kind's own (its length limit is the product's), then AI QA in that language; the version's `checks` keep both, so review shows them; a failed try is translated again with its reasons, at most twice, then flagged. Sending an item back translates it again with the note. An app's strings go through the same runs as BuffCore's `catalog` kind (`ape i18n translate`, [LOCALIZATION.md](LOCALIZATION.md#translation-workflow)).
- **A glossary per language** (the product's terms), `generationModule({ glossary: { es: { 'times table': 'tabla de multiplicar' } } })`, feeds translation and the glossary check.
- **Legal and consent text** (the `legal` kind, marked `humanTranslationOnly`) is translated by a qualified human translator, never by AI alone (a translation run refuses it), and is stored with its version and language.

## Provenance (v0.4)

A version records who made it, whether it was edited by hand, and who approved its set and when.

- **Each published version records** its run (`run_id`), its code check results (`checks`), its QA result (`qa`: passed, reasons, attempts), whether it was edited by hand, who approved its set and when it went live. These are columns on the version; the profile versions that generated and checked it come from the run's `ai_calls`, and the provenance route belongs to `generation`.
- **A run records** its input, the estimate the person saw and its cost. The profile versions are read from its `ai_calls` rows, and a research call's cited pages are on their steps ([AI_GATEWAY.md](AI_GATEWAY.md#the-log)).
- **The provenance route** answers for any version: who made it and when, checks, QA, hand edit; its run (display ID, purpose, status, cost, who started it); the run's calls grouped by purpose, profile version, provider and model, with their cost; its set and who approved it.
- **One click** opens provenance from any item in the admin console.

## Cost (v0.4)

- **Before a run:** an estimate of cost and time.
- **During:** live cost from the `ai_calls` log ([AI_GATEWAY.md](AI_GATEWAY.md)).
- **After:** totals per run and per set, shown in the QA report.

## Preview drafts in the real app

The admin console shows the real app, not a copy, so what operators test is what users get.

- **Embedded app.** The admin console's `PreviewFrame` ([ADMIN_SHELL.md](ADMIN_SHELL.md#components)) loads the app's web build in an iframe. It can show one set's drafts in place of what is live, and one test profile. The BuffApe dashboard uses the same preview.
- **Preview tokens.** `POST /v1/admin/preview-tokens` gives the signed-in operator a token for 15 minutes, with an optional `setId` and `profileId`. Redis keeps only a hash of it. The token travels in the `x-ape-preview` header, never in a URL, and the route's answer is never kept for an idempotency replay.
- **Reaching the app.** The console names the iframe `ape-preview:<token>`; the app shell reads the name once, clears it and keeps the token in memory only, sending the header on every call. The console gets a new token every 13 minutes and reloads the frame.
- **Same runtime.** The preview talks to the real server as a preview actor, which reads and writes only where a route allows it ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#preview-actors)). The app shows a Preview banner, does not sign in, and sends no events or error reports.
- **Test profiles** are real profile records marked as test, with no account (`profiles` module). A token may name only a test profile: identity's `previewSubject`, which `profiles` answers, finds it, and without the `profiles` feature a token with a profile is refused. The token's actor carries it as the preview's subject (`{ type: 'profile', id }`).
- **The app knows what it previews.** In a preview only, `GET /v1/me` adds `preview: { setId?, profile? }`, the profile being `{ id, displayName, locale, settings }`; the app shell's `useMe()` carries it ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#preview-actors)).
- **Trace and replay (v0.3).** A product's panel follows a preview session by reading its log after a sequence number (turns, AI calls, decisions), and its player replays a stored session from the log from 0 ([REALTIME.md](REALTIME.md#the-session-log)); a turn's AI call opens in `CallDetail`.

Example (a tutoring app): Lesson Studio plays a lesson version in a device frame with a test learner, with live AI or authored lines only.

## What a product registers

| Registration | Sets | e.g. a tutoring app |
|---|---|---|
| Item kinds | Schema added with `contentKinds.add` in the manifest's `contributes`; a label, and optionally how to show and edit it, in the console (`createAdmin({ contentKinds })`); publish hooks (later) | Lesson, Learning Map, curriculum layer, problem template, learner-model version, avatar |
| Set rules | How items group (a set's `kind`); the Owner approves (other roles later) | By subject and grade; the owner approves; later a curriculum role may too |
| Generation purposes | One per generated kind, with its starting profile | `content.generate.map`, `.curriculum`, `.unit`, `.lesson`, `.item` on Vertex AI |
| Code checks | Deterministic checks per item kind | Answers verified by code, block bounds, schema, voice and copy validators |
| QA playbook | What AI QA checks, in plain language | Math rechecked by code, standards alignment, grade-appropriate language, voice rules, no answer reveal, accessibility, works live |
| Simulation hook | Runs an item through the real runtime | Simulated learners through the real tutor |
| Languages and glossaries | Which item kinds are translated, into which locales; a glossary per language | Parent-facing items in Spanish first; the math terms local schools use |

## Records

Items, versions and sets are the three tables in [DATA_MODEL.md](DATA_MODEL.md#the-versioning-pattern). Generation runs (v0.4) hold the purpose, set, inputs, status, cost and who started them. Provenance is columns on these records, not a table of its own.

## Admin screens

Content › Items and Sets (v0.2), Runs and Provenance (v0.4) and Translations (v0.6), and the set review in Inbox › Reviews, are in [ADMIN_SHELL.md](ADMIN_SHELL.md#content-v02-v04).

## Later

- **Regenerate one part** and compare it with live (e.g. a tutoring app: one unit's lessons), when a product needs it.
- **Suggested changes from usage data** (e.g. a tutoring app: links that don't behave like prerequisites).
