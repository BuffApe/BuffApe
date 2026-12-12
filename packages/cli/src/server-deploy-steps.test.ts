// The deploy script run for real, in a Linux container, with Docker and curl faked: what it does,
// step by step, when the new image answers healthy, when it doesn't or a process keeps restarting
// (it goes back, or on a first deploy leaves nothing running), when another deploy holds the lock,
// when a migration takes away what the running release reads, when the migration fails, and with
// an image that is not the approved one.
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { MIGRATE_REFUSED } from './commands/migrate-check.ts';
import {
  deployScript,
  parseState,
  SCRIPT_EXIT,
  type ServerState,
  stateScript,
} from './commands/server/deploy-script.ts';
import { intakeWarnings } from './commands/server/deploy-warnings.ts';
import { NODE_IMAGE, WEB_API_URL } from './commands/server/image.ts';
import { revokeIntakeScript } from './commands/server/revoke-intake.ts';

const state: ServerState = {
  api: 'https://192.0.2.10',
  app: 'https://192.0.2.10',
  arch: 'amd64',
  internal: true,
  running: '',
};

/**
 * A fake `docker`: it logs each call, keeps the tags in a file (each tag's image ID), says an API
 * runs when `/fake/running` exists (`up` starts one) or is stopped when `/fake/stopped` does, and fails a migration when
 * `/fake/migrate-fails` does; its check logs the reads it got, and refuses when `/fake/unsafe`
 * exists or can't run when `/fake/check-crashes` does. The stack runs the services
 * in `/fake/services` (the API alone unless a test says); each is running and healthy, but the
 * worker restarts at every look while `shop` (latest) is the image in `/fake/crash`. An image's
 * web app calls the stand-in API address, unless `/fake/no-web` says it has none; `rm` removes the
 * running API. The fake `curl` answers healthy unless `shop` (latest) is the image in `/fake/bad`.
 */
const FAKES = `
mkdir -p /fake /srv/shop/admin
cat > /usr/local/bin/docker <<'FAKE'
#!/bin/sh
echo "docker $*" >> /fake/log
id_of() { case "$1" in sha256:*) echo "$1" ;; *) t=$1; case "$t" in *:*) ;; *) t="$t:latest" ;; esac; grep "^$t=" /fake/tags | tail -1 | cut -d= -f2 ;; esac; }
case "$1 $2" in
  "compose config") printf 'api\npostgres\nredis\ncaddy\n'; cat /fake/services 2>/dev/null ;;
  "compose ps") if [ -f /fake/running ]; then case "$*" in *" -a "*) echo "$5-container" ;; *) echo api-container ;; esac
    elif [ -f /fake/stopped ]; then case "$*" in *" -a "*) echo "$5-container" ;; esac; fi ;;
  "compose run") case "$*" in
      *"intake orphans"*) if [ -f /fake/orphans-missing ]; then echo 'unknown command intake' >&2; exit 127; fi
        if [ -f /fake/orphans-hang ]; then sleep 2; touch /fake/orphans-completed; fi
        if [ -f /fake/orphans ]; then cat /fake/orphans; else echo '{"intakeOrphans":[]}'; fi
        [ ! -f /fake/orphans-fail ] ;;
      *"migrate reads"*) echo '{"reads":{"notes":["id","body"]}}' ;;
      *"migrate check"*) cat > /fake/reads; echo "reads $(cat /fake/reads)" >> /fake/log
        if [ -f /fake/clash ]; then cat /fake/clash >&2; exit 1; fi
        if [ -f /fake/unsafe ]; then exit ${MIGRATE_REFUSED}; fi; [ ! -f /fake/check-crashes ] ;;
      *migrate*) [ ! -f /fake/migrate-fails ] ;;
      *"publish check"*) if [ -f /fake/blocks-refused ]; then echo 'Refused: 1 record version(s) would break' >&2; exit 2; fi ;;
    esac ;;
  "compose up") touch /fake/running; echo "up with $(id_of shop)" >> /fake/log ;;
  "compose rm") rm -f /fake/running ;;
  "compose logs") echo "api-1 | storage down" ;;
  "compose exec") echo made-up-root ;;
  "inspect --format") case "$3" in
      *State*) if [ "$4" = worker-container ] && [ -f /fake/crash ] && [ "$(id_of shop)" = "$(cat /fake/crash)" ]; then
          n=$(( $(cat /fake/restarts 2>/dev/null || echo 0) + 1 )); echo $n > /fake/restarts; echo "running $n none"
        else echo "running 0 healthy"; fi ;;
      *) echo sha256:old ;;
    esac ;;
  "image inspect") id_of "$5" ;;
  "tag "*) t=$3; case "$t" in *:*) ;; *) t="$t:latest" ;; esac; echo "$t=$(id_of "$2")" >> /fake/tags ;;
  "create "*) echo made-up-container ;;
  "run --rm") if [ -f /fake/agent ]; then echo claude; echo @openai/codex; fi; [ ! -f /fake/image-check-fails ] ;;
  "cp "*) case "$2" in
      *:/web/.) [ ! -f /fake/no-web ] && echo "fetch('${WEB_API_URL}/v1/me')" > "$3/main.js" ;;
      *) touch "$3/index.html" ;;
    esac ;;
esac
FAKE
cat > /usr/local/bin/curl <<'FAKE'
#!/bin/sh
latest=$(grep '^shop:latest=' /fake/tags | tail -1 | cut -d= -f2)
if [ -f /fake/bad ] && [ "$latest" = "$(cat /fake/bad)" ]; then exit 22; fi
echo '{"status":"ok"}'
FAKE
chmod +x /usr/local/bin/docker /usr/local/bin/curl
echo 'shop:new=sha256:new' > /fake/tags
`;

/**
 * Run the script in a container with the fakes, after `setup`: its exit code and Docker's calls,
 * then what the `after` script prints there.
 */
function run(script: string, setup = '', after = '') {
  const harness = `${FAKES}
${setup}
cat > /fake/deploy.sh <<'APE_DEPLOY'
${script}APE_DEPLOY
cat > /fake/after.sh <<'APE_AFTER'
${after}
APE_AFTER
set +e
bash /fake/deploy.sh >/fake/out 2>&1
echo "exit=$?"
cat /fake/log
echo ---
cat /fake/out
echo ---
bash /fake/after.sh 2>&1`;
  const result = spawnSync('docker', ['run', '--rm', '-i', NODE_IMAGE, 'bash', '-s'], {
    input: harness,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(`docker run failed: ${result.stderr}`);
  const [calls, out, then = ''] = result.stdout.split('\n---\n') as [string, string, string?];
  const [first, ...all] = calls.trim().split('\n');
  // The process checks' own calls (`deploy-checks.ts`), apart from the steps.
  const looks = /^docker (compose config|compose ps -q -a|inspect --format {{.State)/;
  const log = all.filter((line) => !looks.test(line));
  const code = Number(first?.replace('exit=', ''));
  return { code, log, looked: all.length - log.length, out, after: then.trim() };
}

const ssh = deployScript('shop', state, { ref: 'shop:new', untag: true }, 0);
const running = 'touch /fake/running; echo shop:latest=sha256:old >> /fake/tags';

describe('the deploy script, run with Docker faked', { timeout: 120_000 }, () => {
  it('deploys a healthy image: lock, backup with the old image, migrate, console and web app, restart, health', () => {
    const { code, log, out, after } = run(ssh, running, 'cat /srv/shop/app/main.js');
    expect(code).toBe(SCRIPT_EXIT.deployed);
    const steps = log.filter((line) => !line.startsWith('docker compose exec'));
    expect(steps).toEqual([
      expect.stringMatching(
        /^docker run --rm --network none --user root --entrypoint sh shop:new -c for c in codex claude /,
      ),
      'docker compose ps -a -q api',
      'docker inspect --format {{.Image}} api-container',
      'docker tag sha256:old shop:previous',
      'docker compose run --rm -T ape migrate reads',
      'docker compose run --rm -T ape backup',
      'docker tag shop:new shop',
      'docker compose run --rm -T ape migrate check --reads -',
      'reads {"reads":{"notes":["id","body"]}}',
      'docker compose run --rm -T ape migrate',
      'docker compose run --rm -T ape publish check',
      'docker create shop:new true',
      expect.stringMatching(/^docker cp made-up-container:\/console\/\. /),
      expect.stringMatching(/^docker cp made-up-container:\/web\/\. /),
      'docker rm made-up-container',
      'docker compose up -d --wait --wait-timeout 300 --remove-orphans',
      'up with sha256:new',
      'docker compose run --rm -T ape intake orphans --json',
      'docker image rm shop:new',
      'docker image prune -f --filter label=ape.product=shop',
    ]);
    expect(out).toContain('Health: {"status":"ok"}');
    expect(out).toContain('Every process runs steadily: api');
    expect(intakeWarnings(out)).toEqual([]);
    // The web app Caddy serves calls this server's API, never the image's stand-in.
    expect(out).toContain('Changed the files in /srv/shop/app.');
    expect(after).toBe("fetch('https://192.0.2.10/v1/me')");
  });

  it('deploys an image without a web app (or from before deploy shipped one), its folder left empty', () => {
    const { code, after } = run(ssh, `${running}; touch /fake/no-web`, 'ls -A /srv/shop/app');
    expect(code).toBe(SCRIPT_EXIT.deployed);
    expect(after).toBe('');
  });

  it('reports orphan counts after a healthy release without revoking anything', () => {
    const warnings = [{ extension: 'alpha', count: 2 }];
    const record = JSON.stringify({ intakeOrphans: warnings });
    const { code, log, out } = run(ssh, `${running}; echo '${record}' > /fake/orphans`);
    expect(code).toBe(SCRIPT_EXIT.deployed);
    expect(intakeWarnings(out)).toEqual(warnings);
    expect(log.indexOf('docker compose run --rm -T ape intake orphans --json')).toBeGreaterThan(
      log.indexOf('docker compose up -d --wait --wait-timeout 300 --remove-orphans'),
    );
    expect(log.join('\n')).not.toContain('intake revoke');
  });

  it('still deploys if the orphan check fails, without a rollback', () => {
    const { code, log, out } = run(ssh, `${running}; touch /fake/orphans-fail`);
    expect(code).toBe(SCRIPT_EXIT.deployed);
    expect(log).toContain('docker compose run --rm -T ape intake orphans --json');
    expect(log).not.toContain('docker tag shop:previous shop');
    expect(intakeWarnings(out)).toEqual([{ kind: 'intake-unchecked' }]);
  });

  it('reports an unchecked warning when the release has no intake command and still deploys', () => {
    const { code, log, out } = run(ssh, `${running}; touch /fake/orphans-missing`);
    expect(code).toBe(SCRIPT_EXIT.deployed);
    expect(intakeWarnings(out)).toEqual([{ kind: 'intake-unchecked' }]);
    expect(log).toContain('docker image rm shop:new');
    expect(log).not.toContain('docker tag shop:previous shop');
  });

  it('times out a stuck orphan check, still cleans up, and releases the deploy lock', () => {
    expect(ssh).toContain(
      `timeout --kill-after=5s 120s docker compose run --rm -T ape intake orphans --json </dev/null || printf '%s\\n' '{"intakeOrphans":null}'`,
    );
    const fast = ssh.replace('timeout --kill-after=5s 120s', 'timeout --kill-after=1s 0.1s');
    const { code, log, after, out } = run(
      fast,
      `${running}; touch /fake/orphans-hang`,
      'test ! -f /fake/orphans-completed && flock -n /srv/shop/.deploy.lock true && echo unlocked',
    );
    expect(code).toBe(SCRIPT_EXIT.deployed);
    expect(log).toContain('docker image rm shop:new');
    expect(log).toContain('docker image prune -f --filter label=ape.product=shop');
    expect(after).toBe('unlocked');
    expect(intakeWarnings(out)).toEqual([{ kind: 'intake-unchecked' }]);
  });

  it('refuses a busy deploy lock with a sentence before reading keys', () => {
    const busy = `: > /fake/log
cat > /usr/local/bin/flock <<'BUSY'
#!/bin/sh
exit 1
BUSY
chmod +x /usr/local/bin/flock`;
    const { code, out, log } = run(revokeIntakeScript('shop', 'alpha'), busy);
    expect(code).toBe(1);
    expect(out).toContain(
      'Another deploy of shop is running on this server: run this one again once it ends.',
    );
    expect(log).toEqual([]);
  });

  it('does not check or revoke orphan keys when the new release fails', () => {
    const { code, log } = run(ssh, `${running}; echo sha256:new > /fake/bad`);
    expect(code).toBe(SCRIPT_EXIT.rolledBack);
    expect(log.join('\n')).not.toContain('intake');
  });

  it('goes back when a worker keeps restarting, though the API answers healthy', () => {
    const { code, log, out } = run(
      ssh,
      `${running}; echo worker > /fake/services; echo sha256:new > /fake/crash`,
    );
    expect(code).toBe(SCRIPT_EXIT.rolledBack);
    expect(log.filter((line) => line.startsWith('up with'))).toEqual([
      'up with sha256:new',
      'up with sha256:old',
    ]);
    expect(out).toContain('Not running steadily (stopped, restarting or not healthy): worker');
    expect(out).toContain('The previous image runs again and answers healthy.');
  });

  it('stops before migrating when a migration takes away what the running release reads', () => {
    const { code, log, out } = run(ssh, `${running}; touch /fake/unsafe`);
    expect(code).toBe(SCRIPT_EXIT.unsafeMigration);
    // The check got what the running image said it reads.
    expect(log).not.toContain('docker compose run --rm -T ape migrate');
    expect(log.some((line) => line.startsWith('docker compose up'))).toBe(false);
    expect(log.slice(-2)).toEqual(['docker tag shop:previous shop', 'docker image rm shop:new']);
    expect(out).toContain('Nothing was migrated or restarted: ship the change');
  });

  it("fails, migrating nothing, when the check couldn't run: that is not a refusal", () => {
    const { code, log, out } = run(ssh, `${running}; touch /fake/check-crashes`);
    expect(code).toBe(SCRIPT_EXIT.failed);
    expect(log).not.toContain('docker compose run --rm -T ape migrate');
    expect(log.slice(-2)).toEqual(['docker tag shop:previous shop', 'docker image rm shop:new']);
    expect(out).toContain("The new image's migration check could not run (exit code 1)");
    expect(out).not.toContain('ship the change');
  });

  it.each([
    "Migration payments/0001-init is claimed by both @example/first and @example/second. If it is the same extension under a new name, record the new name: run `update app_migrations set package = '@example/second' where module = 'payments' and package = '@example/first'` on the database; otherwise remove one of the two packages.",
    'La migración payments/0001-init la reclaman tanto @example/first como @example/second.',
  ])('reports a refusal and stops before applying or restarting for %s', (message) => {
    const { code, log, out } = run(
      ssh,
      `${running}\ncat > /fake/clash <<'CLASH'\n${message}\nCLASH`,
    );
    expect(code).toBe(SCRIPT_EXIT.failed);
    expect(out.split('\n').filter((line) => line === message)).toHaveLength(1);
    expect(out).toContain("The new image's migration check refused to proceed");
    expect(out).not.toContain('could not run');
    expect(log.some((line) => line.endsWith(' -T ape migrate'))).toBe(false);
    expect(log.some((line) => line.startsWith('docker compose up'))).toBe(false);
  });

  it('counts a stopped API as the release: kept, backed up and checked against what it reads', () => {
    const { code, log } = run(
      ssh,
      'touch /fake/stopped; echo shop:latest=sha256:old >> /fake/tags',
    );
    expect(code).toBe(SCRIPT_EXIT.deployed);
    expect(log).toEqual(
      expect.arrayContaining([
        'docker tag sha256:old shop:previous',
        'docker compose run --rm -T ape backup',
        'reads {"reads":{"notes":["id","body"]}}',
      ]),
    );
  });

  it('checks a first deploy against nothing read, since no release runs', () => {
    const { code, log } = run(ssh);
    expect(code).toBe(SCRIPT_EXIT.deployed);
    expect(log).toContain('reads {"reads":{}}');
  });

  it('goes back to the previous image, with its console, when the new one is not healthy', () => {
    const { code, log, out } = run(ssh, `${running}; echo sha256:new > /fake/bad`);
    expect(code).toBe(SCRIPT_EXIT.rolledBack);
    const ups = log.filter((line) => line.startsWith('up with'));
    expect(ups).toEqual(['up with sha256:new', 'up with sha256:old']);
    const after = log.slice(log.indexOf('up with sha256:new'));
    expect(after).toEqual(
      expect.arrayContaining([
        'docker image rm shop:new',
        'docker tag shop:previous shop',
        'docker create shop true',
        'docker image prune -f --filter label=ape.product=shop',
      ]),
    );
    expect(out).toContain('The new release did not run healthy');
    expect(out).toContain('The previous image runs again and answers healthy.');
  });

  it('says so when the previous image is not healthy either', () => {
    // A curl that never answers healthy: neither image does.
    const neither = run(
      ssh,
      `${running}; echo sha256:new > /fake/bad; sed -i 's/^if \\[ -f \\/fake\\/bad \\].*$/exit 22/' /usr/local/bin/curl`,
    );
    expect(neither.code).toBe(SCRIPT_EXIT.rollbackFailed);
  });

  it('leaves nothing of a failed first deploy running or served, so the next is a first deploy again', () => {
    // What deploy reads of the server afterwards: what it would build on next.
    const server = `printf "APE_API_URL='https://192.0.2.10'\\n" > /srv/shop/.env; touch /srv/shop/Caddyfile
ls -A /srv/shop/admin /srv/shop/app
cat /srv/shop/failed-deploy.log
cat > /fake/state.sh <<'APE_STATE'
${stateScript('shop')}APE_STATE
bash /fake/state.sh`;
    const first = run(ssh, 'echo sha256:new > /fake/bad', server);
    expect(first.code).toBe(SCRIPT_EXIT.firstFailed);
    expect(first.log).not.toContain('docker compose run --rm -T ape backup');
    const after = first.log.slice(first.log.indexOf('up with sha256:new'));
    expect(after).toEqual([
      'up with sha256:new',
      'docker image rm shop',
      'docker image rm shop:new',
      'docker compose logs --no-color api',
      'docker compose rm -s -f api',
    ]);
    expect(first.out).toContain(
      'This was the first deploy, with no previous image to go back to: it was stopped and removed (api), so nothing of shop runs or is served now. Its logs: /srv/shop/failed-deploy.log',
    );
    // The console's and the web app's folders are empty again, the logs kept for a person, and
    // the server says no API runs: the next deploy builds and ships, never "unchanged".
    const [folders, state] = first.after.split('api-1 | storage down');
    expect(folders?.trim().split('\n')).toEqual(['/srv/shop/admin:', '', '/srv/shop/app:']);
    expect(parseState(state ?? '', 'm@h', 'shop').running).toBe('');
  });

  it('untags the image of a first deploy that stopped before restarting, so setup starts nothing', () => {
    const { code, log } = run(ssh, 'touch /fake/migrate-fails');
    expect(code).toBe(SCRIPT_EXIT.failed);
    expect(log.slice(-2)).toEqual(['docker image rm shop', 'docker image rm shop:new']);
  });

  it('changes nothing while another deploy holds the lock', () => {
    const { code, log, out } = run(
      ssh,
      `${running}; (exec 9>/srv/shop/.deploy.lock; flock 9; sleep 30) & sleep 1`,
    );
    expect(code).toBe(SCRIPT_EXIT.busy);
    expect(log).toEqual([]);
    expect(out).toContain('Another deploy of shop is running on this server');
  });

  it('restarts nothing when the migration fails, and keeps the image that runs', () => {
    const { code, log } = run(ssh, `${running}; touch /fake/migrate-fails`);
    expect(code).toBe(SCRIPT_EXIT.failed);
    expect(log.some((line) => line.startsWith('docker compose up'))).toBe(false);
    expect(log.slice(-2)).toEqual(['docker tag shop:previous shop', 'docker image rm shop:new']);
  });

  it('checks published content after migrating and before the switch; a refusal restarts nothing', () => {
    const at = (text: string) => ssh.indexOf(text);
    expect(at('ape migrate </dev/null')).toBeLessThan(at('ape publish check'));
    expect(at('ape publish check')).toBeLessThan(at('files_from "$new"'));
    expect(at('ape publish check')).toBeLessThan(at('docker compose up -d'));
    // The owner's --accept-newer-content reaches the check; without it, nothing is accepted.
    expect(ssh).not.toContain('--accept-newer-content');
    const accepting = deployScript(
      'shop',
      state,
      { ref: 'shop:new', untag: true, acceptNewerContent: true },
      0,
    );
    expect(accepting).toContain('ape publish check --accept-newer-content </dev/null');
    // The check only reads: nothing to put back on any later way out.
    expect(ssh).not.toMatch(/publish restore|blocks_unwind|--write/);
    // Refused: the image goes back and nothing restarts, so the running release keeps serving.
    const refused = run(ssh, `${running}; touch /fake/blocks-refused`);
    expect(refused.code).toBe(SCRIPT_EXIT.blocksRefused);
    expect(refused.log.some((line) => line.startsWith('docker compose up'))).toBe(false);
    expect(refused.log.slice(-3)).toEqual([
      'docker compose run --rm -T ape publish check',
      'docker tag shop:previous shop',
      'docker image rm shop:new',
    ]);
    expect(refused.out).toContain('Refused: 1 record version(s) would break');
  });

  it("keeps, promotes and untags each built container's image with the product's, and goes back with it", () => {
    const built = deployScript(
      'shop',
      state,
      { ref: 'shop:new', untag: true, built: { source: 'new', names: ['counter'] } },
      0,
    );
    const loaded = `${running}; echo shop-counter:new=sha256:newc >> /fake/tags`;
    const { code, log } = run(built, loaded);
    expect(code).toBe(SCRIPT_EXIT.deployed);
    const steps = log.filter((line) => !/^docker (compose exec|create|cp|rm )/.test(line));
    expect(steps).toEqual([
      expect.stringMatching(/^docker run --rm --network none /),
      'docker compose ps -a -q api',
      'docker compose ps -q counter',
      'docker inspect --format {{.Image}} api-container',
      'docker tag sha256:old shop-counter:previous',
      'docker inspect --format {{.Image}} api-container',
      'docker tag sha256:old shop:previous',
      'docker compose run --rm -T ape migrate reads',
      'docker compose run --rm -T ape backup',
      'docker tag shop:new shop',
      'docker compose run --rm -T ape migrate check --reads -',
      'reads {"reads":{"notes":["id","body"]}}',
      'docker compose run --rm -T ape migrate',
      'docker compose run --rm -T ape publish check',
      'docker tag shop-counter:new shop-counter',
      'docker compose up -d --wait --wait-timeout 300 --remove-orphans',
      'up with sha256:new',
      'docker compose run --rm -T ape intake orphans --json',
      'docker image rm shop:new',
      'docker image rm shop-counter:new',
      'docker image prune -f --filter label=ape.product=shop',
    ]);
    // Never a volume removed: the container's data stays across the deploy.
    expect(built).not.toMatch(/volume rm|down -v|--volumes/);
    const back = run(built, `${loaded}; echo sha256:new > /fake/bad`);
    expect(back.code).toBe(SCRIPT_EXIT.rolledBack);
    const after = back.log.slice(back.log.indexOf('docker tag shop:previous shop'));
    expect(after).toContain('docker tag shop-counter:previous shop-counter');
  });

  it('refuses an image that holds a coding agent before any step, naming what it found', () => {
    const { code, log, out } = run(ssh, `${running}; touch /fake/agent`);
    expect(code).toBe(SCRIPT_EXIT.devTooling);
    expect(log).toEqual([
      expect.stringMatching(/^docker run --rm --network none /),
      'docker image rm shop:new',
    ]);
    expect(out).toContain(
      'The image holds a coding agent or development tooling: claude @openai/codex - a staging',
    );
  });

  it('fails, changing nothing, when the image could not be checked: never passed unchecked', () => {
    const { code, log, out } = run(ssh, `${running}; touch /fake/image-check-fails`);
    expect(code).toBe(SCRIPT_EXIT.failed);
    expect(log.slice(1)).toEqual(['docker image rm shop:new']);
    expect(out).toContain('The image could not be checked');
  });

  it('refuses an image other than the approved one before any step (--local)', () => {
    // A real digest, and another the approval names: refused for the mismatch, not for its form.
    const other = `sha256:${'d'.repeat(64)}`;
    const approved = deployScript('shop', state, { ref: 'shop:new', approved: other }, 0);
    const refused = run(
      approved,
      `${running}; echo shop:new=sha256:${'c'.repeat(64)} >> /fake/tags`,
    );
    expect(refused.code).toBe(SCRIPT_EXIT.notApproved);
    expect(refused.log).toEqual([
      'docker image inspect --format {{if .Descriptor}}containerd{{else}}{{.Id}}{{end}} shop:new',
    ]);
    const config = `sha256:${'b'.repeat(64)}`;
    const right = run(
      deployScript('shop', state, { ref: 'shop:new', approved: config }, 0),
      `${running}; echo shop:new=${config} >> /fake/tags`,
    );
    expect(right.code).toBe(SCRIPT_EXIT.deployed);
    expect(right.log).not.toContain('docker image rm shop:new');
  });
});
