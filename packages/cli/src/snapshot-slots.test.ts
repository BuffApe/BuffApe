import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { SnapshotRefused } from './commands/prototype/snapshot-env.ts';
import {
  gitFolders,
  slotLock,
  takeRunLocks,
  worktreeLock,
} from './commands/prototype/snapshot-slots.ts';
import { gitIn, type WorktreeFixture, worktreeFixture } from './test/snapshot-worktree-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const where = vi.hoisted(() => ({ root: '' }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => where.root,
  loadEnv: () => ({
    APE_ENV: 'development',
    APE_APP_URL: 'http://127.0.0.1:9',
    APE_ADMIN_URL: 'http://127.0.0.1:9',
    APE_API_URL: 'http://127.0.0.1:9',
  }),
}));

let fixture: WorktreeFixture;
const leases: { release(): void }[] = [];
const files = {
  '.env.example': 'APE_ENV=development\n',
  'prototype/scenes.ts': 'export default { scenes: [], flows: [] };\n',
};
const extra = (name: string) => {
  const path = join(fixture.linked, '..', name);
  gitIn(fixture.main, 'worktree', 'add', '-q', '-b', `change/${name}`, path);
  return path;
};

beforeEach(() => {
  fixture = worktreeFixture(files);
  vi.stubEnv('LC_ALL', 'en');
});
afterEach(() => {
  for (const lease of leases.splice(0)) lease.release();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  fixture.remove();
});

async function run(root: string) {
  where.root = root;
  const out: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((line) => void out.push(String(line)));
  const error = vi.spyOn(console, 'error').mockImplementation((l) => void out.push(String(l)));
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  try {
    await snapshot({ json: true });
    return { code: Number(process.exitCode ?? 0), text: out.join('\n') };
  } finally {
    log.mockRestore();
    error.mockRestore();
    stdout.mockRestore();
    process.exitCode = undefined;
  }
}

describe('locks', () => {
  it('puts the worktree lock in its own git folder and the slots in the common one', () => {
    const { worktree, common } = gitFolders(fixture.linked);
    expect(worktreeLock(fixture.linked)).toBe(join(worktree, 'ape-snapshot.lock'));
    expect(slotLock(fixture.linked, 2)).toBe(join(common, 'ape-snapshot-slot-2.lock'));
    expect(worktree).not.toBe(common);
  });

  it('refuses a second snapshot of the same worktree, and frees the lock when the first ends', async () => {
    const first = await takeRunLocks(fixture.linked);
    expect(existsSync(worktreeLock(fixture.linked))).toBe(true);
    await expect(takeRunLocks(fixture.linked)).rejects.toThrow(SnapshotRefused);
    await expect(takeRunLocks(fixture.linked)).rejects.toThrow(/Another snapshot of this change/);
    first.release();
    expect(existsSync(worktreeLock(fixture.linked))).toBe(false);
    leases.push(await takeRunLocks(fixture.linked));
  });

  it('refuses a third worktree run, leaving nothing of its own held', async () => {
    const two = extra('two');
    const three = extra('three');
    leases.push(await takeRunLocks(fixture.linked), await takeRunLocks(two));
    await expect(takeRunLocks(three)).rejects.toThrow(/Two snapshots are already running/);
    expect(existsSync(worktreeLock(three))).toBe(false);
  });

  it('hands a freed slot to the next run', async () => {
    const two = extra('two');
    const three = extra('three');
    const first = await takeRunLocks(fixture.linked);
    leases.push(await takeRunLocks(two));
    first.release();
    leases.push(await takeRunLocks(three));
  });

  it('refuses a third worktree snapshot at the command, but runs a main snapshot beside two', async () => {
    const two = extra('two');
    const three = extra('three');
    leases.push(await takeRunLocks(fixture.linked), await takeRunLocks(two));
    const refused = await run(three);
    expect(refused.code).toBe(2);
    expect(refused.text).toContain('Two snapshots are already running');
    const main = await run(fixture.main);
    expect(main.code).toBe(0);
    expect(existsSync(worktreeLock(fixture.main))).toBe(false);
  });

  it('refuses the same change twice at the command', async () => {
    leases.push(await takeRunLocks(fixture.linked));
    const refused = await run(fixture.linked);
    expect(refused.code).toBe(2);
    expect(refused.text).toContain('Another snapshot of this change');
  });

  it('releases both locks when a run ends, so the next one starts', async () => {
    const first = await run(fixture.linked);
    expect(first.code).toBe(0);
    expect(existsSync(worktreeLock(fixture.linked))).toBe(false);
    expect(existsSync(slotLock(fixture.linked, 1))).toBe(false);
    expect((await run(fixture.linked)).code).toBe(0);
  });
});

describe("main's evidence", () => {
  it('is never written, locked or read by a worktree run', async () => {
    const { common } = gitFolders(fixture.linked);
    const evidence = join(common, 'ape-snapshot-evidence.json');
    writeFileSync(evidence, '{"kept":"as it was"}');
    const before = readFileSync(evidence);
    const { code } = await run(fixture.linked);
    expect(code).toBe(0);
    expect(readFileSync(evidence).equals(before)).toBe(true);
    expect(existsSync(join(common, 'ape-snapshot-validation.lock'))).toBe(false);
  });
});
