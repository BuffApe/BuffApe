// How `ape deploy` knows a release runs, as shell functions for its scripts (`deploy-script.ts`):
// the API's health through Caddy and HTTPS, as a browser reaches it, and every process of the
// product (the API, each Node process and each container) running steadily. Docker restarts a
// process that crashes, so a crash loop can look up between two crashes: a process counts only
// when it is running, healthy if it has a health check, and has not restarted since it started.
import { MIGRATE_REFUSED } from '../migrate-check.ts';
import type { ServerState } from './deploy-script.ts';

/** How long deploy watches the processes after they answer healthy, in seconds. */
export const SETTLE_SECONDS = 15;

/** The services of the stack itself, which every product's server runs beside its own. */
const STACK = 'postgres|redis|caddy|ape';

/** Check the new image's migrations against the running release's reads before applying them. */
export function migrationCheck(unsafeMigration: number, failed: number): string {
  return `echo "Checking that the migrations take nothing away the running release reads..."
if check_output=$(docker compose run --rm -T ape migrate check --reads - <"$reads" 2>&1); then
  [ -z "$check_output" ] || printf '%s\\n' "$check_output"
else
  check=$?
  [ -z "$check_output" ] || printf '%s\\n' "$check_output" >&2
  put_back
  if [ "$check" = ${MIGRATE_REFUSED} ]; then
    echo "Nothing was migrated or restarted: ship the change that stops reading it first." >&2
    exit ${unsafeMigration}
  fi
  reason='could not run'
  case "$check_output" in
    *'Migration '*' is claimed by both '*|*'La migración '*' la reclaman tanto '*)
      reason='refused to proceed' ;;
  esac
  echo "The new image's migration check $reason (exit code $check): nothing was migrated or restarted." >&2
  exit ${failed}
fi
`;
}

/**
 * `healthy`: health through Caddy and HTTPS, as a browser reaches it, from the server itself. A
 * domain is reached on this server, wherever its DNS points; an address is the server's own
 * (without a name, Caddy picks the certificate by the address the request reached). With Caddy's
 * own certificate authority, curl trusts its root and nothing else.
 */
export function health(state: ServerState): string {
  const url = `${state.api}/health`;
  const named = !/^https:\/\/(\d+\.\d+\.\d+\.\d+|\[[\da-f:]+\])/i.test(state.api);
  const curl = [
    'curl -fsS --max-time 20 --retry 5 --retry-delay 2 --retry-all-errors',
    ...(named ? ['--connect-to ::127.0.0.1:443'] : []),
    ...(state.internal ? ['--cacert "$ca"'] : []),
    url,
  ].join(' ');
  return `# Health through Caddy and HTTPS, as a browser reaches it.
ca=$(mktemp)
trap 'rm -f "$ca"' EXIT
${state.internal ? 'docker compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt </dev/null >"$ca"\n' : ''}healthy() {
  answer=$(${curl}) && echo "Health: $answer"
}
`;
}

/**
 * `looks`: a line for each container of the product's processes (process, container, status,
 * restarts, health). `steady <looks before the start>`: after watching them for the settling
 * time, each is running, healthy if it has a health check, and restarted no more than before
 * (a container the start made, not at all); the ones that aren't are named.
 */
export function processChecks(settle: number): string {
  return `# Every process of the product: the stack's services but its own.
processes=$(docker compose config --services 2>/dev/null | grep -vxE '${STACK}' | tr '\\n' ' ')
processes=\${processes% }
looks() {
  for s in $processes; do
    ids=$(docker compose ps -q -a "$s" 2>/dev/null || true)
    if [ -z "$ids" ]; then echo "$s - missing 0 none"; fi
    for id in $ids; do
      echo "$s $id $(docker inspect --format '{{.State.Status}} {{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id")"
    done
  done
}
steady() {
  sleep ${settle}
  failing=$(looks | while read -r s id status restarts health; do
    was=$(printf '%s\\n' "$1" | grep " $id " | cut -d' ' -f4 || true)
    bad=
    [ "$status" = running ] || bad=1
    case "$health" in healthy | none) ;; *) bad=1 ;; esac
    [ "$restarts" = "\${was:-0}" ] || bad=1
    if [ -n "$bad" ]; then echo "$s"; fi
  done | sort -u | tr '\\n' ' ')
  if [ -n "$failing" ]; then
    echo "Not running steadily (stopped, restarting or not healthy): $failing- see docker compose -f $dir/compose.yml logs $failing" >&2
    return 1
  fi
  echo "Every process runs steadily: $processes"
}
`;
}
