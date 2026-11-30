import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { inferModel } from './commands/prototype/data-model.ts';
import { t } from './commands/prototype/messages.ts';
import { requireSavedLook } from './commands/prototype/record-look.ts';
import { COPY_LIMITS } from './commands/prototype/record-look-copy.ts';
import type { SnapshotReport } from './commands/prototype/report.ts';

// Record's copy: removing it never changes Record's answer, never goes through a link, and a
// commit past the copy's limits is refused in Record's own words.
const failing = vi.hoisted(() => ({ remove: false }));
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  const rm: typeof fs.rm = async (path, options) => {
    if (failing.remove && String(path).includes('ape-record-copy-'))
      throw Object.assign(new Error(`EPERM: operation not permitted, rmdir '\\\\?\\${path}'`), {
        code: 'EPERM',
      });
    return fs.rm(path, options);
  };
  return { ...fs, rm, default: { ...fs, rm } };
});

const roots: string[] = [];
afterEach(() => {
  failing.remove = false;
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const folder = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), name));
  roots.push(dir);
  return dir;
};
const report = { commit: 'abc1234', createdAt: '', dirty: false, themes: [], locales: [] };
const notes = (title: string) =>
  inferModel({ 'prototype/data/notes.ts': { notes: [{ id: 'n1', title }] } });

/** A product whose sample data imports an installed package, and the temp folder copies go to. */
function product() {
  const root = folder('ape-look-');
  const put = (path: string, text: string) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('config', 'user.email', 'person@example.test');
  git('config', 'user.name', 'Person');
  put('package.json', '{ "type": "module" }\n');
  put('.gitignore', 'node_modules/\n');
  put('node_modules/words/package.json', '{ "name": "words", "exports": "./index.js" }\n');
  put('node_modules/words/index.js', "export const word = 'Hi';\n");
  put(
    'prototype/data/notes.ts',
    "import { word } from 'words';\nexport const notes = [{ id: 'n1', title: word }];\n",
  );
  git('add', '.');
  git('commit', '-qm', 'fixture');
  const temp = folder('ape-look-temp-');
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) vi.stubEnv(name, temp);
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const record = (title: string) =>
    requireSavedLook(
      root,
      commit,
      { ...report, scenes: [], problems: [] } as SnapshotReport,
      notes(title),
    );
  return { root, temp, record };
}

const links = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isSymbolicLink()
      ? [join(dir, entry.name)]
      : entry.isDirectory()
        ? links(join(dir, entry.name))
        : [],
  );

it('answers as usual when the copy will not go, and leaves it without a link', async () => {
  const f = product();
  failing.remove = true;
  await expect(f.record('Hi')).resolves.toBeUndefined();
  const refusal = await f.record('Evil').catch((error: Error) => error);
  expect(refusal).toBeInstanceOf(Error);
  expect((refusal as Error).message).toBe(t('prototype.lookMismatch'));
  const left = readdirSync(f.temp);
  expect(left).toHaveLength(2);
  for (const name of left) expect(links(join(f.temp, name))).toEqual([]);
  expect(readFileSync(join(f.root, 'node_modules/words/index.js'), 'utf8')).toContain('Hi');
});

it('removes a copy a stopped Record left over an hour ago, its links first, and no other', async () => {
  const kept = folder('ape-look-kept-');
  const f = product();
  writeFileSync(join(kept, 'marker.txt'), 'keep me\n');
  const stale = join(f.temp, 'ape-record-copy-stale');
  mkdirSync(join(stale, 'node_modules'), { recursive: true });
  symlinkSync(kept, join(stale, 'node_modules/kept'), 'junction');
  const hourAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  utimesSync(stale, hourAgo, hourAgo);
  mkdirSync(join(f.temp, 'ape-record-copy-recent'));
  mkdirSync(join(f.temp, 'other-old'));
  utimesSync(join(f.temp, 'other-old'), hourAgo, hourAgo);
  await expect(f.record('Hi')).resolves.toBeUndefined();
  expect(existsSync(stale)).toBe(false);
  expect(readFileSync(join(kept, 'marker.txt'), 'utf8')).toBe('keep me\n');
  expect(readdirSync(f.temp).sort()).toEqual(['ape-record-copy-recent', 'other-old']);
});

it('refuses, in its own words, a commit past the copy limits, and leaves no copy', async () => {
  const f = product();
  const limits = { ...COPY_LIMITS };
  try {
    COPY_LIMITS.bytes = 10;
    await expect(f.record('Hi')).rejects.toThrow(t('prototype.lookUnread'));
    Object.assign(COPY_LIMITS, limits, { files: 2 });
    await expect(f.record('Hi')).rejects.toThrow(t('prototype.lookUnread'));
  } finally {
    Object.assign(COPY_LIMITS, limits);
  }
  await expect(f.record('Hi')).resolves.toBeUndefined();
  expect(readdirSync(f.temp)).toEqual([]);
});
