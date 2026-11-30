import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

const storage = new URL('./commands/prototype/snapshot-storage.ts', import.meta.url).href;
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'sn3-'));
  roots.push(dir);
  const backup = (commit: string, digit: string, day: string, bytes: string) => {
    const id = `${digit.repeat(8)}-${digit.repeat(4)}-${digit.repeat(4)}-${digit.repeat(4)}-${digit.repeat(12)}`;
    const run = join(dir, `${commit}.run-${id}`);
    const previous = join(run, 'previous');
    mkdirSync(previous, { recursive: true });
    writeFileSync(
      join(previous, 'report.json'),
      JSON.stringify({
        commit,
        createdAt: `2026-11-${day}T00:00:00.000Z`,
        scenes: [],
        problems: [],
      }),
    );
    writeFileSync(join(previous, 'photo.png'), bytes);
    return { run, previous };
  };
  return { dir, backup };
}

function recover(
  dir: string,
  {
    deniedCommit,
    reverse = false,
    unreadableReport,
  }: {
    deniedCommit?: string;
    reverse?: boolean;
    unreadableReport?: string;
  } = {},
) {
  // Inject only OS boundaries; recovery and all snapshot reads/writes use the real files.
  const script = `
    const fs = require('node:fs');
    const { join } = require('node:path');
    const rename = fs.renameSync;
    const remove = fs.rmSync;
    const read = fs.readdirSync;
    const readFile = fs.readFileSync;
    const removals = [];
    fs.renameSync = (from, to) => {
      if (to === join(${JSON.stringify(dir)}, ${JSON.stringify(deniedCommit ?? '')}))
        throw Object.assign(new Error('Recovery denied: EACCES'), { code: 'EACCES' });
      return rename(from, to);
    };
    fs.rmSync = (path, options) => { removals.push(path); return remove(path, options); };
    fs.readFileSync = (path, ...args) => {
      if (path === ${JSON.stringify(unreadableReport ?? '')})
        throw Object.assign(new Error('Unreadable report: EACCES'), { code: 'EACCES' });
      return readFile(path, ...args);
    };
    // Control enumeration explicitly, including reversed order for the timestamp tie.
    fs.readdirSync = (path, options) => {
      const entries = read(path, options);
      return path === ${JSON.stringify(dir)}
        ? entries.sort((a, b) => ${reverse ? '-1' : '1'} * a.name.localeCompare(b.name)) : entries;
    };
    require('node:module').syncBuiltinESMExports();
    (async () => {
      const { recoverSnapshots } = await import(${JSON.stringify(storage)});
      let failure = null;
      try { recoverSnapshots(${JSON.stringify(dir)}); }
      catch (error) { failure = { code: error.code, message: error.message }; }
      console.log(JSON.stringify({ failure, removals }));
      process.exitCode = failure ? 17 : 0;
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `;
  const result = spawnSync(process.execPath, ['--import', 'tsx', '-e', script], {
    env: snapshotEnvironment(),
    windowsHide: true,
    encoding: 'utf8',
    timeout: 15_000,
  });
  expect(result.error, result.stderr).toBeUndefined();
  expect(result.stderr).toBe('');
  return { status: result.status, ...JSON.parse(result.stdout) };
}

it('reports a second commit restore failure before deleting any first commit backups', () => {
  const f = fixture();
  const old = f.backup('aaaaaaa', '1', '01', 'first commit older backup');
  f.backup('aaaaaaa', '9', '02', 'first commit newest backup');
  const denied = f.backup('bbbbbbb', '1', '03', 'second commit backup');
  const result = recover(f.dir, { deniedCommit: 'bbbbbbb' });
  expect(result.status).toBe(17);
  expect(result.failure).toEqual({ code: 'EACCES', message: 'Recovery denied: EACCES' });
  expect(readFileSync(join(f.dir, 'aaaaaaa/photo.png'), 'utf8')).toBe('first commit newest backup');
  expect(result.removals).toEqual([]);
  expect(readFileSync(join(old.previous, 'photo.png'), 'utf8')).toBe('first commit older backup');
  expect(readFileSync(join(denied.previous, 'photo.png'), 'utf8')).toBe('second commit backup');
});

it('breaks equal report timestamp ties by the smallest run-folder name', () => {
  const f = fixture();
  f.backup('ccccccc', '9', '02', 'larger name');
  f.backup('ccccccc', '1', '02', 'smaller name');
  expect(recover(f.dir, { reverse: true }).status).toBe(0);
  expect(readFileSync(join(f.dir, 'ccccccc/photo.png'), 'utf8')).toBe('smaller name');
});

it('follows report timestamps after clock rollback regardless of file times', () => {
  const f = fixture();
  const later = f.backup('ccccccc', '1', '01', 'later run after clock rollback');
  const earlier = f.backup('ccccccc', '9', '02', 'earlier run with newer report timestamp');
  for (const [backup, date] of [
    [earlier, new Date('2026-11-01T00:00:00Z')],
    [later, new Date('2026-11-03T00:00:00Z')],
  ] as const) {
    utimesSync(backup.previous, date, date);
    utimesSync(join(backup.previous, 'report.json'), date, date);
  }
  expect(recover(f.dir).status).toBe(0);
  expect(readFileSync(join(f.dir, 'ccccccc/photo.png'), 'utf8')).toBe(
    'earlier run with newer report timestamp',
  );
});

it('converges on retry after restoring one commit before another commit failed', () => {
  const f = fixture();
  f.backup('aaaaaaa', '1', '01', 'older A');
  f.backup('aaaaaaa', '9', '02', 'newest A');
  f.backup('bbbbbbb', '1', '03', 'B');
  const failed = recover(f.dir, { deniedCommit: 'bbbbbbb' });
  expect(failed.failure.code).toBe('EACCES');
  expect(readFileSync(join(f.dir, 'aaaaaaa/photo.png'), 'utf8')).toBe('newest A');
  expect(recover(f.dir).status).toBe(0);
  expect(readFileSync(join(f.dir, 'aaaaaaa/photo.png'), 'utf8')).toBe('newest A');
  expect(readFileSync(join(f.dir, 'bbbbbbb/photo.png'), 'utf8')).toBe('B');
  expect(readdirSync(f.dir)).toEqual(['aaaaaaa', 'bbbbbbb']);
});

it('never selects or deletes a backup whose report cannot be read', () => {
  const f = fixture();
  const readable = f.backup('aaaaaaa', '1', '01', 'readable older backup');
  const unreadable = f.backup('aaaaaaa', '9', '02', 'unreadable newer backup');
  const failed = recover(f.dir, { unreadableReport: join(unreadable.previous, 'report.json') });
  expect(failed.status).toBe(17);
  expect(failed.failure).toEqual({ code: 'EACCES', message: 'Unreadable report: EACCES' });
  expect(failed.removals).toEqual([]);
  expect(existsSync(join(f.dir, 'aaaaaaa'))).toBe(false);
  expect(readFileSync(join(readable.previous, 'photo.png'), 'utf8')).toBe('readable older backup');
  expect(readFileSync(join(unreadable.previous, 'photo.png'), 'utf8')).toBe(
    'unreadable newer backup',
  );
  expect(recover(f.dir).status).toBe(0);
  expect(readFileSync(join(f.dir, 'aaaaaaa/photo.png'), 'utf8')).toBe('unreadable newer backup');
});
