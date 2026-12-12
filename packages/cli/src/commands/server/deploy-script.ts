// The shell steps `ape deploy` runs on the server, as root, read from SSH's input (or the shell's,
// with --local): what the server runs now, then one deploy at a time, a backup, migrate, the
// console's and the web app's files, restart and health, and the previous image again when the new
// one fails (or, on a first deploy, nothing left running). Nothing here is a secret: the settings
// stay in the server's .env, and only its addresses and the deploy key (a public key) are read
// back. As in setup, a command that could read input reads /dev/null: the script itself is the input.

import { blocksCheck } from './blocks-check.ts';
import { health, migrationCheck, processChecks, SETTLE_SECONDS } from './deploy-checks.ts';
import { HARDENING_LINE, otherProducts, refuseOtherProduct, stackDir } from './files.ts';
import { CONSOLE_DIR, WEB_API_URL, WEB_DIR } from './image.ts';
import { imageCheckStep } from './image-check.ts';
import { configIdScript } from './image-id.ts';

/** The command whose input is the image (`docker save`, gzipped). */
export const LOAD_COMMAND = 'sudo docker load';

/** How the deploy script ends; the CLI turns each into its result (`deploy-result.ts`). */
export const SCRIPT_EXIT = {
  deployed: 0,
  failed: 1,
  /** The new image failed its health check and the previous one runs again, healthy. */
  rolledBack: 2,
  /** The previous image came back, but it doesn't answer healthy either: a person must look. */
  rollbackFailed: 3,
  /** Another deploy of the product holds the lock: nothing was changed. */
  busy: 4,
  /** The image is not the one the approval names (`--local`): nothing was changed. */
  notApproved: 5,
  /** A pending migration takes away what the running release reads: nothing was migrated. */
  unsafeMigration: 6,
  /** The image holds a coding agent or development tooling: nothing was changed. */
  devTooling: 7,
  /**
   * A first deploy failed its health check or a process kept restarting: with no previous image
   * to go back to, it was stopped and removed, so nothing of the product runs or is served.
   */
  firstFailed: 8,
  /** A published or draft record would break with the new image: it was put back, nothing restarted. */
  blocksRefused: 9,
} as const;

/** What deploy learns from the server before it builds anything. */
export interface ServerState {
  /** `APE_API_URL` and `APE_APP_URL` from the server's .env (setup wrote them). */
  api: string;
  app: string;
  /** Debian's name for the server's processor (`amd64`, `arm64`): the image's platform. */
  arch: string;
  /** Whether Caddy makes the certificate itself (`--network-only`). */
  internal: boolean;
  /** The source label of the image the running API was started from; '' when none runs. */
  running: string;
  /** The running API's APE_RELEASE (12 hex characters), expanded locally before checking history. */
  commit?: string;
  /** `APE_DEPLOY_PUBLIC_KEY`, which approvals for `--local` are checked against; '' when unset. */
  deployKey?: string;
  /** The services the server's compose file runs (setup wrote it from `buffcore.config.ts`). */
  services?: string[];
  /** The `hardening` its compose file was written for (`hardeningMark`); empty before hardening. */
  hardening?: string;
  /** Whether the server's Caddyfile serves the web app (one from an older setup doesn't). */
  web?: boolean;
  /** The console's paths in the server's Caddyfile (`@console path`), when a package answers the root. */
  console?: string;
}

/** Print the server's state as `key=value` lines; only the addresses and the deploy key are read from .env. */
export function stateScript(name: string): string {
  return `set -eu
${otherProducts(name)}dir=${stackDir(name)}
if [ ! -f "$dir/.env" ]; then exit 0; fi
sed -n -e "s/^APE_API_URL='\\(.*\\)'$/api=\\1/p" -e "s/^APE_APP_URL='\\(.*\\)'$/app=\\1/p" -e "s/^APE_DEPLOY_PUBLIC_KEY='\\(.*\\)'$/deploy_key=\\1/p" "$dir/.env"
echo "arch=$(dpkg --print-architecture)"
if grep -q 'tls internal' "$dir/Caddyfile"; then echo internal=yes; fi
if grep -q '/srv/app' "$dir/Caddyfile"; then echo web=yes; fi
sed -n 's/^[[:space:]]*@console path /console=/p' "$dir/Caddyfile"
cd "$dir"
echo "services=$(docker compose config --services 2>/dev/null | tr '\\n' ' ')"
sed -n 's/^${HARDENING_LINE}/hardening=/p' compose.yml 2>/dev/null || true
api=$(docker compose ps -q api 2>/dev/null || true)
if [ -n "$api" ]; then
  echo "running=$(docker inspect --format '{{index .Config.Labels "ape.source"}}' "$api")"
  docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$api" | sed -n 's/^APE_RELEASE=/commit=/p'
fi
`;
}

/** Print the image's config digest on either store, nothing when there is none. */
export const imageIdScript = (ref: string) => `${configIdScript(ref)} 2>/dev/null || true\n`;

/** The state from the script's output; a server setup never prepared, or another product's, is refused here. */
export function parseState(output: string, destination: string, name: string): ServerState {
  refuseOtherProduct(output, destination, name);
  const lines = output.split('\n').map((line) => line.trim().split(/=(.*)/s));
  const value = (key: string) => lines.find(([k]) => k === key)?.[1] ?? '';
  if (!value('api')) {
    throw new Error(
      `${destination} has no ${stackDir(name)}/.env: run ape server setup there first.`,
    );
  }
  // They go into a script and the image's settings: plain addresses only.
  const [api, app] = [value('api'), value('app') || value('api')];
  for (const url of [api, app]) {
    if (!/^https?:\/\/[\w.:[\]-]+\/?$/.test(url)) throw new Error(`${url} is not an address.`);
  }
  if (!api.startsWith('https://')) throw new Error(`APE_API_URL (${api}) is not HTTPS.`);
  // None when Compose could not read the file: nothing to compare, and its next step fails anyway.
  const services = value('services').split(/\s+/).filter(Boolean);
  const commit = value('commit').replace('<no value>', '');
  return {
    api: api.replace(/\/$/, ''),
    app: app.replace(/\/$/, ''),
    arch: value('arch') || 'amd64',
    internal: value('internal') === 'yes',
    running: value('running').replace('<no value>', ''),
    ...(commit ? { commit } : {}),
    deployKey: value('deploy_key'),
    ...(services.length ? { services, hardening: value('hardening') } : {}),
    ...(value('web') === 'yes' ? { web: true } : {}),
    ...(value('console') ? { console: value('console') } : {}),
  };
}

/** Only the checks: what deploy runs when the server already runs this image. */
export function healthScript(name: string, state: ServerState): string {
  return `set -eu
dir=${stackDir(name)}
cd "$dir"
${health(state)}${processChecks(0)}
if ! healthy; then
  echo "${state.api}/health did not answer healthy: see docker compose -f $dir/compose.yml logs api" >&2
  exit 1
fi
steady "$(looks)"
`;
}

/** The image to deploy: ape deploy's own tag (removed once it is `<name>`), or an approved image. */
export interface DeployImage {
  /** How Docker on the server names it: `<name>:<source>` from ape deploy, or --local's argument. */
  ref: string;
  /** --local: the image ID the approval names; anything else is refused before any step. */
  approved?: string;
  /** Whether `ref` is deploy's own tag, removed after (an image given to --local is left as it is). */
  untag?: boolean;
  /**
   * The containers built from a Dockerfile, each image loaded beside it as `<name>-<process>:<source>`
   * (`ape deploy`); with --local they keep the image they run.
   */
  built?: { source: string; names: string[] };
  /** The owner's `--accept-newer-content`, passed to the check of published content. */
  acceptNewerContent?: boolean;
}

/** Shell-quote a value for a script. */
const quoted = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

/**
 * After the image is loaded: one deploy at a time (a lock), the approved image only (`--local`),
 * what the running release reads (asked of its image) and a backup with it, then the new image's
 * `ape migrate check` against those reads (a migration that takes any of it away stops here), the
 * migrations (BuffCore's first), the console's and the web app's files, a restart of what changed
 * (each process stopped gracefully: compose gives it its grace period), the health check and every
 * process running steadily (`deploy-checks.ts`). When the new release doesn't, the previous one
 * runs again (with its files): the check kept the migrations to additions, so it runs on the
 * migrated database (RELEASES_AND_UPGRADES.md). A first deploy has none: nothing of it is left
 * running or served. Each step is safe to run again.
 */
export function deployScript(
  name: string,
  state: ServerState,
  image: DeployImage,
  settle = SETTLE_SECONDS,
): string {
  const untag = image.untag ? `docker image rm "$new" >/dev/null 2>&1 || true` : ':';
  // The containers built from a Dockerfile, each image loaded as <name>-<process>:<source>: a
  // step for each (their names are plain words), or no line at all without any.
  const built = image.built;
  const each = (step: string, indent = '') =>
    built?.names.length ? `${indent}for c in ${built.names.join(' ')}; do ${step}; done\n` : '';
  const loaded = `"${name}-$c:${built?.source}"`;
  return `# ape deploy for ${name}: plain steps, each safe to run again.
set -eu
dir=${stackDir(name)}
cd "$dir"
mkdir -p admin app
new=${quoted(image.ref)}
untag_new() {
  ${untag}
${each(`docker image rm ${loaded} >/dev/null 2>&1 || true`, '  ')}}
# Back to what ran before: the previous image, or none on a first deploy (so setup run again
# starts nothing).
put_back() {
  if [ -n "$previous" ]; then docker tag ${name}:previous ${name}; else [ "$new" = ${name} ] || docker image rm ${name} >/dev/null 2>&1 || true; fi
  untag_new
}
${
  image.approved
    ? `
# The image the approval names, and no other.
if [ "$( ${configIdScript(image.ref)} 2>/dev/null || true)" != ${quoted(image.approved)} ]; then
  echo "$new is not the image the approval names: nothing was changed." >&2
  exit ${SCRIPT_EXIT.notApproved}
fi
`
    : ''
}
# One deploy at a time: a second one stops here, changing nothing.
exec 9>"$dir/.deploy.lock"
if ! flock -n 9; then
  echo "Another deploy of ${name} is running on this server: run this one again once it ends." >&2
  exit ${SCRIPT_EXIT.busy}
fi

${imageCheckStep({ refused: SCRIPT_EXIT.devTooling, failed: SCRIPT_EXIT.failed })}
${health(state)}${processChecks(settle)}
# The console's and the web app's files, from an image, into the folders Caddy serves as they
# are: each changed in place, and only when its files differ. The web app's stand-in API address
# becomes this server's; an image without a web app (or from before deploy shipped one) has none.
files_from() {
  files=$(mktemp -d)
  mkdir "$files/admin" "$files/app"
  id=$(docker create "$1" true)
  docker cp "$id:${CONSOLE_DIR}/." "$files/admin" >/dev/null
  docker cp "$id:${WEB_DIR}/." "$files/app" >/dev/null 2>&1 || true
  docker rm "$id" >/dev/null
  grep -rlF '${WEB_API_URL}' "$files/app" | xargs -r sed -i 's|${WEB_API_URL}|${state.api}|g'
  for f in admin app; do
    if ! diff -r "$files/$f" "$f" >/dev/null 2>&1; then
      find "$f" -mindepth 1 -delete
      cp -R "$files/$f/." "$f/"
      chmod -R a+rX "$f"
      echo "Changed the files in $dir/$f."
    fi
  done
  rm -rf "$files"
}

# What runs now is kept as ${name}:previous, and backed up with, before anything changes; so is
# the image of each container built from a Dockerfile.
previous=
# The API, running or stopped: a stopped one is still the release kept, backed up and checked against.
api=$(docker compose ps -a -q api 2>/dev/null | head -n 1 || true)
${each(`id=$(docker compose ps -q "$c" 2>/dev/null | head -n 1); if [ -n "$id" ]; then docker tag "$(docker inspect --format '{{.Image}}' "$id")" "${name}-$c:previous"; fi`)}reads="$dir/.running-reads"
# No release runs: nothing reads the schema.
echo '{"reads":{}}' >"$reads"
if [ -n "$api" ]; then
  previous=$(docker inspect --format '{{.Image}}' "$api")
  docker tag "$previous" ${name}:previous
  # What the running release reads (an image from before ape migrate reads says nothing: then
  # everything the database has counts).
  docker compose run --rm -T ape migrate reads </dev/null >"$reads" 2>/dev/null || true
  echo "Backing up before migrating..."
  docker compose run --rm -T ape backup </dev/null
fi

docker tag "$new" ${name}
${migrationCheck(SCRIPT_EXIT.unsafeMigration, SCRIPT_EXIT.failed)}echo "Migrating (BuffCore's migrations first)..."
if ! docker compose run --rm -T ape migrate </dev/null; then
  echo "The migration failed: nothing was restarted." >&2
  put_back
  exit ${SCRIPT_EXIT.failed}
fi
# Published content against the new image, before the switch: read only.
${blocksCheck(SCRIPT_EXIT.blocksRefused, SCRIPT_EXIT.failed, image.acceptNewerContent)}${each(`docker tag ${loaded} "${name}-$c"`)}files_from "$new"
echo "Restarting what changed..."
before=$(looks)
if docker compose up -d --wait --wait-timeout 300 --remove-orphans && healthy && steady "$before"; then
  timeout --kill-after=5s 120s docker compose run --rm -T ape intake orphans --json </dev/null || printf '%s\\n' '{"intakeOrphans":null}'
  untag_new
  docker image prune -f --filter label=ape.product=${name} >/dev/null
  exit ${SCRIPT_EXIT.deployed}
fi

echo "The new release did not run healthy." >&2
put_back
if [ -z "$previous" ]; then
  # Nothing to go back to: nothing of it is left running or served, so the next deploy is a first
  # deploy again (never "unchanged"); its logs are kept for a person.
  docker compose logs --no-color $processes >"$dir/failed-deploy.log" 2>&1 || true
  chmod 600 "$dir/failed-deploy.log"
  docker compose rm -s -f $processes >/dev/null 2>&1 || true
  find admin app -mindepth 1 -delete
  echo "This was the first deploy, with no previous image to go back to: it was stopped and removed ($processes), so nothing of ${name} runs or is served now. Its logs: $dir/failed-deploy.log" >&2
  exit ${SCRIPT_EXIT.firstFailed}
fi
echo "Going back to the previous image (the new one's logs: docker compose -f $dir/compose.yml logs)..." >&2
files_from ${name}
${each(`if docker image inspect "${name}-$c:previous" >/dev/null 2>&1; then docker tag "${name}-$c:previous" "${name}-$c"; fi`)}before=$(looks)
if docker compose up -d --wait --wait-timeout 300 --remove-orphans && healthy && steady "$before"; then
  docker image prune -f --filter label=ape.product=${name} >/dev/null
  echo "The previous image runs again and answers healthy." >&2
  exit ${SCRIPT_EXIT.rolledBack}
fi
echo "The previous image does not answer healthy either: see docker compose -f $dir/compose.yml logs" >&2
exit ${SCRIPT_EXIT.rollbackFailed}
`;
}
