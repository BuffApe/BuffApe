# Extensions

## BuffCore compatible

Compatibility uses two processes, always. Before starting any child, the parent loads the host composition and ownership context, then snapshots every text input its checks use: file lists and source text, package metadata, used keys, import resolutions and translated catalogs. It checks only that in-memory snapshot, so candidate imports cannot rewrite, add or delete their way to a pass. The child loads the candidate entry and English catalogs and returns plain declarations through a pipe capped at 1 MiB. It runs in the candidate's folder with only Node's startup paths in its environment and a 30-second limit; the parent kills it at the limit. Its stdout and stderr never reach the report. The parent validates exactly one message with Zod and runs the checks itself. A crash, refused message, missing or extra message, or unexpected exit fails the contract check and `ok`.

JSON adds `extraction: { exit, code, signal, sha256 }`: `exit` is `ok`, `failed` or `timeout`; `code` and `signal` describe the child exit; `sha256` is the SHA-256 of the extracted manifest's canonical JSON (recursively sorted object keys), or `null` when extraction fails. For multiple source packages the report hashes their ordered manifest hashes together. When every package is skipped and no child ran, `extraction` is absent.

The separation protects a host checking a package its product does not compose: an `ape add` stage or a catalog's candidate. A package already composed by the product is its own installed code and loads in the parent as the product loads it, including its named exports. Its compatibility checks still use the child's data manifest in place of the live manifest. Product mode uses the same child extraction for its source packages.

The child returns entity field marks, notification template and renderer declarations, and events derived from the candidate's own settings key. The parent applies marks only during the contract check and rebuilds inert notification templates with `defineEmail`. An already composed copy of the package can supply its trusted settings schema; otherwise that settings validation is skipped and remains `not yet`. Touching an unavailable callback or schema during any other contract stage is a contract problem, never a pass. Earlier problems remain before it, including independent sensitive-data checks. It names the package, registry and entry when extracted, otherwise the manifest stage and index, and the field; an opaque hooks declaration keeps the hooks restriction without inventing its erased names.

The report covers what the package declares when loaded. Code that detects the check and declares something else at run time is covered by the grant (including allowed outbound hosts) and a person's review. The child runs as the same operating-system user: the host's sandbox still matters for the user's files and the network.

`pnpm ape check compatible [<dir>] [--json]` runs one suite: the kernel contract, AI doors, package boundaries, sensitive data declarations, catalogs and extracted translation keys, and test files with a `test` script. With no directory it checks composed source packages in the product repository; dependency packages (including linked BuffCore modules) are listed under `skipped` and in the text, never passed. An explicit directory still checks that package. CI runs the tests separately; compatibility never executes them. Exit codes are 0 with no problems, 1 with problems, and 2 when the check could not run. JSON separates `ok` (no problems) from `complete` (no `not yet` checks). The doors check's JSON also lists `doorProblems`: each action key with its problem code (`no_description`, `thin_description`, `no_door` or `both`), so a host reads them without parsing the text. A key is still candidate data, which the host validates before storing or showing it. The field is absent when the check is `not yet`. Unsupported checks stay `not yet`, never passed, and do not block CI, installation or signing: the dedicated sensitive data check for every package (grant and mark validation remain under the kernel contract), boundaries without a product composition, and extraction from compiled JavaScript (the existing extractor reads TypeScript).

`ape add` runs this suite before changing dependencies or grants; registry releases are packed without lifecycle scripts and inspected before installation. The package must load with the dependencies already available to the product. If packing or unpacking cannot run, `ape add` exits 2 with an explanation and installs nothing. A catalog reviewer runs `ape catalog sign catalog.json --key private.pem --check <dir>…` to check each folder before signing. The product template's CI and BuffCore's shipped extensions use the same suite.
BuffCore's own registry packages at the product's installed `@buffcore/server` release count as checked and skip the compatibility preflight.

How a product on BuffCore gains what other people write, as a WordPress site gains plugins, without risking its users' data.

- An extension is a package any product can add. It may require other extensions (one version of each) and ships themed building blocks.
- It is added like any feature: plan, prototype, build.
- Core holds only what every modern product needs; the rest is an extension.
- Extensions are open source. A changed copy can be sent upstream and can rejoin the upgrade path.

**Built in F2.6 (2026-10-22, the kernel contract §3, §4, §9):** the format, the grant, the checks at start, `outbound(ctx)`, the console's and the app's slots, `ape add` and `ape remove`, packages a cloud adds from outside the repository, and one extension as the proof (`@buffcore/feedback`). The next section is the guide; the `ape-add-extension` skill walks it step by step. The sections after it are the design still ahead (the catalog, Admin › Extensions, outside extensions).

## Writing and installing one (as built, F2.6)

**The package.** An extension is its own package: `.` exports its server entry (`src/server.ts`, `export default defineExtension({ … })`), `./admin` its console section and `./app` its app screens when it has them. It depends on BuffCore's server packages and takes the screen packages (`@buffcore/admin-shell`, `@buffcore/app-shell`, `@buffcore/ui`, `@buffcore/sdk`, React, Expo Router) as optional peers, since each surface of a product already has its own. BuffCore's are in its `packages/` and ship with its release, at its version: `@buffcore/feedback` is the reference (members send feedback from the app; the Owner reads and closes it), and `@buffcore/waitlist` (E4) gives a product a launch page and a waitlist with referrals (its guide is its README).

**The manifest** is a module's ([MODULES.md](MODULES.md#the-manifest)), made with `defineExtension` (`@buffcore/server`), plus `reads` (the sensitive kinds it holds or receives), `hosts` (the only hosts it calls) and `places` (where it sends people's data outside the product: each `{ host, who, fields }`, the host one of its `hosts`, `who` who runs it, `fields` which fields go there). Its licence is its package.json's `license`: an SPDX id (`Apache-2.0`, `MIT`) or `LicenseRef-BuffApe-Commercial`; nothing checks it at run time. It has no `plugin` and no `hooks`: raw HTTP and the kernel's hook points are BuffCore's own. Public HTML pages go through `pages`, the page door ([MODULES.md](MODULES.md#pages-the-page-door)). Its migrations are recorded with the product's (`app_migrations`), under its key.

**What fails at start** (`resolveComposition()`, in the API, the worker, the CLI and every test app), one line each, naming the extension, its package and what to do:

- **The prefix.** The key is lowercase letters and digits, and it starts everything the extension names: tables (`feedback_items`), events and jobs (`feedback.sent`), strings (`feedback.…`), the keys of whatever it adds to other packages' registries (an action's default rule is keyed `feedback.close_item` already), and routes, under `/v1/ext/<key>/` (the console's under `/v1/admin/ext/<key>/`). `<key>_…` is accepted for events and entries too.
- **Privacy.** An extension with tables answers privacy's `onExportAccount` and `onDeleteAccount`.
- **Honest `reads`.** Every kind its fields' marks and its routes' `carries` hold is in its `reads`.
- **The grant.** `buffcore.config.ts` grants it under its key, `extensions: { feedback: { package: '@buffcore/feedback', reads: ['content'], hosts: [] } }`, and the grant covers its `reads`, `hosts` and its places' hosts (`places: ['api.sign.example']`); a wider grant is fine. Without a grant, or declaring more, the app refuses to start; an update that adds a place needs `ape add` again.
- **Places.** Each place's host is one of its `hosts`, or the app refuses to start. An extension with no places changes nothing.

An extension that keeps received files declares its upload kinds in `defineExtension({ …, uploads: ['attachment'] })`. `ape add` shows “keeps files” before granting those kinds in `extensions.<key>.uploads`. `ape extensions check` checks the grant against the manifest. Only declared and granted kinds can reach the [uploads module](PRIVACY_SECURITY.md#uploads).

**Approving places (EX2).** `plan/places.json`, committed with the product, is `{ "approvals": [Approval, ...] }`: the common approval format, kind `places`, each person's signature recording `by`, `at`, `commit` and fingerprint `<extensionKey>@<host>` (and a host-verified role when its rule needs one). `plan/approvals.md` on main can set the `places` rule, like the other approvals. Reads validate the whole record; a malformed or wrong-kind entry, or a link at the record or any parent below the product root, refuses. Terminal writes replace a temporary file atomically; the studio places door uses the host save boundary and commits its own prepared record on main. Chats cannot edit it, and ordinary plan Save excludes it. The studio extends only the committed record and refuses pending edits, deletions or a new uncommitted record. Review its diff, then restore it or commit it from a terminal first. The prepared bytes are checked against the saved blob even without a host save authority. A signature's commit is audit metadata, so quorum can complete across later commits on the same pair and rule. A holding approval covers that extension/host pair across versions; removing the extension leaves its history but removes it from the current list. A changed rule needs signatures under that rule. Local builds use the product's rule from plan/approvals.md or its single-person default; a host's recorded rule does not replace it, and the check explains a mismatch. The terminal's typed yes is a person's confirmation at a terminal; the boundary for coding-agent changes is the record's hold for a person at merge, like the other approvals.

Without a TTY, `ape add` requires installation's `--yes` before it installs anything. It then shows the missing pairs, who runs each host and which fields it receives, and asks once for a literal `yes` from a person on a TTY (also when adding a version with another place). Installation's `--yes` cannot answer this question. CI and runs without a TTY never approve. A failed places prompt restores the prior grant and API dependency before screen dependencies or generated lists are written. `ape extension approve-places` asks the same question for all missing places. A person can also approve through the studio's guarded API ([WORKBENCH.md](WORKBENCH.md)); the console's privacy list follows in EX2b.

With the 0.8.20 CLI or later, `ape upgrade` rechecks places after installing the release and stops before services, migration and tests if any are waiting or the approval record is unreadable. Its `--json` result includes `places.approved` and `places.waiting`, or `places: null` when the check cannot count them. When places are waiting, text and JSON say to rerun the upgrade after a person approves them with `ape extension approve-places`. From an older installation, start with `pnpm dlx @buffcore/cli@0.8.20 upgrade --to 0.8.20` once the release is published.

`ape check places` refuses every granted `(extension, host)` without a holding approval, naming it and `ape extension approve-places`. Grants in `buffcore.config.ts` are the source, so another extension using the same host needs its own approval. Product `ape check compatible` and the existing `ape check boundaries` command run this check too; the product's `pnpm lint`, `pnpm verify`, CI and deploy's lint therefore refuse unapproved places, including in existing products. Checking a candidate package before installation does not require product approval. No places means nothing to approve. The check reads product grants only; places declared by cloud-added packages in .ape/added.json are outside this product list. The approve-places command exits 1 while any place remains missing, and 0 only when none is missing.

**At run time, `outbound(ctx)`** (`@buffcore/server`) is its only way out: the outbound HTTP helper bound to its `hosts`, refusing any other host before anything is sent. The kernel sets `ctx.extension` while the extension's own handler or job runs; anywhere else (a hook another package calls, say) it may call no host. Its routes meet the same pipeline as any module's: roles, the door rules, its actions' rules, audit. **Its code is checked** by `ape check boundaries` (in `pnpm lint`): a call to `fetch`, or an import of the network, files or processes (`node:http`, `node:https`, `node:net`, `node:dgram`, `node:child_process`, `node:fs`, `node:worker_threads`), fails, naming the file, the line and `outbound(ctx)` ([MODULES.md](MODULES.md#boundaries)); its tests and tools are exempt.

**Outside apps (SE3).** Receiving routes may declare `intake: true`; extension-scoped product or account keys then reach only those routes. `ape check compatible` lists them for review. `createIntakeKey`, `revokeIntakeKey` and `sendWebhook` come from `@buffcore/modules/connect`; signed deliveries use the extension's `hosts` and the job queue. The console-route requirements are in [CONNECT.md](CONNECT.md#machine-keys-v07), and the wire formats in [its webhooks](CONNECT.md#webhooks-v05-v07).

`ape check boundaries` and `ape check compatible` refuse extension imports of `listProfiles`, `findProfiles`, `seedProfile` and `PROFILES_SQL` from `@buffcore/modules/profiles`: they bypass its `reads` grant; use reads covered by the grant through `runAction` instead (products, tests and test helpers keep these imports).

**Screens.**

- **The console:** its `./admin` entry default-exports `defineAdminExtension({ key, sections, catalog })` (`@buffcore/admin-shell`): rail sections whose keys start with its key and whose screens' paths start with `/ext/<key>`, and their strings (`<key>.…`). `createAdmin({ extensions })` shows them after the product's sections; a section may name a group (`group`, a translation key: its own, or BuffCore's `admin.rail.group.members`, `.product`, `.system` to join that group's end), [ADMIN_SHELL.md](ADMIN_SHELL.md#rail-registry); the product's own options are one more contributor, and a section key two give stops the console, naming both. Its console screens are the Owner's (`roles: ['owner']` on its screens and its admin routes).
- **The app:** its `./app` entry exports its views and wired screens, and default-exports `defineAppExtension({ key, catalog })` (`@buffcore/app-shell`), whose strings `createAppShell({ extensions })` adds. A screen shows only where the product puts it: its route is one line in the product's repository, `export { FeedbackScreen as default } from '@buffcore/feedback/app';` in `apps/app/src/app/feedback.tsx`.
- **The prototype:** its views are exported by name from those entries; the product may list them in its prototype's views and compose their scenes to see them in its theme. They are approved with the extension, so a product's approval is for its own screens only (an extension the product writes in its own `packages/` is its own, and its screens go through the product's prototype).

**Installing: `ape add <name|path>`** (development only). From one of three places:

- **a folder inside the product's repository** (`./packages/toy`): the product's own code, reviewed in its pull requests;
- **BuffCore's own** (`@buffcore/feedback`), at the product's release;
- **any other name, only from the signed catalog** ([below](#the-catalog)): the version named (`@acme/digest@1.2.0`) or else the newest it lists whose `buffcore` range holds the product's release, never a withdrawn one, installed exactly; then the lockfile's integrity for it must be the catalog's, and its package.json's `license` the catalog's `license`, or the install is undone and refused.

A git URL, a tarball (a path or a URL), any other URL and a folder outside the repository are refused, saying extensions from outside the repository come only from the signed catalog. Then it:

1. adds the package to the API and reads its manifest (a package that isn't an extension is refused);
2. shows what it asks for (what it reads, the hosts it calls, each place it sends people's data to with who runs it and which fields, its tables, routes and screens, and its licence) and asks; `--yes` grants installation permissions without asking, but never approves places (above);
3. adds it to the admin and the app when it has screens for them, writes its grant into `buffcore.config.ts` (and `root: '<key>'` when it declares the page door's root and fallback, as `site` does: the console then opens at `/app`; refused while `root` names another package), and writes one generated list per surface, `src/extensions.gen.ts` in the API, the admin and the app, from the grants (never edited by hand; written as Biome formats them, so `pnpm lint` passes);
4. migrates the development database, and says the one-line route its app screens need.

A failed install leaves the product as it was: the API's package.json and pnpm-lock.yaml are restored without another install.

The product reads the lists where it composes each surface, as `ape create` makes it: `modules: [...buffcoreModules(…), ...extensions, …its own]`, `createAdmin({ …, extensions })`, `createAppShell({ …, extensions })` and the app's `createScene({ …, extensions })`. `ape add` names any surface that doesn't, and migrates once they all do. To rename an extension key, edit its literal grant in `buffcore.config.ts` and run `ape add` with the package name or path. The commands regenerate the lists from the config text and apply pending migrations using the new lists. Use `--no-migrate` with `ape add` or `ape remove` to defer applying pending migrations, then run `ape migrate` when ready.

An extension's first migration is made like a module's, once it is installed: `ape migrate create <key> init` finds its folder in its package. Each new record names the package that ran the migration. If two packages claim the same key and migration name, `ape migrate check` names both and a deploy stops before restarting. The migration runner applies nothing from a package that clashes with a recorded owner. Older records have no package name and still count as applied.

If the same extension keeps its key under a new package name, run `update app_migrations set package = '<new>' where module = '<key>' and package = '<old>'` once on the database before the next deploy. The refusal names the old package first and gives the statement to run. For BuffCore scope, the records table is `buffcore_migrations`. If they are different extensions, remove one of the two packages.

**Removing: `ape remove <name>`** (its key or package) takes out its grant (and `root` when it names it), its generated imports and its dependencies, and names the files that still import it (its route lines), which the person deletes. It refuses while the development database still holds the extension's tables: data never outlives the code that answers its privacy hooks. `--drop-tables` first drops them with the extension's own down migrations, and its data goes with them. Removal also revokes its intake keys in the development database, each audited; re-adding the extension restores none there. A server's deploy only warns about orphan intake keys: `ape server revoke-intake <extension> <destination>` explicitly revokes them in its running release image, each audited as the system; neither deploy nor start revokes them automatically.

**Packages a cloud adds** (W4, the kernel contract §9). A cloud such as BuffApe adds its thin connectors from outside the repository, through one optional list, `.ape/added.json` beside `buffcore.config.ts`, which git ignores (`.ape/` is): by key, each one's grant plus where its code is on that box, `{ "<key>": { "package": "@buffape/link", "path": "/opt/buffape/link", "reads": [], "hosts": ["api.buffape.app"] } }`. The API's generated list spreads them after the granted extensions (`addedPackages(import.meta.url)`, `@buffcore/server`), and the start check holds each like any extension, with the grant its entry carries (its `places` too); each must be made with `defineExtension`. `ape deploy` checks each against the catalog by its folder's package.json (its `name` is the entry's `package`; its `version` and `license` are listed and not withdrawn): BuffCore can't hash an unpacked folder, so whoever unpacks it (the cloud) checks the tarball against the catalog's integrity when it fetches it. With no list, nothing changes. The product's own code never imports one: `ape check boundaries` refuses an import of an added package, by its name or its folder. **`ape export`** (development only) hands the product over without them: each added package's tables go through its own down migrations (the last added first) and its intake keys in the development database are revoked, each audited, then the list goes. Their code was never in the repository, so what is left passes a stranger's check from a fresh clone: `pnpm install`, `pnpm build`, `pnpm typecheck`, `pnpm test`. The cloud removes its own skills.

**Not built yet** (recorded): the distribution's own catalog and key (the owner makes the key offline; until then a product names its catalog in `buffcore.config.ts`), Admin › Extensions (turning one on and off, its settings; it needs a prototype), grants for notification recipients, AI classes and the hooks open to extensions (an extension may contribute to any registry or hook point today, beyond the kernel's own), an added package's console section or app screens, `ape extension check` (and its check for a host the manifest doesn't declare), the daily catalog check from a running product (a version withdrawn after its image was built), errors grouped by extension, suggested versions, and the console's privacy list and places approval screen (EX2b).

The two kinds below are rewritten with the extension format.

## An extension as a project of its own

`ape create <name> --extension` makes a product and `packages/<name>/`, its first
extension. The name is its key: lowercase letters and digits, starting with a letter.
The sample product grants and composes it through the same helpers as `ape add`.
Its prototype shows the extension's admin and app views with English and Spanish
catalogs; approve them before wiring screens. The package tests its own small product,
including its action, read, event, account privacy and migration round-trip.
`--example` also works, and `--json` names the extension's key, package and path.

`ape create <name> --standalone` implies `--extension` and makes that extension's
own product shell, named after it, composing only BuffCore and the extension.
The console's `home` opens its first section once wired; until then it opens
Overview. The app keeps the template's approved home: after the extension's screen
is approved and wired, point `apps/app/src/app/index.tsx` at it. Deploy the shell
with `ape deploy` like any product. `--example` is refused because it adds a product module.

### Built to share from a product

A product's plan can answer `build to share` for a capability (`plan/extensions.md`, below in [WORKBENCH.md](WORKBENCH.md)). `ape extension new <key>`, run in the product, writes `packages/<key>/` from the same template as `ape create --extension`: its own `<key>_` tables, words keyed `<key>.`, tests on its own small product, and its README as the agent's guide. The product's workspace lists `packages/*`, so its tests run with the product's; `ape add ./packages/<key>` installs it.

`ape extension pack <key> [--out <folder>]` writes a submission bundle to `.ape/pack/<key>/` (an `--out` folder stays inside `.ape/pack/`; absolute paths, `..` and a link or junction anywhere on the way, `.ape` included, are refused, and only a bundle pack wrote is ever replaced) for the catalog the product names (`catalog.url`): `package/` (its own files, without `node_modules`, `dist` or coverage), `check-report.json` (`ape check compatible`, its folders named from the product's root), `scan.json`, and `submission.json` (package, version, licence, what its grant lets it touch, its screens). It ships only what it scanned, the same bytes: text (UTF-8, or UTF-16 with its byte-order mark), and images and fonts (png, jpg, gif, webp, avif, ico, woff, ttf, otf), whose printable runs of six or more characters are scanned. That scan does not find a value split by a non-printable byte or held in compressed data (a PNG's zTXt and iTXt chunks); woff2, which is all compressed, does not ship. It refuses an archive or another binary, a dotfile or dot-folder (`.git/` included; only `.gitignore`, `.npmignore` and `.editorconfig` ship), and credential, key and certificate files (`credentials*.json`, `secrets.yaml`, `secrets.json`, `service-account*.json`, `kubeconfig`, `*.tfstate`, `.envrc`, `.npmrc`, `*.key`, `*.crt`, `*.ppk`, `*.keystore` and the like). It refuses a package holding a secret (the `ape check secrets` rules, and secret files by name), an email outside the example domains, a phone number outside the fictional ranges (555-0100 to 555-0199, 07700 900xxx), or the product's own name in any spelling (`bright-paws`, `Bright Paws`, `brightPawsApi`), listing each by file and line, never the value. Phone numbers are matched by their real shapes only (a `+` and a country code, North American 3-3-4 or ten digits with a 2-9 area code and exchange, a UK number from 0), so dates, versions, Unix times, integer limits and SVG path numbers pass; an email needs a letter top-level domain that is not a file ending (`logo@2x.png` and `pnpm@9.15.0` pass). A value listed in the product's `secrets-allow.txt` (reviewed as public) is not a finding. A value split or encoded (base64) is not found. It never publishes, uploads or calls the network: a person submits the folder.

## Extensions using each other (AO2)

An extension lists its own actions and reads in `offers`, and the other packages' keys it calls in `uses`. Both are optional arrays on `defineExtension`. It imports no other extension: keys are found at runtime, so installs, upgrades and removals stay one at a time, without `requires` between extensions (replacing the 2026-10-15 direction above).

```ts
// In the offering extension's manifest, beside its bound routes:
offers: ['forms.read_answers'],
// In the calling extension's manifest:
uses: ['forms.read_answers'],
// In the calling extension's handler or job:
const result = await useAction(ctx, 'forms.read_answers', { query: { formId } });
```

`useAction` and `offered` come from `@buffcore/server`. `offered(app, key)` says whether a package that's on serves and offers that key, for a screen or a plan to ask first; it doesn't answer whether the person may run it.

At start, each `offers` key must name one of the extension's own routes. A write must declare `action`. Every offered route needs an AI `description` of at least 40 characters after trimming, explaining what it does beyond its method and path. An offered write named `send` or `send_*` must declare `carries` with the sensitive kinds in its input or output. Use `carries: []` when it carries none. The startup diagnostic lists the failed rules beside each route on one line per extension.

A `uses` key must belong to another package. A key no package offers is fine. Machine and agent callers still meet the `mcp` door rules.

The kernel sets `ctx.extension` in its handler or job. Calling a key it hasn't declared in `uses`, or calling without an extension context, throws a coding error. Otherwise `useAction(ctx, key, input?)` returns `{ missing: 'not_installed' }` when the target package isn't on, `{ missing: 'not_offered' }` when it is on but doesn't offer that route, `{ done: answer }` when it runs, or `{ waiting: { itemId, displayId } }` when its rule holds it for a person. It runs as `ctx.actor` through `runAction`, so a caller gets nothing it couldn't reach through its own door: a machine only offered (`mcp`) routes, and a job with no actor nothing that needs a sign-in.

The call goes through `runAction` as the original `ctx.actor`: checked input, the person's roles and rights, the target action's rule and the audit. Refusals remain the pipeline's errors. Before dispatch, every sensitive kind the route `carries` must be in the calling extension's granted `reads` (what it declares within its config grant); otherwise it throws `forbidden` with `details.carries`. The target handler runs in the target extension's context, with its own grant.

## Jobs and flows acting for an account

When a caller queues a job, the job saves a snapshot of who called it. The worker uses that
same actor on every retry. A request authenticated with a machine key runs as a machine
caller. On the key-only event path, the event calls the hook with no actor (`null`) and the
hook queues the job. The worker later gets a `401` when a step calls a member-only action.

Start a job or flow that uses a member's rights from an authenticated member's request so
the queued job stores that member as its actor. Keep machine callers out of member-only
actions. The extension that owns the data declares an offer in its manifest: call that offer with the
member's context. An optional hook another extension answers only lets you ask it; it gives
the run no authority.
If the run lacks the member or the offer it needs, hold it and give a plain reason.

A flow can use the rights of the member who turned it on or run with the product's own authority.

### The supported seam

An extension's own registered job can call `runAsFlowMember(ctx, { accountId, memberId, flow, allowed, stepId }, key, input)` from `@buffcore/server`. In-process extensions are trusted code. The original job context can act as any member of any account within the extension's declared `uses`, the offered and allowed flow keys, the member's live rights and the rules. This includes hooks given that context. Load the approval and run from the extension's records. Record the account, the member who turned the flow on and the definition they approved. Ask the member to turn it on again after an edit.

Enqueue the run from a member or system context. Jobs queued by a machine-key caller cannot use this seam. Use `{ id, name, runId, activationId }` for `flow` and a stable `stepId` for each step. The four IDs must be UUIDs or short codes of 1 to 32 ASCII letters, digits, hyphens or underscores, starting with a letter or digit. The seam rejects other IDs with `400 bad_request`.

Offer the route with `flow: true` to make its key grantable. Declare cross-extension calls in `uses` and cover their sensitive kinds in `reads`. Keep every target in the member's one account. Each call checks current membership, the account-wide action right and any `part` check. Rules count these calls as `machines`. A handler calling core person-only functions directly is treated as the member, so flow offers must avoid `person()`, member keys, own asks, mailboxes and privacy downloads.

Lock the account before locking the activation and run rows or calling the seam. Take `FOR SHARE` if a read lock is enough, or `FOR UPDATE` up front if any work in the transaction needs it. Upgrading a share lock to an update lock can deadlock. Subscribe to `onMembershipChanged` to end affected waits in the write's transaction.

A stop returns `{ stopped: reason }` with `member_left`, `right_lost`, `action_not_declared`, `action_not_offered`, `ask_first` or `refused`. An `ask_first` stop holds the step. In this release the person performs that action at its usual door. Queued work that needs the member's rights calls the seam again from its own job.

**Known limits**

- A `delegates: true` grant reviewed at `ape add` is future hardening.
- Non-rule 4xx errors during dispatch share the `refused` reason and carry no distinct typed code.

### Product-started flows

From trusted server code, dispatch each step with `runAsFlowSystem(ctx, { accountId, flow, allowed, stepId }, key, input)` from `@buffcore/server`. Use `app.ctx()` outside requests, jobs and flow steps, or use the original context of a job or event subscriber queued by the system. Load the account and action keys from the stored activation. Record the actor as `{ kind: 'system', id: app.name }` in run history. Requests, their subscribers and the jobs they queue cannot start a system flow.

The step and its audit use the product as the actor. The same flow offers, extension grants and rules apply. Every context created inside the step carries its scope, and the grant expires when the step ends. A handler that resolves resources itself must look them up in `callerAccountId(ctx)`.

Declare `notifications.notify` in `allowed` to call `notify` for recipients in the flow's account. Declare `server.send_mail` to call `sendMail`.
Mail may go to any address and is attributed to the step's account, which must be set as `mail.account`.

## Two kinds

| | Reviewed extension (inside) | Outside extension |
|---|---|---|
| Written by | A vetted contributor (BuffApe may publish its own) | Anyone |
| Runs | Inside the product, as a module, in its API and worker | On BuffApe, as its own service, in any language |
| Reaches the product | Through BuffCore's modules, within its grant | Only through the doors ([CONNECT.md](CONNECT.md)): offered routes and webhooks, within its grant and `allowOut` |
| Can add | Tables, routes and actions, jobs, AI purposes, messages, settings, admin screens | Nothing inside the product; its own pages on BuffApe |
| Checked by | BuffApe's review of every version; the product's grant; BuffCore at start and at run time | The product's grant and the Owner's sign-in; the doors at every call |
| Installed | `ape add`, then a deploy | `ape add`, then a deploy; then the Owner signs it in |
| Turned on and off | Admin › Extensions | Admin › Extensions (off revokes its token) |

**Not extensions:**

- **BuffCore's features,** built and planned, stay in BuffCore and are turned on in `buffcore.config.ts` ([FEATURES.md](FEATURES.md)), never repackaged.
- **A product's own modules** are its code ([MODULES.md](MODULES.md)), even when an agency shares them across its client apps as a package.
- **An app that connects** with an API key, as an MCP client or as a connected app isn't installed; it uses the doors as it is.
- **A provider** (email, push, AI) is a service in BuffCore, one file each, because it sees every message.

Nothing loads code into a running server. What runs is what was reviewed, pinned and deployed.

## Reviewed extensions

### The package

```
@buffape/digest/
  package.json     its name and version (the one place the version lives)
  src/server.ts    export default defineExtension({ … })
  src/admin.ts     its admin sections, if it has screens (optional)
  src/…            entities, migrations, routes, jobs, locales, prototype scenes, tests
  CHANGELOG.md     one section per version, with upgrade notes
  README.md        what it does, for people and AI (`ape manifest` shows it)
```

Only BuffApe publishes to the `@buffape` scope, from the commit it reviewed ([Review and signing](#review-and-signing)).

### The manifest

An extension is a module manifest ([MODULES.md](MODULES.md#the-manifest)) with three differences: `requires.buffcore` is a range, `reads` and `hosts` say what it touches and where it calls, and `settings` uses Admin › Services' fields.

```ts
// @buffape/digest: src/server.ts (illustrative)
export default defineExtension({
  key: 'digest',
  description: 'Emails operators a weekly digest of new notes, summarized by AI.',
  requires: { buffcore: '>=0.9.0 <0.11.0', modules: ['notifications', 'ai'] }, // the releases it was tested on
  reads: ['content'],                 // sensitive kinds it may hold or receive
  hosts: ['api.digest.example'],      // the only hosts it may call
  settings: { fields: { apiKey: { label: 'digest.settings.api_key', secret: true } }, test },
  entities: [DigestRun],              // table digest_runs
  migrations,
  routes: [handle(listRuns, list)],   // GET /v1/admin/ext/digest/runs
  jobs: [{ name: 'digest.weekly', run: sendDigest, every: '0 12 * * 1' }],
  purposes: [{ key: 'digest.summarize', kind: 'call', instructions: { v1: '…' } }], // the product gives the class
  contributes: [
    notificationKinds.add({ 'digest.ready': { to: ['operator'], channels: ['email'], email: DigestEmail, text } }),
    onExportAccount.add(exportRuns), onDeleteProfile.add(deleteForProfile), // privacy's, profiles'
    onDeleteAccount.add(deleteForAccount), onRetention.add(expireRuns),
  ],
  catalog: { en, es },
});
```

- **Everything it names starts with its key:** tables (`digest_runs`), purposes and jobs (`digest.weekly`), events and kinds (`digest.ready`), actions, switches and strings; the app refuses to start on anything else. Its routes live under `/v1/ext/<key>/` and `/v1/admin/ext/<key>/`, so they never collide with BuffCore's or the product's, and its files under `ext/<key>/` in the product's bucket.
- **Its admin routes and screens are Owner only** (v0.9).
- **Its migrations** follow BuffCore's rules (up and down, round-tripped, compatible with its previous version), recorded in `app_migrations` under its key.
- **A range, not a minimum:** before 1.0 a minor release may break things, so an extension names the releases it was tested on.

### Permissions and how each is enforced

The product grants each permission in its repository ([The grant](#the-grant)); what can't be read from the manifest, the extension declares (`reads`, `hosts`).

| Permission | Declared by the extension | Granted by the product | Enforced |
|---|---|---|---|
| **Sensitive kinds it reads** | `reads` | `reads` | At start: its fields' marks and its routes' `carries` stay within its grant. In review: it reads other modules' data only through their exported functions, and only those kinds |
| **Hooks it answers** | `hooks` | `hooks` (the privacy hooks need no grant: they are required) | At start: only granted hooks, and only those open to extensions (below) |
| **Routes it adds** | `routes` | — (shown in Admin › Extensions) | At start: its prefix, Owner-only admin routes, names. At run time: the route system, as for any module: roles, the door rules (`mcp: true`, `carries` against `allowOut`), dials, audit |
| **Outbound hosts** | `hosts` | `hosts` | At run time: it calls out through `outbound(ctx)`, the HTTP helper bound to its grant, which refuses any other host before sending. In `ape check boundaries`: no `fetch`, and no import of the network, files or processes |
| **Notification kinds** | `notificationKinds.add` in `contributes` | `notify`: the recipients it may reach (`member`, `operator`, `device`) | At start: a kind reaching an ungranted recipient is refused. At run time: `notify` refuses recipients its kind doesn't name |
| **AI purposes and classes** | `purposes`, without a class | `classes`: one of the product's classes per purpose, as for BuffCore's core purposes | `ai`: a purpose without a class is refused at start; the class decides which providers serve it and what they may receive; its kill switch, daily cap and log work as for any purpose ([AI_GATEWAY.md](AI_GATEWAY.md)) |
| **Settings and secrets** | `settings.fields`: plain or `secret`, as Services' fields, and an optional `test` | — (the Owner fills them in) | Stored as its row in Admin › Services' table: secrets encrypted and write-only. It reads them with `serviceConfig(ctx, '<key>')`, only while it is on. Never offered to machines |
| **Status lines** | `statusChecks.add` in `contributes` | — | At start: each check's key starts with its key. At run time: its check runs as the extension (`outbound(ctx)` reaches only its granted hosts), within 2 seconds, and a failure is Unknown; a check may answer a list, a line per item ([ADMIN_SHELL.md](ADMIN_SHELL.md#operations-v01-v03-v06)) |
| **Tables and files** | `entities`, `migrations` | — (shown) | At start: tables start with its key, and an extension with tables answers the four privacy hooks |

**Hooks open to extensions** (v0.9): `profiles.onCreated`, `profiles.onDeleteProfile`, `consent.onWithdrawn`, `safety.onFlagDecided`, `notifications.onInboundMail` (a proved inbound mail, once; the extension parses it and answers whose it is), and privacy's `onExportAccount`, `onDeleteAccount`, `onDeleteSubject` and `onRetention` (each owned by its package since F2.5, [MODULES.md](MODULES.md#hook-points-by-owner)). **Closed:** `server.authenticate`, `rules.step` (only the `rules` package's answer is read), `server.audit`, `server.onError`, `server.sendMail`, `server.everyMinute`, `notifications.sendPush`, `notifications.device`, `notifications.callerDevice`, `consent.missing`, `identity.previewSubject`, `identity.actorKinds`, `privacy.subjects`, `inbox.onReport`, and the raw `plugin` field: they decide who someone is, gate every machine call, or see every request, message or report. A new hook says whether extensions may answer it.

**What the server can't stop.** Inside code shares the process and the database connection: it could call `fetch` itself, read another module's table or the environment. Node has no sandbox that holds. So BuffCore fences what passes through its own functions (the composition, the route system, `ai`, `notify`, Services, `outbound`), `ape check boundaries` refuses raw network, file and process access in an extension's code, the review checks the rest, and only reviewed code runs inside. Whether third-party extensions run isolated is decided when the store opens to them. BuffCore doesn't pretend to sandbox it.

### The grant

`ape add` writes the grant into `buffcore.config.ts` after showing it and asking, so it is reviewed in the product's repository like `connect.allowOut` and provider clearance ("a reviewed change, not a click").

```ts
// buffcore.config.ts (the product's, illustrative)
extensions: {
  digest: {
    package: '@buffape/digest',
    reads: ['content'],
    hosts: ['api.digest.example'],
    hooks: [],
    notify: ['operator'],
    classes: { 'digest.summarize': 'authoring' },
  },
},
```

- **The app refuses to start** when an installed extension declares more than its grant, naming what's missing. A grant wider than what it declares is fine.
- **An upgrade that asks for more** shows the difference, and `ape add` writes it only after the person says yes.

### Screens

- **Its console section and app screens** are as built in F2.6 ([above](#writing-and-installing-one-as-built-f26)): views built from BuffCore's components and semantic tokens, so they wear the product's theme. Its prototype scenes are approved in BuffApe's review and show in the product's prototype viewer; its section shows only while it is on, once Admin › Extensions exists.
- **No native modules.** An app screen shows only where the product's own route puts it ([Q2](#open-questions), answered by the kernel contract §4: the eval needs one).

### Composition

- `ape add` writes one generated file per surface, `src/extensions.gen.ts` in the API, the admin and the app ([above](#writing-and-installing-one-as-built-f26)). Never edited by hand.
- **Order:** BuffCore's modules, then extensions, then the product's. BuffCore's hook answers come first, and a product module may name an extension in `requires.modules`.

## Install, upgrade, turn off, remove

### Install

1. **`ape add <name>`**, or one click in the BuffApe dashboard, which runs it on the development server and opens a pull request. It reads the product's catalog and checks its signature, installs the newest version the catalog lists for the product's BuffCore release, exactly (never a range), checks the package's integrity and licence against the catalog's, shows what the extension may do and asks, writes the grant and the generated imports, and migrates the development database.
2. **The product's checks** run (`pnpm verify`), and the change merges like any other.
3. **A deploy** migrates (BuffCore's, then extensions', then the product's) and ships it. `ape deploy` checks every installed extension against the catalog again.
4. **It arrives off.** The Owner fills in its settings and turns it on in Admin › Extensions.

### Upgrade

- **`ape add <name>@<version>`** prints the upgrade notes crossed (its `CHANGELOG.md`) and any change in what it asks for, then installs as above. Never a downgrade, never automatic.
- **`ape upgrade`** (BuffCore) refuses a release outside an installed extension's range and names it: upgrade the extension first, or wait for a version that supports the release.

### Turn off

Admin › Extensions › Turn off (asks first, always human, audited). Within the Services cache (5 seconds): its routes answer `503 extension_off`, its offered tools leave MCP, its hooks, jobs and schedules don't run, and its screens leave the rail. **Its privacy hooks keep running**, so its data stays in exports, deletions and retention. Its data stays. Turned on again, it handles what it missed (e.g. profiles created while it was off).

### Remove

Data never outlives the code that answers its privacy hooks:

1. **Delete its data:** Admin › Extensions, while it is off (asks first, always human, audited). Its migrations run down to nothing, and its files (`ext/<key>/`) go after the commit. People's exports already held their part; to keep the data, keep it installed and off.
2. **`ape remove <name>`** removes the package, its grant and its imports, and refuses while the development database still holds its tables. `ape deploy` refuses to ship an image without an extension whose tables production still holds.

This is the one place production runs `down` migrations: as a deletion the Owner asks for, never as a rollback (production rolls forward).

## Admin › Extensions

Owner only, never offered to machines, shown once an extension is installed.

- **The list:** each extension's name, kind (reviewed, inside; outside, on BuffApe), version, and status: Off; Needs settings; On; On, test passed or failed (when). An outside one also shows who signed it in, and when.
- **An inside extension's page:** what it does; what it may do, in plain words, from its grant and manifest (reads, calls out to, hears, messages, sends to AI as which class, adds which screens, routes and tables, which routes machines may call); its settings (a secret shows only as set, and a new value replaces it); Test; Turn on or off; Delete its data (while off); a link to its page on BuffApe (docs, support, billing).
- **An outside extension's page:** what it may reach (each route, read or action and its dial; each event it receives), who signed it in and when, its last call and last delivery; Turn on opens its sign-in; Turn off revokes its token and removes its webhook endpoint.
- **Records:** on or off, settings and the last test are the extension's row in `ops_services` (channel `extension`), so encryption, write-only secrets, honest status, audit without values and the cache are Services' own ([ADMIN_SHELL.md](ADMIN_SHELL.md#admin-v01)). No new table.

## Outside extensions

Anyone's code that BuffApe runs for a product as its own service. The product knows it only as a client with a grant.

### Install and sign-in

`ape add <name>` writes its entry from the catalog:

```ts
// buffcore.config.ts (illustrative)
extensions: {
  crm: {
    outside: {
      redirect: 'https://ext.buffape.app/crm/callback', // its sign-in
      webhook: 'https://ext.buffape.app/crm/events',    // where its events go
    },
    routes: ['inbox.list_items', 'analytics.get_counts', 'profiles.pause_profile'],
    events: ['member_signed_up', 'profile_added'],
  },
},
```

- **A deploy registers it** as an OAuth client of the product: public, PKCE, its one redirect on BuffApe's domain. It is the registered client v0.6 builds for MCP clients, registered from the repository instead of Admin › API keys. Dynamic registration stays off.
- **The Owner turns it on:** Admin › Extensions opens its sign-in, and the product's consent page (v0.6's) shows exactly the routes and events in its grant. The Owner approves with their authenticator, all or nothing. BuffApe's runner gets a token bound to the product's API (RFC 8707), with rotating refresh tokens, and the product makes its webhook endpoint (v0.7's outgoing webhooks): its `webhook` address, its granted events, a new signing secret.
- **Its code is its author's to update on BuffApe.** Its grant is what pins it: a new version that asks for more gets nothing more until the product's grant and the Owner's sign-in say so.

### What it can reach

- **It acts as itself:** actor `client`, `via: 'extension'`, its key as the credential, no roles; not as the Owner who signed it in. Audit rows name it (`extension:<key>`), and it is rate-limited as one caller.
- **Routes:** only those in its grant, each offered (`mcp: true`) and carrying only kinds in `connect.allowOut` (none by default), checked at start, at sign-in and on every call (v0.6's door rules). REST or `/mcp`, with the same token. Approvals, dials, credentials, operators, Services and Extensions are never offered, so never reachable.
- **Actions meet their dials:** a call waits in Inbox › AI drafts (`202 waiting`) or is refused; always-human actions never go past Ask first. Without `automation`, it can only read.
- **Events by webhook** (v0.7's outgoing webhooks, [CONNECT.md](CONNECT.md#webhooks-v05-v07)): deliveries of its granted events only, with their typed props (IDs, enums, numbers and booleans, never free text, [EVENTS_ANALYTICS.md](EVENTS_ANALYTICS.md)), signed, retried and logged. Its runner reads the endpoint's signing secret once it is signed in, with its own token, from the one route that answers only that extension; no person copies a secret. Admin › Webhooks shows the endpoint as the extension's; only Admin › Extensions changes it.
- **Turning it off** revokes its token and removes its endpoint at once.
- **Never:** code, tables or files inside the product, a screen in the console, a database connection, the product's AI or a gateway key.

Outside extensions need `mcp-server` (OAuth and the consent page) and `webhooks` on.

### Its data

- **On BuffApe,** kept apart per product. BuffApe's terms bind its author: use it only for that product and never sell it; BuffApe deletes it when the product removes the extension.
- **Under `allowOut: []`** (the default, and a tutoring app's), nothing marked sensitive reaches it. IDs are pseudonymous, and a deletion re-keys them in the product, so its copies lead nowhere. A product that lets a kind out (e.g. `contact`) must tell its outside extensions about deletions; BuffCore builds that when such a product exists.

## Review and signing

### Reviewing an inside extension

BuffApe reviews every version (the diff from the last one it approved): the coordinating agent drafts the review on the strongest model, and a person approves it. The checklist:

- **What it declares matches what it does:** the kinds it reads, the hosts it calls, the hooks it answers, the people it messages, its purposes' inputs.
- **Nothing around the fences:** no `fetch`, sockets, `child_process`, file system, `process.env` or `ctx.app.env`, `eval`, dynamic imports or native addons; no other module's tables or service settings; outbound calls only through `outbound(ctx)`.
- **People's data:** marks on every field that holds it; privacy hooks that export, delete and expire its rows; no telemetry.
- **The usual rules:** migrations with up and down, round-tripped; hermetic tests passing on each BuffCore release in its range; strings through `t()` in English and Spanish; screens from BuffCore's components and tokens, with approved scenes; small files; few dependencies, each pinned and reviewed; upgrade notes.

**`ape extension check`** runs the parts a machine can check (the forbidden calls, prefixes, privacy hooks, composing, tests, round-trips), so authors run it before submitting and the review starts from its report.

**Publishing:** BuffApe builds the package from the reviewed commit and publishes it to `@buffape`. Contributors never publish there.

### The catalog

As built (W22, `@buffcore/cli` `commands/extension/catalog*.ts`):

- **One JSON document, signed with Ed25519** (`node:crypto`). Its host serves `{ "body": "<the catalog's JSON>", "signature": "<base64url>" }`, the signature over the body's exact UTF-8 bytes. The body: `format: 1`, `signedAt`, and `extensions` by package name, each with its `key`, an optional `page` and, by exact version, `buffcore` (the releases it was reviewed on, a range), `integrity` (the tarball's, as the lockfile records it, `sha512-…`), `reviewedAt`, `license` and, for a security problem, `withdrawn: { at, reason }`. Unknown fields are ignored, so a library may say more. The listing is public.
- **Which catalog:** the distribution's (BuffApe's, signed with a key the owner keeps offline), unless the product names another in `buffcore.config.ts`, one reviewed line and never an environment variable: `catalog: { url: 'https://…', key: 'ed25519:<the 32-byte public key, base64url>' }`. A fork or a self-hosted library names its own. Until the distribution's exists, an outside extension is refused, naming the setting.
- **Fetching:** plain HTTPS, no account and no credentials. A fetched catalog is used only once its signature checks against the key; it then replaces the copy held in `.ape/catalog/` (git-ignored), unless it was signed before that copy, which is refused. When the host can't be reached, the copy held is used and the command says so with its date; with none held, it is refused.
- **`ape add`** installs an outside extension only from it ([above](#writing-and-installing-one-as-built-f26)).
- **`ape deploy`** checks, before it builds, every extension in the grants and in `.ape/added.json`: a folder of the repository, `@buffcore/*` at the product's release, or in the catalog at its installed version with the lockfile's integrity as listed and not withdrawn. Anything else is refused, naming it and why, and it prints the catalog it trusted and when that copy was signed. **`ape catalog verify`** (`--json`: exit 0 passed, 1 refused, 2 couldn't run) is the same check in a product's checkout: the check runs where the image is built from the repository, so whoever builds an image elsewhere (a cloud building the commit a person approved) runs it on that commit first; `ape deploy --local` deploys an image already approved and doesn't run it.
- **Running a library:** `ape catalog keygen --out <file>` makes the key pair (the private key as PKCS#8 PEM to a new file, never over one; it prints the public `ed25519:…`), and `ape catalog sign <catalog.json> --key <private.pem> [--out <file>]` signs a catalog as signed now. Keep the private key offline, out of every repository and log.
- **A withdrawn version** (a security problem) is refused by `ape add` and `ape deploy`: upgrade or remove it. Running servers are never touched remotely; nothing in a product phones home. BuffApe tells the Owners it knows.
- **Outside extensions are listed** after BuffApe vets their listing, what they ask for and their author's terms, not their code: the doors limit them. BuffApe can stop running one, and an Owner can always turn one off.

## What BuffApe provides

| Piece | BuffCore, in every product | BuffApe |
|---|---|---|
| The format and its checks | `defineExtension`, the checks at start and at run time, `ape extension check` | — |
| Installing | `ape add`, `ape remove`, the grant, the deploy checks | One click in the dashboard: runs `ape add` on the development server, opens the pull request, deploys once approved |
| The catalog | Reads it and checks its signature and hashes | Serves and signs it; a page per extension |
| Review | The checklist | Reviews every version; builds and publishes inside extensions |
| Running | Inside extensions run in the product's own API and worker | Hosts outside extensions: runs their code, holds their tokens and their data per product, deletes it when removed |
| On, off, settings | Admin › Extensions | Links to it |
| Money | Nothing: no license check in the product | Bills paid extensions ([Decided](#decided-2026-10-13)) |

## How this keeps children's data safe

- **Code inside a children's product is reviewed,** every version, and pinned by its hash; nothing loads at run time.
- **Everyone else's code stays outside,** behind doors that let out no sensitive kind unless the product lists it (`allowOut`, none by default; a tutoring app lists none).
- **The product decides in its repository** what each inside extension may read, call, hear, message and send to AI; the app refuses to start on more.
- **AI follows the product's classes,** so a child's data reaches only providers cleared for children, and BuffCore's runtime checks (no email, phone, address or stored name) apply.
- **No extension screen reaches a child unless the product puts it there:** an app screen shows only behind a route the product writes in its own repository.
- **Its data about people is in every export, deletion and retention run,** and it can't be removed while it holds any.
- **Every write through an outside extension is audited and meets its dial;** approvals, consent and safety decisions never come through it.
- **The Owner can turn any extension off at once.**
- **Vendors:** a host that receives a sensitive kind is a vendor in the product's security program, with terms in writing, as an AI provider is ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#security-program)). BuffApe, hosting outside extensions, is a processor under its data processing agreement.
- **Identifiers:** an ID is pseudonymous, yet COPPA can count a persistent identifier as personal information. A children's product's grant, reviewed in its repository, is where it refuses routes and events that name a child.

## What stays out, and why

| Out | Why | Until |
|---|---|---|
| Loading code into a running server; installing from the console | What runs must be what was reviewed, pinned and deployed | Never |
| Unreviewed code inside a product | Inside code can reach the database and the network; no sandbox holds | Never: outside is the way |
| Native modules | Stores review them; one app binary for every extension | A reviewed extension needs one ([Q2](#open-questions)) |
| Answering the closed hooks; raw HTTP (`plugin`) | They decide who someone is, gate machine calls, or see every request or message | Never: a provider is a service in BuffCore |
| Extensions that require other extensions | Installs, upgrades and removals stay one at a time | Never for installs; `offers`, `uses` and `useAction` provide runtime cooperation by key ([above](#extensions-using-each-other-ao2)) |
| Roles on extension screens and routes | Owner only is enough with one operator | A product with a team asks |
| An outside extension's pages inside the console | A second session and clickjacking in the console | Never: Admin › Extensions links out |
| Exporting a whole extension's data before removal | People's exports already hold its part | A product asks |
| Telling outside extensions about deletions | Under `allowOut: []` they hold nothing personal | A product lets a kind out |
| A database role per extension | A second permission system on every query; the review covers reads | The review proves not enough |
| Themes as extensions | A product's look is its tokens ([THEMING_AND_UI.md](THEMING_AND_UI.md)) | Customers ask |
| A license check or remote switch in products | Nothing phones home; the exit guarantee | Never |

## Where it lives

| Piece | Code |
|---|---|
| `defineExtension`, composition, the checks at start, the run-time fences, `outbound`, packages a cloud adds (`addedPackages`) | `@buffcore/server` (`composition-extensions.ts`, `outbound.ts`, `added.ts`) |
| The grant's type in `buffcore.config.ts` | `@buffcore/config` |
| Admin › Extensions' routes, settings, on and off, deleting data | `ops` |
| Outside clients, their actor, grant and webhook endpoint | `connect` |
| `ape add`, `ape remove`, `ape export`, `ape extension check`, the signed catalog (`catalog.ts`), its copies (`catalog-cache.ts`), the check of what is installed (`catalog-installed.ts`), `ape catalog` (`catalog-commands.ts`) | `@buffcore/cli` (`commands/extension/`) |
| Admin › Extensions' screens; extension sections in the rail (`defineAdminExtension`) | `@buffcore/admin-shell` |
| Extension strings in the app (`defineAppExtension`) | `@buffcore/app-shell` |
| The reference extension | `@buffcore/feedback` |

## Decided (2026-10-13)

- **What extensions are:** additions contributors create outside BuffCore's and BuffApe's codebases. Everything BuffCore plans stays in BuffCore; reviewed extensions are vetted contributors', and BuffApe may publish its own.
- **Events reach outside extensions by webhook,** through v0.7's outgoing webhooks, so v0.9 builds on them.
- **No hosting required:** any product with a BuffApe account can use extensions (the catalog, `ape add`, outside extensions). Hosting on BuffApe adds the one-click install and deploy.
- **Paid extensions** are BuffApe's business; BuffCore adds no license check either way.

## Open questions

1. **Which extensions come first?** Each extension needs a real user. BuffCore ships `@buffcore/feedback`, `@buffcore/payments`, `@buffcore/waitlist` and `@buffcore/affiliates` today, and the playground's samples show how to write one.
2. **May an inside extension add app screens?** Answered by the kernel contract (§4): yes, as the product's routes. Its screens go through the product's prototype like the product's own, and a screen shows only where the product writes its route, so a children's product leaves out any it doesn't want.
3. **When do outside authors publish to a catalog, and on what terms?** Not decided yet. BuffCore is Apache-2.0, so anyone can write an extension today and add it to their own product.
