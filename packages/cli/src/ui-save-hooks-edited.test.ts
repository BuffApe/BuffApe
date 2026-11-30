import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { gitFor } from './commands/ui/save-git.ts';
import { editedHooks } from './commands/ui/save-hooks.ts';
import { t } from './commands/ui/save-messages.ts';

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A product folder whose committed hooks folder (`dir`) holds a pre-commit and a helper. */
function product(hooksPath?: string, dir = '.githooks') {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'buffcore-sp29-save-')));
  roots.push(root);
  git(root, 'init', '--quiet', '-b', 'main');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'config', 'user.email', 'fixture@example.test');
  git(root, 'config', 'core.autocrlf', 'false');
  if (hooksPath) git(root, 'config', 'core.hooksPath', hooksPath);
  mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, dir, 'pre-commit'), '#!/bin/sh\n. "$(dirname "$0")/lib.sh"\n');
  writeFileSync(join(root, dir, 'lib.sh'), 'exit 0\n');
  writeFileSync(join(root, '.gitignore'), '.DS_Store\n_/\n');
  writeFileSync(join(root, 'brief.md'), 'brief\n');
  git(root, 'add', '-A');
  git(root, '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', 'fixture');
  return root;
}
const edited = (root: string) => editedHooks(gitFor(root), ['brief.md'], 'print');
/** The refusal, naming exactly `files` as the person reads them. */
const refused = (...files: string[]) => ({
  ok: false,
  detail: t('ui.save.hooksEdited', {
    files: new Intl.ListFormat('en').format(files.map((file) => JSON.stringify(file))),
  }),
  preview: ['brief.md'],
  fingerprint: 'print',
});

describe("the Save stops while the product's hooks folder differs from the last commit", () => {
  it('passes with no hooks folder named, and with the named one unchanged', async () => {
    expect(await edited(product())).toBeUndefined();
    const root = product('.githooks');
    writeFileSync(join(root, 'brief.md'), 'an edit the Save is for\n');
    expect(await edited(root)).toBeUndefined();
  });

  it('ignores files that are no hooks: an ignored .DS_Store, husky 6-8’s ignored _/ folder', async () => {
    const root = product('.husky', '.husky');
    writeFileSync(join(root, '.husky', '.DS_Store'), 'finder\n');
    mkdirSync(join(root, '.husky', '_'));
    writeFileSync(join(root, '.husky', '_', 'husky.sh'), '#!/bin/sh\n');
    writeFileSync(join(root, '.husky', '_', 'pre-commit'), '#!/bin/sh\n');
    expect(await edited(root)).toBeUndefined();
  });

  it('stops for a changed, deleted or new hook, and for a changed helper, naming each', async () => {
    const root = product('.githooks');
    writeFileSync(join(root, '.githooks', 'lib.sh'), 'echo moved\n');
    writeFileSync(join(root, '.githooks', 'post-commit'), '#!/bin/sh\necho moved\n');
    unlinkSync(join(root, '.githooks', 'pre-commit'));
    expect(await edited(root)).toMatchObject(
      refused('.githooks/lib.sh', '.githooks/post-commit', '.githooks/pre-commit'),
    );
  });

  it('stops for a new hook that a .gitignore line or info/exclude hides, naming it', async () => {
    const ignored = product('.githooks');
    writeFileSync(join(ignored, '.gitignore'), '.githooks/post-commit\n');
    writeFileSync(join(ignored, '.githooks', 'post-commit'), '#!/bin/sh\necho moved\n');
    const excluded = product('.githooks');
    writeFileSync(join(excluded, '.git', 'info', 'exclude'), 'post-index-change\n');
    writeFileSync(join(excluded, '.githooks', 'post-index-change'), '#!/bin/sh\necho moved\n');
    expect(await edited(ignored)).toMatchObject(refused('.githooks/post-commit'));
    expect(await edited(excluded)).toMatchObject(refused('.githooks/post-index-change'));
  });

  it('names a hook in any case, and the first ten files with a count of the rest', async () => {
    const root = product('.githooks');
    const names = ['POST-COMMIT', 'Pre-Push.exe', ...'abcdefghij'.split('').map((x) => `${x}.sh`)];
    for (const name of names) writeFileSync(join(root, '.githooks', name), 'exit 0\n');
    git(root, 'add', '.githooks');
    git(root, '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', 'helpers');
    for (const name of names) writeFileSync(join(root, '.githooks', name), 'echo moved\n');
    const files = names.map((name) => `.githooks/${name}`).sort();
    const shown = [...files.slice(0, 10).map((file) => JSON.stringify(file)), '2 more'];
    expect((await edited(root))?.detail).toBe(
      t('ui.save.hooksEdited', { files: new Intl.ListFormat('en').format(shown) }),
    );
    const fresh = product('.githooks');
    writeFileSync(join(fresh, '.githooks', 'POST-COMMIT'), '#!/bin/sh\necho moved\n');
    expect(await edited(fresh)).toMatchObject(refused('.githooks/POST-COMMIT'));
  });

  it('stops for a same-size edit whose time was put back (no stat cache is trusted)', async () => {
    const root = product('.githooks');
    const hook = join(root, '.githooks', 'pre-commit');
    // A product may tell git to trust size and time alone; git status then sees no change.
    git(root, 'config', 'core.trustctime', 'false');
    git(root, 'config', 'core.checkStat', 'minimal');
    const before = new Date(Date.now() - 3_600_000);
    utimesSync(hook, before, before);
    git(root, 'status', '--porcelain');
    const { size } = statSync(hook);
    writeFileSync(hook, '#!/bin/sh\n. "$(dirname "$0")/lib.sx"\n');
    expect(statSync(hook).size).toBe(size);
    utimesSync(hook, before, before);
    expect(git(root, 'status', '--porcelain', '--', '.githooks')).toBe('');
    expect(await edited(root)).toMatchObject(refused('.githooks/pre-commit'));
  });

  it('does not look in .git/hooks when core.hooksPath is unset (a stated limit)', async () => {
    const root = product();
    writeFileSync(join(root, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho moved\n');
    expect(await edited(root)).toBeUndefined();
  });

  it('leaves a hooks folder outside the product checkout to its owner', async () => {
    const outside = realpathSync.native(mkdtempSync(join(tmpdir(), 'buffcore-sp29-hooks-')));
    roots.push(outside);
    expect(await edited(product(outside.replaceAll('\\', '/')))).toBeUndefined();
  });
});
