// The deploy's step over published content, run for real in a Linux container with Docker faked,
// the way `deploy-script.ts` runs it (after the migrations, before the switch): a refusal puts the
// image back and stops with its own exit code, so the release that runs keeps serving; a check
// that couldn't run fails the same way; a pass goes on to the switch.
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { PUBLISH_REFUSED } from './commands/publish-check.ts';
import { blocksCheck } from './commands/server/blocks-check.ts';
import { NODE_IMAGE } from './commands/server/image.ts';

const REFUSED = 9;
const FAILED = 1;
const CHECK = 'docker compose run --rm -T ape publish check';

/** A fake `docker`: logs each call; the check answers as told. */
const FAKES = `
mkdir -p /fake
cat > /usr/local/bin/docker <<'FAKE'
#!/bin/sh
echo "docker $*" >> /fake/log
case "$*" in
  *"publish check"*) echo "checked"; exit $(cat /fake/check 2>/dev/null || echo 0) ;;
esac
FAKE
chmod +x /usr/local/bin/docker
`;

function run(setup: string) {
  const script = `set -eu
put_back() { echo put_back >> /fake/log; }
${blocksCheck(REFUSED, FAILED)}echo "switched" >> /fake/log
`;
  const harness = `${FAKES}
${setup}
cat > /fake/step.sh <<'APE_STEP'
${script}APE_STEP
set +e
bash /fake/step.sh >/fake/out 2>&1
echo "exit=$?"
cat /fake/log
echo ---
cat /fake/out`;
  const result = spawnSync('docker', ['run', '--rm', '-i', NODE_IMAGE, 'bash', '-s'], {
    input: harness,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(`docker run failed: ${result.stderr}`);
  const [calls, out = ''] = result.stdout.split('\n---\n') as [string, string?];
  const [first, ...log] = calls.trim().split('\n');
  return { code: Number(first?.replace('exit=', '')), log, out };
}

describe("the deploy's check of published content, with Docker faked", { timeout: 120_000 }, () => {
  it('refuses and puts the image back when a record would break: nothing switches', () => {
    const { code, log, out } = run(`echo ${PUBLISH_REFUSED} > /fake/check`);
    expect(code).toBe(REFUSED);
    expect(log).toEqual([CHECK, 'put_back']);
    expect(out).toContain('the release that runs keeps serving, and no record was changed');
  });

  it("fails when the check couldn't run, putting the image back", () => {
    const { code, log, out } = run('echo 1 > /fake/check');
    expect(code).toBe(FAILED);
    expect(log).toEqual([CHECK, 'put_back']);
    expect(out).toContain('could not run (exit code 1)');
  });

  it('goes on to the switch when every record passes', () => {
    const { code, log, out } = run('');
    expect(code).toBe(0);
    expect(log).toEqual([CHECK, 'switched']);
    expect(out).toContain('checked');
  });

  it("passes the owner's --accept-newer-content to the check, and only then", () => {
    expect(blocksCheck(REFUSED, FAILED, true)).toContain(
      `${CHECK} --accept-newer-content </dev/null`,
    );
    expect(blocksCheck(REFUSED, FAILED)).not.toContain('--accept-newer-content');
  });
});
