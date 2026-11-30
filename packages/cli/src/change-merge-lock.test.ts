import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultMergeTools, locked, mergingChange } from './commands/change-merge.ts';
import { lockOwnerGone, lockText, reclaimDeadLock } from './commands/change-merge-lock.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-lock-'));
  roots.push(root);
  execFileSync('git', ['init', '--quiet', '-b', 'main'], { cwd: root });
  return { root, lock: join(root, '.git', 'ape-merge.lock') };
}
/** A lock text for another owner; `over` changes what it says about where it runs. */
const owned = (pid: number, over: Record<string, unknown> = {}, change = 'C-001') =>
  `${change}\n${JSON.stringify({
    ...JSON.parse(lockText(change).split('\n')[1] ?? ''),
    pid,
    ...over,
  })}\n`;
const run = (root: string, hold = 0) =>
  locked(root, 'C-001', defaultMergeTools, async () => {
    await new Promise((done) => setTimeout(done, hold));
    return 'merged' as never;
  });
const DEAD = 2_147_000_000;
const gone = async () => null;
const same = (ms: number) => async () => ms;

describe('the merge lock names its owner', () => {
  it('writes the change id on the first line, then the owner and where it runs, and mergingChange reads the id', async () => {
    const { root, lock } = repo();
    const text = lockText('C-001');
    expect(text.split('\n')[0]).toBe('C-001');
    expect(JSON.parse(text.split('\n')[1] ?? '')).toMatchObject({
      pid: process.pid,
      host: hostname(),
      platform: process.platform,
    });
    writeFileSync(lock, text);
    expect(await mergingChange(root)).toBe('C-001');
    rmSync(lock);
    let inside = '';
    await locked(root, 'C-002', defaultMergeTools, async () => {
      inside = readFileSync(lock, 'utf8');
      return 'merged' as never;
    });
    expect(inside.split('\n')[0]).toBe('C-002');
    expect(existsSync(lock)).toBe(false);
  });

  it('writing it asks the system nothing (no process query on the merge path)', () => {
    const before = Date.now();
    for (let n = 0; n < 200; n++) lockText('C-001');
    expect(Date.now() - before).toBeLessThan(500);
  });

  it('takes over a lock whose owner process is gone', async () => {
    const { root, lock } = repo();
    writeFileSync(lock, owned(DEAD));
    expect(await run(root)).toBe('merged');
    expect(existsSync(lock)).toBe(false);
  });

  it('respects a lock whose owner is alive: this very process, by its real start time', async () => {
    const { root, lock } = repo();
    const text = lockText('C-001');
    writeFileSync(lock, text);
    expect(await run(root)).toMatchObject({ ok: false, reason: 'busy' });
    expect(readFileSync(lock, 'utf8')).toBe(text);
  }, 30_000);

  it('judges a pid by its start time: another time is a reused pid (gone), about the same is the process', async () => {
    const { lock } = repo();
    const text = owned(4242, { started: 1_000_000_000_000 });
    writeFileSync(lock, text);
    const alive = { pid: 4242, started: 'x' };
    const read = async () => alive;
    expect(await reclaimDeadLock(lock, read, same(1_000_000_005_000))).toBe(false);
    expect(readFileSync(lock, 'utf8')).toBe(text);
    expect(await reclaimDeadLock(lock, read, same(1_000_000_120_000))).toBe(true);
    expect(existsSync(lock)).toBe(false);
  });

  it('leaves a lock alone when its owner cannot be told, or its start cannot be read', async () => {
    const { lock } = repo();
    writeFileSync(lock, owned(4242));
    expect(await reclaimDeadLock(lock, async () => undefined)).toBe(false);
    expect(await reclaimDeadLock(lock, async () => ({ pid: 4242, started: 'x' }), same(NaN))).toBe(
      false,
    );
    expect(await reclaimDeadLock(lock, gone)).toBe(true);
  });

  it('respects an old-format lock, a release, a lock without where it runs, and another computer', async () => {
    const { root, lock } = repo();
    const bare = JSON.parse(lockText('C-001').split('\n')[1] ?? '');
    delete bare.platform;
    for (const text of [
      'C-001',
      'release',
      `C-001\n${JSON.stringify({ ...bare, pid: DEAD })}\n`,
      owned(DEAD, { host: 'another-computer' }),
      'C-001\nnot json\n',
    ]) {
      writeFileSync(lock, text);
      expect(await reclaimDeadLock(lock, gone)).toBe(false);
      expect(await run(root)).toMatchObject({ ok: false, reason: 'busy' });
      expect(readFileSync(lock, 'utf8')).toBe(text);
    }
  });

  it('never takes a lock from another platform or pid namespace, whatever its pid says', async () => {
    const { lock } = repo();
    // The same host name, but a Windows studio's lock read from WSL, or a container's, or the reverse.
    // (Never the machine's real namespace: 4026531836 is a Linux host's own, so a fake one is a small number.)
    for (const over of [
      { platform: process.platform === 'win32' ? 'linux' : 'win32' },
      { ns: 'pid:[1]' },
      { platform: 'linux', ns: 'pid:[2]' },
    ]) {
      const text = owned(DEAD, over);
      writeFileSync(lock, text);
      expect(await reclaimDeadLock(lock, gone)).toBe(false);
      expect(readFileSync(lock, 'utf8')).toBe(text);
    }
  });

  it('does not take a lock another process is already taking over, but replaces a claim left by one that died', async () => {
    const { lock } = repo();
    writeFileSync(lock, owned(DEAD));
    writeFileSync(`${lock}.claim`, '');
    expect(await reclaimDeadLock(lock, gone)).toBe(false);
    expect(existsSync(lock)).toBe(true);
    const old = new Date(Date.now() - 120_000);
    utimesSync(`${lock}.claim`, old, old);
    expect(await reclaimDeadLock(lock, gone)).toBe(true);
    expect(existsSync(lock)).toBe(false);
    expect(existsSync(`${lock}.claim`)).toBe(false);
  });

  it('with two takers of one dead lock, only one merges', async () => {
    const { root, lock } = repo();
    writeFileSync(lock, owned(DEAD));
    const results = await Promise.all([run(root, 3000), run(root, 3000)]);
    expect(results.filter((r) => String(r) === 'merged')).toHaveLength(1);
    expect(results.filter((r) => typeof r === 'object' && r.reason === 'busy')).toHaveLength(1);
    expect(existsSync(lock)).toBe(false);
  }, 30_000);
});

describe('who is the owner now', () => {
  const owner = { started: 1_000_000_000_000, ticks: '5000', boot: 'boot-a' };
  const at = (started: string, boot?: string) => ({ pid: 1, started, ...(boot ? { boot } : {}) });

  it('writes this process’s fixed wall-clock start, not an uptime sum a sleeping machine would skew', () => {
    const written = JSON.parse(lockText('C-001').split('\n')[1] ?? '');
    expect(written.started).toBe(Math.round(performance.timeOrigin));
  });

  it('on the exact Linux path, a stored start an hour off a live owner is still the owner', () => {
    const skewed = { ...owner, started: owner.started + 3_600_000 };
    // Same ticks and boot id: the same process, whatever the clocks say.
    expect(lockOwnerGone(skewed, at('5000', 'boot-a'), owner.started)).toBe(false);
    // Another start tick, or another boot, is a reused pid or a restarted machine.
    expect(lockOwnerGone(owner, at('5001', 'boot-a'), owner.started)).toBe(true);
    expect(lockOwnerGone(owner, at('5000', 'boot-b'), owner.started)).toBe(true);
  });

  it('without exact facts, only a start time more than a minute off is another process', () => {
    const ms = { started: 1_000_000_000_000 };
    expect(lockOwnerGone(ms, at('x'), ms.started + 30_000)).toBe(false);
    expect(lockOwnerGone(ms, at('x'), ms.started + 120_000)).toBe(true);
    expect(lockOwnerGone(ms, at('x'), undefined)).toBe(false);
    // The reader gave no boot id (not Linux): the stored ticks are not used.
    expect(lockOwnerGone(owner, at('9999'), owner.started + 1_000)).toBe(false);
  });
});

describe('a takeover that loses', () => {
  it.each(['claim', 'lock'])(
    'keeps the lock when its %s changes during checkout cleanup',
    async (changed) => {
      const { lock } = repo();
      const name = 'ape-merge-Ab1234';
      const claim = `${lock}.claim`;
      const original = `${owned(DEAD)}${name}\n`;
      const replacement = lockText('C-002');
      writeFileSync(lock, original);

      const reclaimed = await reclaimDeadLock(lock, gone, undefined, async (checkout) => {
        expect(checkout).toBe(name);
        if (changed === 'claim') writeFileSync(claim, 'second-taker');
        else writeFileSync(lock, replacement);
        return true;
      });

      expect(reclaimed).toBe(false);
      expect(readFileSync(lock, 'utf8')).toBe(changed === 'claim' ? original : replacement);
      if (changed === 'claim') expect(readFileSync(claim, 'utf8')).toBe('second-taker');
      else expect(existsSync(claim)).toBe(false);
    },
  );

  it('only one of several takers of one dead lock wins, the others answer false', async () => {
    const { lock } = repo();
    writeFileSync(lock, owned(DEAD));
    const results = await Promise.all([1, 2, 3, 4].map(() => reclaimDeadLock(lock, gone)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(existsSync(lock)).toBe(false);
    expect(existsSync(`${lock}.claim`)).toBe(false);
  });

  it('two takers that both see the same crashed claim cannot both take it', async () => {
    const { lock } = repo();
    writeFileSync(lock, owned(DEAD));
    writeFileSync(`${lock}.claim`, 'crashed');
    const old = new Date(Date.now() - 120_000);
    utimesSync(`${lock}.claim`, old, old);
    const results = await Promise.all([reclaimDeadLock(lock, gone), reclaimDeadLock(lock, gone)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(existsSync(`${lock}.claim`)).toBe(false);
  });

  it('a taker finding the lock already gone answers busy, never a crash', async () => {
    const { root, lock } = repo();
    writeFileSync(lock, owned(DEAD));
    const results = await Promise.all([run(root, 3000), run(root, 3000), run(root, 3000)]);
    expect(results.filter((r) => String(r) === 'merged')).toHaveLength(1);
    expect(results.filter((r) => typeof r === 'object' && r.reason === 'busy')).toHaveLength(2);
  }, 30_000);

  it('never removes a claim that is not its own', async () => {
    const { lock } = repo();
    writeFileSync(lock, owned(DEAD));
    // A taker whose lock vanished under it leaves the other's claim alone.
    writeFileSync(`${lock}.claim`, 'someone-elses');
    expect(await reclaimDeadLock(lock, gone)).toBe(false);
    expect(readFileSync(`${lock}.claim`, 'utf8')).toBe('someone-elses');
  });
});
