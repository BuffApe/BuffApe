import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pruneSnapshots } from './commands/prototype/prune.ts';
import { pruneLine } from './commands/prototype/prune-command.ts';
import { findAncestor } from './commands/prototype/snapshot-ancestor.ts';

let root: string;
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
const write = (path: string, text: string) => {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), text);
};
const report = (folder: string, createdAt: string) =>
  JSON.stringify({ commit: folder, createdAt, scenes: [] });
/** A committed snapshot folder: its report, data and design. */
const snapshot = (folder: string, createdAt: string) => {
  write(`prototype/snapshots/${folder}/report.json`, report(folder, createdAt));
  write(`prototype/snapshots/${folder}/data.json`, '{}');
  write(`prototype/snapshots/${folder}/design.json`, '{}');
};
const there = (folder: string) => existsSync(join(root, 'prototype/snapshots', folder));
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ape-prune-'));
  git('init', '-q');
  write('buffcore.config.ts', 'export default {};\n');
  snapshot('aaaaaaa', '2026-11-01T00:00:00.000Z'); // named by a version's source commit
  snapshot('bbbbbbbb', '2026-11-02T00:00:00.000Z'); // named by nothing
  snapshot('ccccccc', '2026-11-03T00:00:00.000Z'); // named by its report's fingerprint only
  snapshot('ddddddd', '2026-11-04T00:00:00.000Z'); // named by nothing
  snapshot('eeeeeee', '2026-11-05T00:00:00.000Z'); // the newest
  write('prototype/snapshots/comp/fffffff/report.json', '{}'); // the comp's own, never touched
  write(
    'prototype/versions/C-001.json',
    JSON.stringify({
      change: 'C-001',
      versions: [
        { version: 1, commit: `aaaaaaa${'0'.repeat(33)}`, report: 'x', data: 'x', design: 'x' },
        {
          version: 2,
          commit: '1'.repeat(40),
          report: sha(report('ccccccc', '2026-11-03T00:00:00.000Z')),
        },
      ],
      approved: { version: 1, approval: { by: 'someone' } },
    }),
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'snapshots');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe('ape prototype prune', () => {
  it('lists, with --dry-run, the folders no version names, and removes nothing', () => {
    vi.stubEnv('LC_ALL', 'en');
    const result = pruneSnapshots(root, { dryRun: true });
    expect(result.removed).toEqual(['bbbbbbbb', 'ddddddd']);
    expect(result.kept).toEqual([
      { folder: 'aaaaaaa', because: 'version' },
      { folder: 'ccccccc', because: 'version' },
      { folder: 'eeeeeee', because: 'newest' },
    ]);
    expect(['bbbbbbbb', 'ddddddd'].every(there)).toBe(true);
    expect(pruneLine(result)).toMatch(/^Would remove 2 snapshot folders no version names/);
  });

  it('removes them, keeping versions’, the newest, HEAD’s, unsaved ones and the comp', () => {
    vi.stubEnv('LC_ALL', 'en');
    // HEAD's own snapshot, staged and named by no version, is kept as HEAD's.
    const head = git('rev-parse', '--short=8', 'HEAD');
    snapshot(head, '2026-10-01T00:00:00.000Z');
    git('add', '-A');
    // An unsaved change in an otherwise unnamed folder keeps it.
    write('prototype/snapshots/ddddddd/report.json', report('ddddddd', '2026-11-04T01:00:00.000Z'));
    const result = pruneSnapshots(root);
    expect(result.removed).toEqual(['bbbbbbbb']);
    expect(result.kept).toContainEqual({ folder: head, because: 'head' });
    expect(result.kept).toContainEqual({ folder: 'ddddddd', because: 'unsaved' });
    expect(there('bbbbbbbb')).toBe(false);
    expect(['aaaaaaa', 'ccccccc', 'ddddddd', 'eeeeeee', head, 'comp'].every(there)).toBe(true);
    expect(pruneLine(result)).toMatch(
      /^Removed 1 snapshot folder no version names: bbbbbbbb\. Commit/,
    );
    expect(pruneSnapshots(root, { dryRun: true }).removed).toEqual([]);
  });

  it('refuses, removing nothing, when a version record cannot be read', () => {
    write('prototype/versions/C-002.json', '{ not json');
    expect(() => pruneSnapshots(root)).toThrow(/C-002\.json/);
    expect(there('bbbbbbbb')).toBe(true);
  });
});

describe('a prune commit and snapshot reuse', () => {
  it('leaves the newest committed report the ancestor a later snapshot reuses', () => {
    const finished = (folder: string, createdAt: string) =>
      JSON.stringify({
        commit: folder,
        createdAt,
        problems: [],
        scenes: [{ key: 's1', screenshots: { light: 'x.png' } }],
        dirty: false,
        api: 'stand-in',
      });
    const folder = git('rev-parse', '--short=8', 'HEAD');
    write(`prototype/snapshots/${folder}/report.json`, finished(folder, '2026-12-01T00:00:00Z'));
    git('add', '-A');
    git('commit', '-q', '-m', 'the newest snapshot');
    expect(pruneSnapshots(root).removed).toEqual(['bbbbbbbb', 'ddddddd', 'eeeeeee']);
    git('add', '-A');
    git('commit', '-q', '-m', 'prune');
    write('a.txt', 'a change\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'work');
    expect(findAncestor(root, git('rev-parse', 'HEAD'))?.report.commit).toBe(folder);
  });
});
