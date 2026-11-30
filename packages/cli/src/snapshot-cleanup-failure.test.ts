import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { inSnapshotFolder } from './commands/prototype/snapshot-storage.ts';

// A folder Windows will not let go of (a virus scan, a held file): moving or removing it fails.
const own = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
const busy = vi.hoisted(() => ({ publish: 0, code: 'EBUSY' }));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return {
    ...fs,
    renameSync: (from: string, to: string) => {
      const held = Object.assign(new Error(busy.code), { code: busy.code });
      // A dev server's file watcher holds a folder open: the backup cannot be restored now...
      if (/held[^/\\]*[/\\]previous$/.test(String(from))) throw Object.assign(held, { path: from });
      // ...and, for a few tries, the finished snapshot cannot be published.
      if (busy.publish > 0 && /[/\\]snapshot$/.test(String(from))) {
        busy.publish--;
        throw held;
      }
      // The run's own cleanup, after its snapshot was published.
      if (String(to).endsWith(`.run-${own}`))
        throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      return fs.renameSync(from, to);
    },
    rmSync: (path: string, ...rest: [object?]) => {
      if (String(path).includes('held')) throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      return fs.rmSync(path, ...rest);
    },
  };
});

let dir = '';
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

it('a run that published its snapshot is a pass even when a stale run folder cannot be removed', async () => {
  dir = await mkdtemp(join(tmpdir(), 'ape-cleanup-'));
  const stale = join(dir, 'held.run-11111111-1111-1111-1111-111111111111');
  await mkdir(join(stale, 'snapshot'), { recursive: true });
  const done = await inSnapshotFolder(dir, 'abc1234', undefined, async (out) => {
    await writeFile(join(out, 'report.json'), '{"createdAt":"2026-11-18T00:00:00.000Z"}');
    return 'passed';
  });
  expect(done).toBe('passed');
  expect(await readFile(join(dir, 'abc1234', 'report.json'), 'utf8')).toContain('createdAt');
  expect((await readdir(dir)).includes('abc1234')).toBe(true);
});

it('a run that published its snapshot is a pass even when its own cleanup fails at the end', async () => {
  dir = await mkdtemp(join(tmpdir(), 'ape-cleanup-'));
  const done = await inSnapshotFolder(dir, 'abc1234', own, async (out) => {
    await writeFile(join(out, 'report.json'), '{"createdAt":"2026-11-18T00:00:00.000Z"}');
    return 'passed';
  });
  expect(done).toBe('passed');
  expect(await readFile(join(dir, 'abc1234', 'report.json'), 'utf8')).toContain('createdAt');
});

const stale = '22222222-2222-2222-2222-222222222222';
const publish = async (out: string) => {
  await writeFile(join(out, 'report.json'), '{"createdAt":"2026-11-18T00:00:00.000Z"}');
  return 'passed';
};

it('a stale run folder a program holds open never fails the new run, and is named once', async () => {
  dir = await mkdtemp(join(tmpdir(), 'ape-cleanup-'));
  const backup = join(dir, `held.run-${stale}.99999`, 'previous');
  await mkdir(backup, { recursive: true });
  await writeFile(join(backup, 'report.json'), '{"createdAt":"2026-11-17T00:00:00.000Z"}');
  const written: string[] = [];
  const spy = vi
    .spyOn(process.stderr, 'write')
    .mockImplementation((chunk) => written.push(String(chunk)) > 0);
  try {
    expect(await inSnapshotFolder(dir, 'abc1234', undefined, publish)).toBe('passed');
  } finally {
    spy.mockRestore();
  }
  expect(written.join('')).toContain('held.run-');
  expect(written.join('').match(/held.run-/g)).toHaveLength(1);
  expect((await readdir(dir)).includes('abc1234')).toBe(true);
});

it('publishing waits out a program that holds the folder briefly', async () => {
  dir = await mkdtemp(join(tmpdir(), 'ape-cleanup-'));
  busy.publish = 2;
  expect(await inSnapshotFolder(dir, 'abc1234', undefined, publish)).toBe('passed');
  expect(busy.publish).toBe(0);
  expect(await readFile(join(dir, 'abc1234', 'report.json'), 'utf8')).toContain('createdAt');
});

it('publishing that stays blocked fails in plain words naming the folder, not a raw code', async () => {
  dir = await mkdtemp(join(tmpdir(), 'ape-cleanup-'));
  busy.publish = 99;
  try {
    await expect(inSnapshotFolder(dir, 'abc1234', undefined, publish)).rejects.toThrow(
      /still has the folder abc1234 open/,
    );
  } finally {
    busy.publish = 0;
  }
});

it('publishing blocked because the commit folder exists says so in its own words', async () => {
  dir = await mkdtemp(join(tmpdir(), 'ape-cleanup-'));
  busy.publish = 99;
  busy.code = 'ENOTEMPTY';
  try {
    await expect(inSnapshotFolder(dir, 'abc1234', undefined, publish)).rejects.toThrow(
      /folder abc1234 already exists and could not be replaced/,
    );
  } finally {
    busy.publish = 0;
    busy.code = 'EBUSY';
  }
});

it('when the first rename succeeded and the second stays blocked, the earlier snapshot is put back', async () => {
  dir = await mkdtemp(join(tmpdir(), 'ape-cleanup-'));
  await mkdir(join(dir, 'abc1234'));
  await writeFile(join(dir, 'abc1234', 'report.json'), '{"createdAt":"2026-11-01T00:00:00.000Z"}');
  busy.publish = 99;
  try {
    await expect(inSnapshotFolder(dir, 'abc1234', undefined, publish)).rejects.toThrow(/still has/);
  } finally {
    busy.publish = 0;
  }
  expect(await readFile(join(dir, 'abc1234', 'report.json'), 'utf8')).toContain('2026-11-01');
});
