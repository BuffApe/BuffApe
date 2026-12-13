---
name: ape-upgrade
description: "Upgrading a product to a new BuffCore release, with its upgrade notes. Use when a person asks to upgrade BuffCore; read it by path to work through the notes after an upgrade."
disable-model-invocation: true
---

# Upgrade BuffCore in a product

Only a person starts an upgrade (`disable-model-invocation: true`). After one, an agent reads this file by path, `.claude/skills/ape-upgrade/SKILL.md`, to work through the notes.

0. Before upgrading, run `pnpm ape upgrade --check` (`--json` for the structure): it changes nothing. Show the person the highlights it lists and whether steps will be needed (several releases with steps means several rounds of steps, not one), and ask before going on. Upgrade on a branch of its own (`git switch -c upgrade-buffcore-<version>`), apart from other work; `--to latest` takes the newest release.
1. Stop `ape dev` first (`pnpm stop`): the upgrade refuses while it runs. Then run `pnpm ape upgrade --to <version>` (development only; for example `0.6.0` or `v0.6.0`). It sets the version in every `@buffcore/*` range and in the `buffcore` pin, installs, replaces BuffCore's skills (`.claude/skills/ape-*`) with the release's, refreshes their list in `AGENTS.md` and names those that changed, prints the upgrade notes for every release crossed (read by the release it installed), runs `pnpm ape migrate` (BuffCore's migrations first) and `pnpm test`. Before migrating, it runs `pnpm services:up` when the product has that script. It refuses a downgrade, puts your files and lockfile back and reinstalls them (`pnpm install --frozen-lockfile`) if the install fails (usually because the release isn't published yet), and keeps the links from `pnpm ape link`. The next `pnpm ape dev` starts the app with Expo's cache cleared once, so it runs the new release.
2. Skills named `ape-*` are BuffCore's: never edit them in the product, since the next upgrade replaces them (ask BuffCore for a change with the ape-request skill). Put the product's own steps in a skill with another name; the upgrade leaves those alone. Read the skills it says changed before you build on them.
3. Work through the notes it printed, oldest release first. Each group names its feature, and it already left out the features the product hasn't turned on (it lists them at the end: read those when you turn the feature on later). A failing test usually points at a note. If the migration or the tests fail, the upgrade stands: fix the cause, then rerun `pnpm ape migrate` and `pnpm test`.
4. Run `pnpm verify` (the full check, after an upgrade), and summarize what changed in the pull request.
5. A product made from a published release isn't linked: nothing to do. One linked to the source (`pnpm ape link`) commits a change to `package.json` as `APE_ALLOW_LINKED=1 git commit …` only until a release is published; once one is, run `pnpm ape unlink` before committing: linked state is never committed.
