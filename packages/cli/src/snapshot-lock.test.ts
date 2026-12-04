import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

const failing = vi.hoisted(() => ({ writes: false }));
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  return {
    ...actual,
    writeFileSync: (...args: Parameters<typeof actual.writeFileSync>) => {
      if (failing.writes) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      return actual.writeFileSync(...args);
    },
  };
});

import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import * as facts from './commands/ui/chat/process-facts.ts';
import { checkAfterMerge } from './commands/ui/post-merge.ts';
import { releaseApproval } from './commands/ui/release-approval.ts';
import { snapshotFiles } from './commands/ui/snapshot-evidence.ts';
import { takeSnapshotLock } from './commands/ui/snapshot-lock.ts';
import { mergeView } from './commands/ui/snapshot-view.ts';
import { child, clearProducts, git, product } from './test/change-environment-fixture.ts';
import { diagnosticRun } from './test/snapshot-diagnostics.ts';
import { deploy, studio } from './test/snapshot-evidence-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

// Each test runs a real snapshot; under a full parallel run one can pass 5 s.
vi.setConfig({ testTimeout: 15_000 });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  clearProducts();
});

it('a failed own identity query names the lock path without inventing a lock or advising its deletion', async () => {
  const { root } = product(true);
  const path = snapshotFiles(root).lock;
  await expect(
    takeSnapshotLock(path, { own: async () => undefined, read: async () => undefined }),
  ).rejects.toThrow('check its lock');
  await expect(
    takeSnapshotLock(path, { own: async () => undefined, read: async () => undefined }),
  ).rejects.toThrow('check its lock');
  expect(existsSync(path)).toBe(false);
  await expect(
    takeSnapshotLock(path, {
      own: async () => {
        throw new Error('CIM blocked');
      },
      read: async () => undefined,
    }),
  ).rejects.toThrow('check its lock');
  expect(existsSync(path)).toBe(false);
  expect(releaseApproval(root).status).toBe(409);
  const start = vi.fn(() => child());
  const ui = await studio(root, start);
  try {
    expect((await ui.post('/api/run', deploy)).status).toBe(409);
    expect(start).not.toHaveBeenCalled();
  } finally {
    await ui.close();
  }
});

it('an unidentifiable existing owner is never reclaimed and gets an honest path message', async () => {
  const { root } = product(true);
  const path = snapshotFiles(root).lock;
  const record = JSON.stringify({
    id: 'unknown',
    host: hostname(),
    process: { pid: process.pid, started: 'unverifiable' },
  });
  writeFileSync(path, record);
  await expect(
    takeSnapshotLock(path, {
      own: async () => ({ pid: process.pid, started: 'current' }),
      read: async () => undefined,
    }),
  ).rejects.toThrow('check its lock');
  expect(readFileSync(path, 'utf8')).toBe(record);
  await expect(
    takeSnapshotLock(path, {
      own: async () => ({ pid: process.pid, started: 'current' }),
      read: async () => {
        throw new Error('CIM blocked');
      },
    }),
  ).rejects.toThrow('check its lock');
  expect(readFileSync(path, 'utf8')).toBe(record);
  expect(releaseApproval(root).status).toBe(409);
});

it('a different start time proves PID reuse and permits reclaim while the unrelated process stays alive', async () => {
  const { root } = product(true);
  const path = snapshotFiles(root).lock;
  const own = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
    cwd: root,
    env: snapshotEnvironment(),
    stdio: 'ignore',
    windowsHide: true,
  });
  const closed = new Promise((resolve) => own.once('close', resolve));
  try {
    await new Promise((resolve) => own.once('spawn', resolve));
    writeFileSync(
      path,
      JSON.stringify({ id: 'old', host: hostname(), process: { pid: own.pid, started: '0' } }),
    );
    const lease = await takeSnapshotLock(path, {
      own: async () => ({ pid: process.pid, started: 'test-process' }),
      read: async (pid) => ({ pid, started: 'current-unrelated-process' }),
    });
    expect(own.exitCode).toBeNull();
    lease.release();
    expect(existsSync(path)).toBe(false);
  } finally {
    own.kill('SIGKILL');
    await closed;
  }
}, 20_000);

it('a throw and Stop both close evidence and release the running Snapshot lock', async () => {
  const { root } = product(true);
  const commit = git(root, 'rev-parse', 'HEAD');
  expect(
    mergeView(
      await checkAfterMerge(root, { ok: true, commit }, async () => {
        throw new Error('checkout-1 failed');
      }),
    ),
  ).toMatchObject({ ok: false, detail: expect.stringContaining(commit) });
  expect(existsSync(snapshotFiles(root).lock)).toBe(false);
  const stopped = new AbortController();
  stopped.abort();
  expect(
    (
      await checkAfterMerge(
        root,
        { ok: true, commit },
        async () => diagnosticRun({ state: 'passed' }),
        stopped.signal,
      )
    ).ok,
  ).toBe(false);
  expect(existsSync(snapshotFiles(root).lock)).toBe(false);
  expect(releaseApproval(root).status).toBe(409);
});

it('the merge fast path takes no Snapshot lock and makes no process identity query', async () => {
  const { root } = product(true);
  const query = vi.spyOn(facts, 'studioFacts').mockRejectedValue(new Error('CIM blocked'));
  expect(
    await mergeOne(root, 'C-001', { ...defaultMergeTools, check: async () => true }),
  ).toMatchObject({ ok: true });
  expect(query).not.toHaveBeenCalled();
  expect(existsSync(snapshotFiles(root).evidence)).toBe(false);
  expect(releaseApproval(root).status).toBe(409);
}, 30_000);

const identity = { pid: 4242, started: 'dead-start' };
const record = (id: string, started = identity.started) =>
  JSON.stringify({ id, host: hostname(), process: { pid: identity.pid, started } });
const me = { own: async () => ({ pid: process.pid, started: 'me' }) };
const dead = { ...me, read: async () => null };
const alive = { ...me, read: async (pid: number) => ({ pid, started: identity.started }) };
const folders: string[] = [];
function lockPath(name = 'ape-snapshot.lock') {
  const dir = mkdtempSync(join(tmpdir(), 'ape-lock-'));
  folders.push(dir);
  return join(dir, name);
}
afterEach(() => {
  failing.writes = false;
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it.each(['ape-snapshot.lock', 'ape-snapshot-slot-1.lock'])(
  'reclaims the %s of a proven dead owner, and never one whose owner is alive',
  async (name) => {
    const path = lockPath(name);
    writeFileSync(path, record('old'));
    await expect(takeSnapshotLock(path, alive)).rejects.toThrow('check its lock');
    expect(readFileSync(path, 'utf8')).toBe(record('old'));
    const lease = await takeSnapshotLock(path, dead);
    expect(JSON.parse(readFileSync(path, 'utf8')).id).not.toBe('old');
    lease.release();
    expect(existsSync(path)).toBe(false);
  },
);

it('removes a claim left by a dead holder and takes the lock', async () => {
  const path = lockPath();
  writeFileSync(path, record('old'));
  writeFileSync(`${path}.claim`, record('dead-claim'));
  const lease = await takeSnapshotLock(path, dead);
  expect(existsSync(`${path}.claim`)).toBe(false);
  lease.release();
  expect(existsSync(path)).toBe(false);
});

it('removes a dead claim even when no lock is left behind', async () => {
  const path = lockPath();
  writeFileSync(`${path}.claim`, record('dead-claim'));
  const lease = await takeSnapshotLock(path, dead);
  expect(existsSync(path)).toBe(true);
  lease.release();
});

it('reads busy for a claim whose owner is alive, unreadable or on another host', async () => {
  const path = lockPath();
  writeFileSync(path, record('old'));
  writeFileSync(`${path}.claim`, record('live-claim'));
  await expect(takeSnapshotLock(path, alive)).rejects.toThrow('check its lock');
  expect(readFileSync(`${path}.claim`, 'utf8')).toBe(record('live-claim'));
  writeFileSync(`${path}.claim`, '{ not json');
  await expect(takeSnapshotLock(path, dead)).rejects.toThrow('check its lock');
  expect(readFileSync(`${path}.claim`, 'utf8')).toBe('{ not json');
  writeFileSync(
    `${path}.claim`,
    JSON.stringify({ id: 'elsewhere', host: 'another-host', process: identity }),
  );
  await expect(takeSnapshotLock(path, dead)).rejects.toThrow('check its lock');
  expect(readFileSync(path, 'utf8')).toBe(record('old'));
});

it('reads busy, never free, when the lock file cannot be created (EPERM)', async () => {
  const path = lockPath();
  failing.writes = true;
  await expect(takeSnapshotLock(path, dead)).rejects.toThrow('check its lock');
  failing.writes = false;
  expect(existsSync(path)).toBe(false);
  mkdirSync(join(path, '..', 'sub'));
  const held = await takeSnapshotLock(path, dead);
  failing.writes = true;
  await expect(takeSnapshotLock(path, dead)).rejects.toThrow('check its lock');
  held.release();
});
