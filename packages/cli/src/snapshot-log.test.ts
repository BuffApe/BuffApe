import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import {
  loggedFailure,
  type RunEnd,
  scrubPaths,
  snapshotLogPath,
} from './commands/ui/snapshot-log.ts';
import { snapshotFailure } from './commands/ui/snapshot-problems.ts';
import { snapshotRedactor } from './commands/ui/snapshot-redaction.ts';

const roots: string[] = [];
const folder = () => {
  const root = mkdtempSync(join(tmpdir(), 'snap-log-'));
  roots.push(root);
  return root;
};
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const same = (text: string) => text;
const redact = snapshotRedactor([]);
const end: RunEnd = [1, '', 'printed text', undefined, undefined, undefined];
const logOf = (root: string, id: string) => join(root, snapshotLogPath(id));

it('names the log for its runner, with the id made safe', () => {
  expect(snapshotLogPath('snapshot')).toBe('.ape/logs/snapshot-failed-snapshot.log');
  expect(snapshotLogPath('snapshot:C-001')).toBe('.ape/logs/snapshot-failed-snapshot-C-001.log');
  expect(snapshotLogPath('a/../b c')).toBe('.ape/logs/snapshot-failed-a-..-b-c.log');
  expect(snapshotLogPath(undefined)).toBe('.ape/logs/snapshot-failed-run.log');
});

it('hides every absolute path, whatever its spelling, and makes the own root relative', () => {
  const own = 'C:\\Users\\Foo Bar\\proj';
  const cases: Array<[string, string]> = [
    ['at C:\\Users\\Foo Bar\\proj\\src\\a.ts:3', 'at src/a.ts:3'],
    ['at C:/Users/Foo Bar/proj/src/a.ts:3', 'at src/a.ts:3'],
    ['in "C:\\Users\\Foo Bar\\proj\\src\\a.ts"', 'in "src/a.ts"'],
    ['root C:\\Users\\Foo Bar\\proj now', 'root . now'],
    ['at C:\\Users\\Foo Bar\\other\\a.ts and more', 'at [path] and more'],
    ['at C:\\Users\\Foo Bar\\proj-x\\a.ts', 'at [path]'],
    ['open "C:\\Users\\Zed Zed\\x.ts"', 'open "[path]"'],
    ['open C:\\Users\\Zed Zed\\x\\y.ts now', 'open [path] now'],
    ['at \\\\server\\share\\dir\\a.ts:1', 'at [path]'],
    ['at \\\\wsl$\\Ubuntu\\home\\me\\a.ts:1', 'at [path]'],
    ['at //server/share/a.ts', 'at [path]'],
    ['at "\\\\server\\my share\\a.ts"', 'at "[path]"'],
    ['at /home/me/a.ts', 'at [path]'],
    ['see https://example.test/a/b', 'see https://example.test/a/b'],
  ];
  for (const [text, want] of cases) expect(scrubPaths(text, own), text).toBe(want);
  // The root itself, when its last name has a space, is not cut short.
  expect(scrubPaths('at C:UsersFoomy proj now', 'C:UsersFoomy proj')).toBe('at . now');
  // A root with no space still goes relative.
  expect(scrubPaths('at /work/proj/src/a.ts', '/work/proj')).toBe('at src/a.ts');
});

it('never writes a log through a link, and a pass never removes through one', () => {
  const root = folder();
  const outside = folder();
  mkdirSync(join(root, '.ape'));
  writeFileSync(join(outside, 'snapshot-failed-snapshot.log'), 'theirs');
  // A junction needs no privilege on Windows; elsewhere it is an ordinary directory link.
  symlinkSync(outside, join(root, '.ape/logs'), 'junction');
  const open = snapshotFailure(root, []);
  expect(loggedFailure(root, 'snapshot', true, open, end, same, same)).toEqual(open);
  expect(readdirSync(outside)).toEqual(['snapshot-failed-snapshot.log']);
  expect(readFileSync(join(outside, 'snapshot-failed-snapshot.log'), 'utf8')).toBe('theirs');
  // A pass does not remove the outside file either.
  loggedFailure(root, 'snapshot', false, open, end, same, same);
  expect(existsSync(join(outside, 'snapshot-failed-snapshot.log'))).toBe(true);
});

it('never writes into a linked .ape', () => {
  const root = folder();
  const outside = folder();
  mkdirSync(join(outside, 'logs'));
  symlinkSync(outside, join(root, '.ape'), 'junction');
  const open = snapshotFailure(root, []);
  expect(loggedFailure(root, 'snapshot', true, open, end, same, same)).toEqual(open);
  expect(readdirSync(join(outside, 'logs'))).toEqual([]);
});

it('never overwrites a linked log file', (context) => {
  const root = folder();
  const outside = folder();
  mkdirSync(join(root, '.ape/logs'), { recursive: true });
  writeFileSync(join(outside, 'target.log'), 'theirs');
  try {
    symlinkSync(join(outside, 'target.log'), logOf(root, 'snapshot'), 'file');
  } catch {
    // This machine refuses file links; the directory-link test above still holds the rule.
    return context.skip();
  }
  const open = snapshotFailure(root, []);
  loggedFailure(root, 'snapshot', true, open, end, same, same);
  expect(readFileSync(join(outside, 'target.log'), 'utf8')).toBe('theirs');
  loggedFailure(root, 'snapshot', false, open, end, same, same);
  expect(readFileSync(join(outside, 'target.log'), 'utf8')).toBe('theirs');
});

it('a pass removes only its own runner’s log', () => {
  const root = folder();
  const open = snapshotFailure(root, []);
  loggedFailure(root, 'snapshot', true, open, end, same, same);
  loggedFailure(root, 'snapshot:C-001', true, open, end, same, same);
  loggedFailure(root, 'post-merge', true, open, end, same, same);
  expect(readdirSync(join(root, '.ape/logs')).sort()).toEqual([
    'snapshot-failed-post-merge.log',
    'snapshot-failed-snapshot-C-001.log',
    'snapshot-failed-snapshot.log',
  ]);
  loggedFailure(root, 'snapshot:C-001', false, open, end, same, same);
  expect(existsSync(logOf(root, 'snapshot:C-001'))).toBe(false);
  expect(existsSync(logOf(root, 'snapshot'))).toBe(true);
  expect(existsSync(logOf(root, 'post-merge'))).toBe(true);
});

it('a failed run with its own findings keeps exactly them and their total, and still keeps the log', () => {
  const root = folder();
  const some = snapshotFailure(root, [{ path: 'prototype/a.ts', line: 3, message: 'Broken' }], {
    redact,
  });
  const shown = loggedFailure(root, 'snapshot', true, some, end, same, redact);
  expect(shown).toEqual(some);
  expect(shown.findings).toHaveLength(1);
  expect(shown.total).toBe(some.total);
  expect(readFileSync(logOf(root, 'snapshot'), 'utf8')).toContain('printed text');
  // A passing or stopped run adds nothing.
  expect(loggedFailure(root, 'snapshot', false, some, end, same, same)).toEqual(some);
});

it('with 20 or more findings of its own the list and the total are untouched', () => {
  const root = folder();
  const many = snapshotFailure(
    root,
    Array.from({ length: 25 }, (_, n) => ({ path: `prototype/f${n}.ts`, line: 1, message: 'Bad' })),
    { redact },
  );
  expect(many.findings).toHaveLength(20);
  const shown = loggedFailure(root, 'snapshot', true, many, end, same, redact);
  expect(shown).toEqual(many);
  expect(shown.total).toBe(25);
  expect(existsSync(logOf(root, 'snapshot'))).toBe(true);
});

it('a time-limit failure with no limit set does not say "0-minute"', () => {
  const root = folder();
  const open = snapshotFailure(root, [], { reason: 'timeout' });
  const shown = loggedFailure(
    root,
    'snapshot',
    true,
    open,
    [1, '', 'out', 'timeout', undefined, undefined],
    same,
    same,
  );
  expect(shown.findings[0]?.message).toBe(
    'Snapshot stopped at its time limit. What it printed is in this file.',
  );
});
