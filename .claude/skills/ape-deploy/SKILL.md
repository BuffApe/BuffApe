---
name: ape-deploy
description: "Deploying: server setup, settings file, bucket, ape deploy, going back, a failed first deploy, first Owner, phone builds, /health's queue. Use when a person asks to deploy; read it by path to prepare."
disable-model-invocation: true
---

# Deploying to a server

A person decides to deploy; an agent prepares and explains, and runs `ape deploy` only when the person asked for that deploy to that server (section 2). What only a person types stays theirs: the first Owner's password (section 4), the bucket's account. Never put a secret on a command line or in a commit.

Only a person starts this skill (`disable-model-invocation: true`), because it ships. For the work an agent does alone, read it by path, `.claude/skills/ape-deploy/SKILL.md`: the settings file, the bucket, phone builds, a failed first deploy, the job queue's numbers on /health. Shipping itself still waits for a person.

## 1. Prepare the server, once (and again when settings or processes change)

1. A plain Ubuntu server (24.04 or later) you reach by SSH with a key, for this product alone: setup and deploy take its ports (80, 443, the web app's, the API's, Postgres, Redis) and setup its firewall and SSH settings, so both refuse a server that runs another product (another `/srv/<name>`), naming it.
2. **The bucket for uploads and backups**, made by a person (an agent can't open the account): an S3-compatible bucket at another provider than the server's, so backups are off-site (Cloudflare R2, Backblaze B2, Amazon S3 or another), and a key that can read, write, list and delete in it. Make the bucket first: nothing makes it. Setup checks it answers to the key before changing anything, as the API's `/health` will.
3. The settings file, `.env.production` by default (never committed): the bucket (`APE_S3_ENDPOINT`, its `https://` address, which is what to use for a bucket reached over the internet: nothing refuses `http://`, so a lab's bucket on your own network may use it, but its key and every backup then travel unencrypted; `APE_S3_BUCKET`; `APE_S3_ACCESS_KEY`; `APE_S3_SECRET_KEY`; `APE_S3_REGION` when the provider names one), sign-up's bot check (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`: production refuses to start without them) and the product's own settings. `APE_APP_URL` is the web app's address: leave it out for `https://<address>:8443`, or name another host on this server (its DNS pointed here too).
   - **Staging or production:** `docs/ARCHITECTURE.md`, "Staging or production for a server of your own?" (`APE_ENV=staging` in its own file, `--env .env.staging`).
4. `pnpm ape server setup <user@server> --domain <name> --env <file>` (or `--network-only <address>` for a server only your network reaches; `-i <key>` as `ssh`). It makes the secrets the file lacks and adds them to it: keep a copy of the file offline.

On a server the API and each declared process run with `ulimits: { core: 0 }` (no core dumps) unless `hardening.coreDumps` is on, and with `hardening.refuseDebugOptions` each refuses Node's debugging and dump options, setup refusing a settings file whose `NODE_OPTIONS` carries them (`docs/FEATURES.md`).

Run setup again after changing the settings file, `processes` or `hardening` in `buffcore.config.ts`, or after an upgrade whose notes say so: until then `ape deploy` refuses, saying what differs.

## 2. Deploy

Before a release with migrations, run `ape backup test --migrations --json` in the next release's image on the production server: it rehearses pending migrations on the newest backup's scratch copy, reports only outcome, time and row counts, then drops it; exit 1 stops the release.

After switching to a database restored with `ape backup restore --into`, run `ape uploads orphans` to see which stored originals no row names: it never removes by itself.

`pnpm ape deploy <user@server>` ships the commit checked out (commit first: uncommitted files stay on your computer). `--json` prints one result line for tools. An agent deploys through the `ape mcp` tool `server_deploy` only when the person asked for that deploy to that server: it reaches the product's users.

**One deploy ships the whole app, and one rollback takes it all back:**

| Part | Where it lives |
|---|---|
| The API (`/v1`, `/health`, `/mcp`) | `https://<address>` |
| The admin console | `https://<address>`, the same address |
| The web app (`app/` or `apps/app/`) | `APE_APP_URL`, by default `https://<address>:8443`; it calls the API at `https://<address>` |

The server's Caddy serves all three with HTTPS. The web app is built in the image as `ape build web` builds it; you don't build or serve it yourself.

What it does, in order, stopping at the first failure:
Before building, deploy refuses tracked changes, checks Change and Task trailers on each change branch's own commits through its named merge on main's first-parent history since the server's deployed commit (no history on a first deploy), then runs the product's `pnpm verify`, the full check (`pnpm lint` for a product without a verify script); a failure refuses with exit 2, naming the failing checks, and nothing is built or sent, while `--local` keeps its signed approval check.
The trailer check follows `--no-ff` merges of change branches; fast-forward, squash and rebase merges, or a deploy straight from a change branch, aren't checked.
1. Builds one image from the commit. The image names no server: the console reads its addresses from `/console.json` when it starts, and deploy writes the server's API address into the web app's files, so the same image runs on staging and production. Debian packages the API's own programs need (`ssh`, `ffmpeg`) go in `server.systemPackages` in `buffcore.config.ts`: installed in the image, a bad name refused and a package that can't be installed failing the build, and their installed versions in `--json`'s `systemPackages` (`--local` reads them from the approved image; `null` when they can't be read).
2. Asks the running image what it reads (`ape migrate reads`), and backs up.
3. **Checks the migrations** with the new image (`ape migrate check`): a pending migration that drops or renames a table or column the running release reads, narrows its type or makes it required stops the deploy, nothing migrated (`refused`).
4. Migrates, then **checks published content** with the new image (`ape publish check`, read only): a published or draft record that would break with the new release stops the deploy before anything restarts (`refused`).
5. Copies the console's and the web app's files, restarts (each old process stopped gracefully, with 30 seconds to finish), checks `/health`, then watches every process (the API, each Node process, each container) for 15 seconds: each must be running, healthy if it has a health check, and not restarting.
6. If the new release fails any of that, the previous image runs again, with its console and web app (`rolled_back`), and is checked the same way.

## 3. When it doesn't go through

- **`refused`, a migration:** the output names it and what it takes away. Ship the change that stops reading it first; drop it in a later change (the `ape-migration` skill).
- **`refused`, published content:** the output names each record. Saved by a newer release (going back a release): deploy again with `--accept-newer-content` to go back anyway; their newer blocks show as nothing and can't be edited until the newer release returns, and nothing is lost. Not upgradable by this release: fix the block's upgrade, commit, deploy again.
- **`refused`, setup again:** the server runs other processes than `buffcore.config.ts` declares, or its web server doesn't serve the web app yet: run `ape server setup` there again, then deploy.
- **`rolled_back`:** the output names the process that failed. Read its logs on the server: `ssh <server> sudo docker compose -f /srv/<product>/compose.yml logs <process>`. Fix, commit, deploy again.
- **`failed` on a first deploy:** there was no previous image, so nothing of it is left running or served; its logs are in `/srv/<product>/failed-deploy.log` (`ssh <server> sudo cat …`). `/health` saying `"storage": "down"` means the bucket doesn't answer (section 1). Fix, commit, deploy again: it is a first deploy again.
- **`failed` after a rollback:** the previous image doesn't run either. Tell a person at once.

## 4. After the first deploy

- **The first Owner, then an email service,** once: the product's `README.md`, "On a server" (deploy also prints the Owner's command). The person types the Owner's password at its prompt; an agent never asks for it or sets one. Until an email service is on, nobody can finish signing up: `docs/IDENTITY_ACCESS.md`, the emailed code.
- **Sample data on staging only:** `ssh <server> sudo docker compose -f /srv/<product>/compose.yml run --rm ape seed <scenario>`. Production refuses it.
- **Phone builds** call the same API: `APE_API_URL=https://<address> pnpm ape build android` (and `ios`). With `--network-only`, a phone trusts the server only once it trusts the root certificate setup names.
- **Watching it:** `https://<address>/health` answers what it checked, the release, and the job queue's numbers (`queue: { waiting, oldestWaitSeconds }`): jobs waiting long means the workers fall behind (more `count` for the worker, a `hosting` change).

Build once in a clean product checkout with `pnpm ape build server --json` (`--platform <os/arch>`, default `linux/amd64`): it uses deploy's exact image builder, tags the product and each container with a Dockerfile by the full commit SHA, ships nothing, and prints the product's and containers' image IDs. Move the images to each server yourself and run `ape catalog verify` on that commit before approval. A person signs the approval naming the product image's `id` and `commit` from the JSON line; on staging, then production, run that same image with `ape deploy --local <image> --approval <file>`. It never rebuilds. Registries, hosting and scaling remain a cloud's parts; the output and exit codes are in `docs/ARCHITECTURE.md`.
