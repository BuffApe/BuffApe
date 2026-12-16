# Releases and upgrades

BuffCore and its products live in separate repositories, built by separate agents. This is the agreement between them: how BuffCore ships, how a product upgrades, and how a product asks for something.

## The public API

A product may depend on these, and only these: package exports of every `@buffcore/*` package; the manifest format ([MODULES.md](MODULES.md)); configuration schemas, hook names and payloads, slot names; route schemas and WebSocket messages of BuffCore modules; semantic token names; BuffCore tables that products may reference.

A breaking change needs **upgrade notes** in the changelog. A big one also needs a decision record.

## Releases

- Build the docs site outside the checkout with `node packages/cli/scripts/docs-site.mjs <out>`; refresh its committed index with `node packages/cli/scripts/docs-site.mjs --refresh-llms`.
- **A release is a git tag** on BuffCore, e.g. `v0.3.0`. Its packages are public on npmjs.com under `@buffcore`, all at that version, and each release has a GitHub Release with its notes, announced in Discussions. A copy published elsewhere (a fork, a private registry) uses `release.yml`, which runs on the tag where it is set up: it refuses a tag that isn't the packages' version (all packages share one, which `pnpm lint` checks), runs CI's checks and the stranger test, then publishes every `@buffcore/*` package to the registry the repository's settings name (the variable `NPM_REGISTRY_URL`, ending in `/`, and the secret `NPM_TOKEN`). A release names its registry and scope. Some self-hosted registries (the lab registry among them) drop `peerDependenciesMeta` from the package data they serve, so pnpm warns about missing optional peers on a resolving install; the packages' own manifests are correct and public npm keeps the field.
- **What a package publishes** is JavaScript and type definitions, compiled to `dist` by `pnpm build`, never source. In the repository `exports` name the source; `publishConfig` names the same entries in `dist` (`./src/a.ts` is `./dist/a.js`, its types beside it), and `files` lists what ships. `pnpm lint` fails when they differ. Every package is Apache-2.0 and ships `LICENSE`, `NOTICE` and a README; it names its repository, homepage, issue tracker and author, and publishes with public access. A package never names a registry: the release does. `pnpm lint` checks these too. pnpm turns `workspace:*` into the release's version.
- **The stranger test** is `node scripts/stranger.mjs <registry URL> [token file]`. It builds every package and publishes it as a unique prerelease (`X.Y.Z-stranger.<UTC time>`, dist-tag `stranger`), then, in an empty folder, makes a product with the published CLI (`ape create`) and installs, builds, type-checks, lints, checks its strings, migrates and tests it. The product has `auto-install-peers=false`; its install uses `strict-peer-dependencies=true`, so a missing or unmet required peer fails the test; missing optional peers are allowed. Its tests sign a member in. CI runs it on every change against a throwaway Verdaccio (`infra/verdaccio/config.yaml`); a person runs it the same way against any registry. The token stays in a temporary npm config outside the repository; the script restores the files it stamps and deletes nothing from the registry.
- **The docs match the release.** Before the cut, each entry under `## Unreleased` is read against the docs: a new package is in the README's package table, a new command, setting, module or extension is in the doc for its area, and a changed behavior reads the new way everywhere it is described. The release stops when the README's package table and the published packages differ.
- **Before the tag, on the cut itself:** the full `pnpm verify` passes (it builds every package (`pnpm build --concurrency=2`, two at a time so an 8 GB server has room; declaration output is checked on every change; the cut moves every Unreleased entry under its version, and a test that looks for an entry only under `## Unreleased` fails there, as one did on 0.8.1's first cut), and the stranger test passes against a throwaway registry: `docker run -d --name verdaccio -p 127.0.0.1:4873:4873 -v "$PWD/infra/verdaccio/config.yaml:/verdaccio/conf/config.yaml:ro" verdaccio/verdaccio:6.10.4`, then `node scripts/stranger.mjs http://localhost:4873/`, then remove the container. Only a cut that passes both is pinned for publishing (v0.8.0's first cut built nowhere until publish).
- **Strings first, in every language.** Before the cut, `pnpm ape i18n translate <code>` drafts each of the console's languages' new and changed strings (`zh-CN ja ko es fr pt-BR tr ru`) and `ape i18n pull <code>` writes the approved ones; then `pnpm ape i18n missing` lists what is still missing. A release never waits on them: a missing string reads in English. A broken one (`ape i18n missing` fails) does stop the cut ([LOCALIZATION.md](LOCALIZATION.md#the-consoles-languages)).
- **Need something unreleased? Cut a tag.** Tags are cheap; there is no `next` channel.
- **The packages' version is the release.** `BUFFCORE_VERSION` (`@buffcore/server`) reads that package's own `package.json`, so it moves when a release bumps every package, never by hand (a prerelease, `0.7.3-stranger.…`, counts as its release). The extensions BuffCore ships declare their minor line (`>=0.7.0 <0.8.0`); `version.test.ts` fails when a release leaves one, so a new minor moves them. A feature's release is a minimum against the product's pin (`defineProduct`, `ape enable`); a module's `requires.buffcore` against `BUFFCORE_VERSION` is a range (`>=0.7.0 <0.8.0`) or, bare, a minimum. A product pinned to an earlier release runs unchanged on newer code, and turns on a newer release's features after pinning it.
- **`CHANGELOG.md`:** one section per release, with **Upgrade notes** for anything breaking, each group naming its feature ([below](#upgrade-notes-name-their-feature)). `@buffcore/cli` ships a copy (its build copies it into the package), which is how `ape upgrade` reads the notes of the release a product has just installed.
- **Before 1.0,** a minor release may break things (with upgrade notes); a patch never does. From 1.0, standard semver.
- **Highlights.** Each release section opens with a `**Highlights**` line and one to five lines, `- New: …`, `- Better: …`, `- Fixed: …` or `- Security: …`: a benefit for the person building, in plain words, a number only when it was measured. A test refuses a release after 0.8.54 without one (and `## Unreleased` once it has entries). On the cut, `pnpm --filter @buffcore/cli highlights` copies the last ten into `@buffcore/cli`'s `package.json` as `highlights` (a test fails when they drift), each with `notesFor`: `every` when its upgrade notes have a group for every product, and each feature a group names.

## Developing both at once

- **`ape link`** points the product at the sibling `../BuffCore` source (pnpm overrides with `link:` for every `@buffcore/*` package), so a BuffCore change shows up in the product at once. `APE_BUFFCORE_PATH` overrides the location. Use a separate BuffCore checkout or worktree, never the one being edited: linked product commands can change its packages.
- **`ape unlink`** returns to the pinned version.
- **A product made from a published release is not linked** and commits as usual ([README, Start here](../README.md#start-here-make-a-product)). One linked to the source commits linked only until a release is published: a commit that touches `package.json` is made with `APE_ALLOW_LINKED=1 git commit …`, which the product's pre-commit check (`scripts/check-secrets.mjs`) otherwise refuses.
- **Once a release is published,** a linked product runs `ape unlink` before it commits and never commits linked state. CI never uses links.

## Upgrading a product

`ape upgrade --to <version>` (development only; `0.6.0` or the tag `v0.6.0`) refuses while the checkout's `ape dev` runs (Windows holds its files open, and pnpm fails midway), then does these in order:

1. **The files.** It sets the version in every `@buffcore/*` range of the root and workspace `package.json` files, and in the pin in `buffcore.config.ts`. A spec with a protocol stays as it is, so a link from `ape link` survives. It refuses a release below the pin, or below a package already ahead of it, before it changes anything. The same release again is allowed: it lines up what drifted and reruns the steps.
2. **The install** (`pnpm install`, the lockfile unfrozen). After it succeeds, one note says that missing-peer warnings for optional peers (the lab registry drops that metadata) and Expo's update notice are known and need no action, that any other warning or error needs a look, and that checked failures stop the upgrade and are reported. The commands' own output stays visible. If the install fails, usually because the release isn't published yet, every file and the lockfile go back as they were, and `pnpm install --frozen-lockfile` puts `node_modules` back in line with them (a half-done install can leave `ape` and `tsx` out of `node_modules/.bin`).
3. **The skills.** The product's `.claude/skills/ape-*` become the release's, from the `@buffcore/cli` just installed (the sibling checkout's `.claude/skills` when linked); it names the skills that changed, came or went, and refreshes the list of them in the product's `AGENTS.md` ([the list](AI_NATIVE.md#skills) is how Codex finds them). Skills with other names are the product's and stay.
4. **The upgrade notes crossed:** every release above the old pin, up to the new one, oldest first, for the features that are on (those the config lists). The groups left out for features that are off are named at the end. They come from the `CHANGELOG.md` of the `@buffcore/cli` just installed, or of the sibling checkout when linked, and that release's own `ape` reads them (`ape upgrade --to <new> --notes-from <old>`), since the running command still holds the old release's reader, which may not know the new headings. A release before v0.7.3 has no `--notes-from`; the old reader reads them then.
5. **The places recheck** ([Extensions](EXTENSIONS.md)).
6. **The migrations** (`pnpm ape migrate`: BuffCore's first, then the product's), then **the tests** (`pnpm test`). Before migrating, it runs `pnpm services:up` when the product has that script. Each runs as the product's own command, so the new release does the work. If one fails the command stops and says what to rerun; the upgrade stands.

After `@buffcore/*` packages change (an upgrade, `ape link` or `ape unlink`), the next `ape dev` starts Expo with `--clear` once, so Metro doesn't keep bundling the old release; it records what it started with in `.ape/expo-buffcore.json`.

The `ape-upgrade` skill guides an agent through the notes and summarizes the result in the pull request.

### Knowing a new release is out

At most once a day per computer, `ape` asks the registry the product installs from (as npm picks it: a `@buffcore:registry` line in the product's `.npmrc`, then the user's; else `npm_config_registry`; else a plain `registry=` line; else npm's own) for `@buffcore/cli`'s `latest` manifest, and keeps the answer in `community.json` in `ape`'s config folder (`APE_CONFIG_HOME`, else `%APPDATA%\buffcore` or `~/.config/buffcore`). Only `latest` counts, so a prerelease is never offered. Each product compares it with its own pin. `ape dev` then prints one line, at most once a day per product; every other command run in a product prints the same line after its output, on stderr, from the cache alone (no command waits on the registry), or adds it as `updateNotice` to its `--json` object; `ape mcp`'s `app_inventory` carries it as `updateNotice`. `ape upgrade --check` (`--json` too) asks now and lists the highlights since the product's release, newest first, and the releases whose upgrade notes are for its features; it changes nothing. `ape upgrade --to latest` takes the newest release. Where a registry drops `highlights`, the line gives the version and the changelog on GitHub at that version.

`APE_UPDATE_CHECK=0`, a CI run and a product linked to BuffCore's source never check; offline, the check is skipped quietly. **Honest limits:** the check tells the registry that a computer at this address runs `ape`, as every install does. Before 1.0 a minor release may break things, so a product several releases behind may need the steps of more than one; `--check` says so instead of promising one step.

**When:** at least at every milestone boundary, and whenever a feature the product requested is tagged.

### Upgrade notes name their feature

A bullet that asks existing products for a step ("Upgrade note, existing products ...") needs that step in a notes group of its release too, or `ape upgrade` will not print it; a test checks this. Put each note on its own line after the entry it explains, unindented. The reader also accepts indented notes and notes after a `- ` list bullet; their text ends when the surrounding list resumes. A prose reference that is not a note must omit the parentheses after `**Upgrade notes**`.

In `CHANGELOG.md`, a release's **Upgrade notes** are groups, each a line `**Upgrade notes** (every product):` or ``**Upgrade notes** (`ai`):`` at the end of the subsection whose change it is, running to the next heading or group. A group about a feature names it in backticks in the parentheses (``(`api-keys` or `mcp-server`)``), and `ape upgrade` shows it only to products that list that feature (any one of them); `(every product…)` shows to everyone. Name a feature only by its key in `buffcore.config.ts`; plain words ("API keys") show to everyone. `ape upgrade` also reads a `**Upgrade notes:**` line whose list items each open with their feature (``- **`consent`:** …``; an item without one is for everyone), the form v0.7.2 used, and the older form (up to v0.6): a `### Upgrade notes` subsection split at bold heading lines (``**`ai`**``).
## Database migrations

- Each module's migrations are namespaced to it and recorded in `buffcore_migrations`; the product's in `app_migrations`. BuffCore's run first.
- Every migration has `up` and `down` and is round-tripped (up → down → up) locally before committing; CI repeats it.
- A module's `requires.buffcore` names the BuffCore releases it runs on (a range, or a bare minimum); the app, and so the migration runner, refuses to start otherwise.
- BuffCore migrations stay compatible with the previous minor release (expand, then contract), so a deploy can migrate before the new code starts; `ape migrate check` refuses one that takes away what the running release reads ([ARCHITECTURE.md](ARCHITECTURE.md#environments-and-deployment)).

Merge, Catch up and `ape change --check` name the migration on main when a new file reuses its number in the same module. Renumber the new file before trying again. When `ape migrate status` reports a migration absent from the code, follow the recovery step it prints. For seeded development databases, use `pnpm ape seed --reset` with the product's seed scenario. For staging or production, ask the person who runs the database.

## Emergency patches

If a product can't wait for a tag, it may apply `pnpm patch` to a BuffCore package, linked to a product request, and remove it at the next upgrade.

## Features that are off

Upgrades only touch what a product has turned on ([FEATURES.md](FEATURES.md)): `ape upgrade` runs the migrations and shows the upgrade notes of enabled features only, and each group of notes names its feature ([above](#upgrade-notes-name-their-feature)). A new feature always arrives off. When a product turns a feature on later, all of that feature's migrations run then.

## Product requests

A product never edits BuffCore code. When it needs something, it files a request:

- **Where:** GitHub Issues in the BuffCore repository, labeled `request` and `product:<name>`.
- **Review:** the BuffCore agent reviews open requests at the start of every session.
- **Lifecycle:** filed → accepted, or declined with an alternative (usually an existing extension point, or "keep it in the product until a second product needs it") → in progress → released in a tag → product upgraded → closed.

```
Title: <capability, in a few words>
Product: <name>
Need: <what the product must do>
Why: <user or business reason>
Proposed shape: <configuration, hook, slot, new module, or change; or "unsure">
Urgency: blocking <milestone> | next milestone | nice to have
Workaround today: <none | temporary patch link>
```

## Rules for the two agents

| | BuffCore agent | Product agent |
|---|---|---|
| Edits | Only the BuffCore repository | Only its product repository |
| Reads | Product repositories, to understand a request | BuffCore, to understand its APIs |
| Shares | Tagged releases, the changelog, skills | Requests, upgrade summaries |
| Never | Adds product-specific features; breaks the public API without upgrade notes | Edits BuffCore files; imports non-exported paths |
