import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readVersions, recordVersion } from './commands/prototype/versions.ts';
import { commitFiles } from './commands/ui/save-commit.ts';
import { type Git, gitFor } from './commands/ui/save-git.ts';
import { savePathReason } from './commands/ui/save-paths.ts';
import { studioSave } from './commands/ui/save-route.ts';
import { saveTree } from './commands/ui/save-tree.ts';

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof fs>();
  return { ...actual, lstat: vi.fn(actual.lstat) };
});

// HS2: a hook's change is reviewed again, so several cases run one more reviewed save.
vi.setConfig({ testTimeout: 60_000 });

/**
 * A hook's change to the reviewed tree moves nothing (HS2); once the person reviews it, the index
 * follows the commit and distinct staging stays, at the root and in subfolder products.
 */
const base = resolve('.ape/fu35-restored');
const roots: string[] = [];
// Git stops at the fixtures' folder: a case that lost its `.git` fails, never reaching this checkout.
const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    stdio: 'pipe',
    env: { ...process.env, GIT_CEILING_DIRECTORIES: base },
  });
const git = (cwd: string, ...args: string[]) => run(cwd, ...args).trim();
const put = (root: string, file: string, text: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
const CHANGE =
  '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n';
function repo(prefix: string) {
  mkdirSync(base, { recursive: true });
  const top = mkdtempSync(join(base, 'case-'));
  roots.push(top);
  git(top, 'init', '-qb', 'main');
  git(top, 'config', 'user.name', 'Synthetic person');
  git(top, 'config', 'user.email', 'person@example.test');
  git(top, 'config', 'commit.gpgsign', 'false');
  git(top, 'config', 'core.autocrlf', 'false');
  git(top, 'config', 'core.hooksPath', '.no-hooks');
  put(top, '.gitignore', '.ape/\n');
  put(top, 'root.txt', 'root\n');
  const root = prefix ? join(top, prefix) : top;
  put(
    root,
    'buffcore.config.ts',
    'export default { agents: { protected: [], hidden: [], owners: [] } };\n',
  );
  put(root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');
  put(root, 'plan/changes/C-001-notes.md', CHANGE);
  put(root, 'design/b.ts', 'export const b = 1;\n');
  git(top, 'add', '.');
  git(top, 'commit', '-qm', 'fixture');
  return { top, root, p: (file: string) => (prefix ? `${prefix}/${file}` : file) };
}
function hook(top: string, body: string) {
  put(top, '.no-hooks/pre-commit', `#!/bin/sh\n${body}\n`);
  chmodSync(join(top, '.no-hooks/pre-commit'), 0o755);
  git(top, 'add', '.no-hooks/pre-commit');
  git(top, 'commit', '-qnm', 'hook');
}
type Reply = {
  ok: boolean;
  commit?: string;
  detail?: string;
  fingerprint?: string;
  candidates?: string[];
};
const save = async (root: string, step: string, fingerprint?: string, files?: string[]) =>
  (await studioSave(root, { step, fingerprint, files } as never)) as Reply;
async function reviewed(root: string, files: string[], step = 'brand') {
  const review = await save(root, step, undefined, files);
  return save(root, step, review.fingerprint, files);
}
const status = (top: string) => run(top, 'status', '--porcelain', '-uall').replace(/\n$/, '');
const show = (top: string, spec: string) => git(top, 'show', spec);
const inHead = (top: string, file: string) =>
  git(top, 'ls-tree', '-r', '--name-only', 'HEAD', '--', file) !== '';
/** What a terminal commit would take. */
const stagedAgainstHead = (top: string) =>
  run(top, 'diff', '--cached', '--name-status', 'HEAD').trim();
function snapshot(root: string, top: string) {
  const report = {
    commit: git(top, 'rev-parse', 'HEAD'),
    createdAt: new Date().toISOString(),
    dirty: false,
    scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
    problems: [],
  };
  put(root, `prototype/snapshots/${report.commit}/report.json`, JSON.stringify(report));
  put(root, `prototype/snapshots/${report.commit}/data.json`, '{"records":[],"relationships":[]}');
  return [
    `prototype/snapshots/${report.commit}/data.json`,
    `prototype/snapshots/${report.commit}/report.json`,
  ];
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const top of roots.splice(0)) {
    if (!top.startsWith(`${base}${sep}case-`)) throw new Error('Unexpected fixture path');
    rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

it.each([false, true])('ENOTDIR is an absent reviewed path (tree=%s)', async (tree) => {
  const { top, root } = repo('');
  const head = git(top, 'rev-parse', 'HEAD');
  const index = join(top, '.git/test-index');
  if (tree) vi.mocked(fs.lstat).mockRejectedValueOnce({ code: 'ENOTDIR' });
  else put(root, 'parent', 'file');
  const result = tree
    ? saveTree(root, gitFor(root), head, ['missing.ts'], index)
    : Promise.resolve(savePathReason(root, ['parent/missing.ts']));
  if (tree)
    await expect(result).resolves.toHaveProperty('tree', git(top, 'rev-parse', 'HEAD^{tree}'));
  else await expect(result).resolves.toBeUndefined();
});

describe.each([
  ['the repository root', ''],
  ['a subfolder product', 'apps/p'],
])('FU35 a hook brings a staged reviewed file back to the base (%s)', (_, prefix) => {
  it.each(['restore', 'delete', 'rename', 'record'])(
    '%s: refusal precedes fresh review and save, then Reload is empty and terminal commits keep the result',
    async (kind) => {
      const { top, root, p } = repo(prefix);
      const file = kind === 'restore' ? 'design/b.ts' : 'design/n.ts';
      const restore = `git show HEAD:${p(file)} > ${p(file)}; git add ${p(file)}`;
      const remove =
        kind === 'rename' ? `git mv ${p(file)} ${p('design/m.ts')}` : `git rm -qf ${p(file)}`;
      hook(top, `if [ -f ${p(file)} ]; then ${kind === 'restore' ? restore : remove}; fi`);
      const step = kind === 'record' ? 'prototype' : 'brand';
      const files = kind === 'record' ? snapshot(root, top) : ['design/theme.ts'];
      if (kind !== 'record') put(root, 'design/theme.ts', 'export const theme = 1;\n');
      put(root, file, 'export const b  =  1;\n');
      git(top, 'add', '-A');
      const head = git(top, 'rev-parse', 'HEAD');
      expect((await reviewed(root, [...files, file].sort(), step)).ok).toBe(false);
      // HS2: nothing moved; the person stages the hook's result and reviews it.
      expect(git(top, 'rev-parse', 'HEAD')).toBe(head);
      git(top, 'add', '-A');
      const { candidates = [] } = await save(root, step);
      expect((await reviewed(root, candidates, step)).ok).toBe(true);
      expect(status(top)).toBe('');
      expect(stagedAgainstHead(top)).toBe('');
      expect(await save(root, step)).toMatchObject({ ok: true, files: [] });
      if (kind === 'record') {
        await recordVersion(root, 'C-001', 'After the hook');
        expect(readVersions(root, 'C-001').versions).toHaveLength(1);
      }
      git(top, 'commit', '-qn', '--allow-empty', '-m', 'terminal commit');
      expect(inHead(top, p(file))).toBe(kind === 'restore');
      for (const saved of files) expect(inHead(top, p(saved))).toBe(true);
      if (kind === 'restore') expect(show(top, `:${p(file)}`)).toBe('export const b = 1;');
      if (kind === 'rename') expect(inHead(top, p('design/m.ts'))).toBe(true);
    },
  );

  it.each([false, true])(
    'a folder that becomes a file is saved and names staging it keeps (staged child=%s)',
    async (stagedChild) => {
      vi.stubEnv('LC_ALL', prefix && stagedChild ? 'es' : 'en');
      const { top, root, p } = repo(prefix);
      put(root, 'design/icons/a.ts', 'export const a = 1;\n');
      git(top, 'add', '-A');
      git(top, 'commit', '-qnm', 'icons');
      if (stagedChild) {
        put(root, 'design/icons/new.ts', 'staged by the person\n');
        git(top, 'add', '-A');
      }
      rmSync(join(root, 'design/icons'), { recursive: true, force: true });
      put(root, 'design/icons', 'icons\n');
      const files = ['design/icons', 'design/icons/a.ts'];
      const reply = await reviewed(root, files);
      expect(reply.ok).toBe(true);
      expect(show(top, `HEAD:${p('design/icons')}`)).toBe('icons');
      if (stagedChild) {
        expect(reply.detail).toContain(
          prefix
            ? 'Siguen preparados (un commit desde una terminal aplicaría estos cambios, incluida cualquier eliminación): "design/icons", "design/icons/new.ts".'
            : 'Still staged (a terminal commit would apply these changes, including any deletions): "design/icons", "design/icons/new.ts".',
        );
        expect(stagedAgainstHead(top)).toBe(
          `D\t${p('design/icons')}\nA\t${p('design/icons/new.ts')}`,
        );
        expect(show(top, `:${p('design/icons/new.ts')}`)).toBe('staged by the person');
      } else {
        expect(status(top)).toBe('');
        expect(reply.detail).not.toContain('Still staged');
      }
    },
  );

  it("keeps the person's staging that differs from the review when the hook restores the base", async () => {
    const { top, root, p } = repo(prefix);
    hook(
      top,
      `git show HEAD:${p('design/b.ts')} > ${p('design/b.ts')}; git add ${p('design/b.ts')}`,
    );
    put(root, 'design/b.ts', 'staged by the person\n');
    git(top, 'add', '-A');
    put(root, 'design/b.ts', 'export const b  =  1;\n');
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    expect((await reviewed(root, ['design/b.ts', 'design/theme.ts'])).ok).toBe(false);
    expect(show(top, `:${p('design/b.ts')}`)).toBe('staged by the person');
  });

  it('another writer during the hook: the save refuses and preserves the reviewed staging', async () => {
    const { top, root, p } = repo(prefix);
    put(root, 'a.ts', 'original\n');
    put(root, 'other.ts', 'other\n');
    git(top, 'add', '-A');
    git(top, 'commit', '-qm', 'files');
    // The person commits other.ts alone while the hook runs; the studio's compare-and-swap refuses.
    hook(top, `env -u GIT_INDEX_FILE git commit -qn -m foreign -- ${p('other.ts')}`);
    put(root, 'a.ts', 'A reviewed\n');
    put(root, 'other.ts', 'other staged\n');
    git(top, 'add', '-A');
    const reply = await reviewed(root, ['a.ts']);
    // HS2: main moved under the save, so its compare-and-swap moves nothing and keeps the staging.
    expect(reply.ok).toBe(false);
    expect(reply.commit).toBeUndefined();
    expect(reply.detail).toContain('Main changed or was locked');
    expect(git(top, 'log', '-1', '--format=%s')).toBe('foreign');
    expect(show(top, `:${p('a.ts')}`)).toBe('A reviewed');
    expect(status(top)).toBe(`M  ${p('a.ts')}`);
    expect(await save(root, 'brand')).toMatchObject({ ok: false, candidates: ['a.ts'] });
  });
});

/** `commitFiles` for `files` with `wrap` around the real Git; returns the confirmed (second) reply. */
async function commitWith(root: string, top: string, files: string[], wrap: (real: Git) => Git) {
  const wrapped = wrap(gitFor(root));
  const head = git(top, 'rev-parse', 'HEAD');
  const guard = async () => undefined;
  const review = await commitFiles(root, wrapped, { step: 'brand' }, head, files, guard);
  const body = { step: 'brand', fingerprint: (review as { fingerprint?: string }).fingerprint };
  return (await commitFiles(root, wrapped, body as never, head, files, guard)) as Reply;
}

describe.each([
  ['the repository root', ''],
  ['a subfolder product', 'apps/p'],
])("FU35 which commit is the save's own (%s)", (_, prefix) => {
  /** `git update-ref` is stopped after it moved main (a hook ran past the limit). */
  const timedOutAfterUpdate =
    (real: Git): Git =>
    async (args, index, input) => {
      const out = await real(args, index, input);
      if (args[0] === 'update-ref')
        throw Object.assign(new Error('Git timed out'), { code: 'ETIMEDOUT' });
      return out;
    };
  const committed = (top: string, root: string) => {
    put(root, 'a.ts', 'original\n');
    put(root, 'other.ts', 'other\n');
    put(root, 'last.ts', 'last\n');
    git(top, 'add', '-A');
    git(top, 'commit', '-qnm', 'files');
  };

  it.each([false, true])(
    'a failed update-ref follows its own HEAD once the hook result is reviewed (restores=%s)',
    async (restores) => {
      const { top, root, p } = repo(prefix);
      const file = restores ? 'design/b.ts' : 'design/scratch.ts';
      const body = restores
        ? `git show HEAD:${p(file)} > ${p(file)}; git add ${p(file)}`
        : `if [ -f ${p(file)} ]; then git rm -qf ${p(file)}; fi`;
      hook(top, body);
      put(root, file, 'export const b  =  1;\n');
      put(root, 'design/theme.ts', 'export const theme = 1;\n');
      git(top, 'add', '-A');
      const head = git(top, 'rev-parse', 'HEAD');
      const reply = await commitWith(root, top, [file, 'design/theme.ts'], timedOutAfterUpdate);
      expect(reply.ok).toBe(false);
      expect(reply.commit).toBeUndefined();
      expect(git(top, 'rev-parse', 'HEAD')).toBe(head);
      // The person stages and reviews the hook's result; main holds it after the stopped update.
      git(top, 'add', '-A');
      const again = await commitWith(root, top, ['design/theme.ts'], timedOutAfterUpdate);
      expect(again.ok).toBe(true);
      expect(again.commit).toBe(git(top, 'rev-parse', 'HEAD'));
      expect(git(top, 'log', '-1', '--format=%s')).toBe('brand: saved from the studio (1 file)');
      expect(status(top)).toBe('');
      expect(await save(root, 'brand')).toMatchObject({ ok: true, files: [] });
      git(top, 'commit', '-qn', '--allow-empty', '-m', 'terminal commit');
      expect(inHead(top, p(file))).toBe(restores);
      if (restores) expect(show(top, `:${p(file)}`)).toBe('export const b = 1;');
    },
  );

  it('a commit another tool made on that HEAD while the hook ran keeps staging other than the review', async () => {
    const { top, root, p } = repo(prefix);
    committed(top, root);
    // Another tool commits a.ts with other content through its own index; the studio's commit fails.
    hook(
      top,
      [
        '( export GIT_INDEX_FILE="$(git rev-parse --absolute-git-dir)/ide"; git read-tree HEAD;',
        `h=$(printf 'foreign\\n' | git hash-object -w --stdin);`,
        `git update-index --add --cacheinfo 100644,$h,${p('a.ts')}; git commit -qn -m foreign )`,
      ].join(' '),
    );
    put(root, 'a.ts', 'A reviewed\n');
    put(root, 'other.ts', 'other staged\n');
    git(top, 'add', '-A');
    expect((await reviewed(root, ['a.ts'])).ok).toBe(false);
    expect(git(top, 'log', '-1', '--format=%s')).toBe('foreign');
    // HS2: the save's compare-and-swap fails, so its index is left as the person staged it.
    expect(show(top, `:${p('a.ts')}`)).toBe('A reviewed');
    expect(show(top, `:${p('other.ts')}`)).toBe('other staged');
    expect(status(top)).toBe(`M  ${p('a.ts')}\nM  ${p('other.ts')}`);
  });

  it('Undo Last Commit while the hook runs: that HEAD is not adopted and nothing moves', async () => {
    const { top, root, p } = repo(prefix);
    hook(top, 'env -u GIT_INDEX_FILE git reset -q --soft HEAD~1');
    committed(top, root);
    put(root, 'a.ts', 'A reviewed\n');
    git(top, 'add', '-A');
    const reply = await reviewed(root, ['a.ts']);
    expect(reply.ok).toBe(false);
    expect(reply.commit).toBeUndefined();
    expect(show(top, `:${p('last.ts')}`)).toBe('last');
    expect(show(top, `:${p('a.ts')}`)).toBe('A reviewed');
    expect(status(top)).toContain(`A  ${p('last.ts')}`);
  });

  it("HEAD moving right after the save's commit is not reported as the save's commit", async () => {
    const { top, root, p } = repo(prefix);
    committed(top, root);
    put(root, 'a.ts', 'A reviewed\n');
    put(root, 'other.ts', 'other staged\n');
    git(top, 'add', '-A');
    const undoAfterUpdate =
      (real: Git): Git =>
      async (args, index, input) => {
        const out = await real(args, index, input);
        if (args[0] === 'update-ref') git(top, 'reset', '-q', '--soft', 'HEAD~1');
        return out;
      };
    const reply = await commitWith(root, top, ['a.ts'], undoAfterUpdate);
    expect(reply.ok).toBe(false);
    expect(reply.commit).toBeUndefined();
    expect(show(top, `:${p('a.ts')}`)).toBe('A reviewed');
    expect(show(top, `:${p('other.ts')}`)).toBe('other staged');
  });
});

it.each([false, true])('changed paths unreadable (index unreadable: %s)', async (unread) => {
  const { top, root } = repo('apps/p');
  put(root, 'design/theme.ts', 'export const theme = 1;\n');
  let committed = false;
  const reply = await commitWith(
    root,
    top,
    ['design/theme.ts'],
    (real) => async (args, index, input) => {
      if (committed && (args[0] === 'diff-tree' || (unread && args[0] === 'diff-index')))
        throw new Error('cannot run');
      const out = await real(args, index, input);
      if (args[0] === 'update-ref') committed = true;
      return out;
    },
  );
  // HS2: the tree is compared before main moves, so a later diff-tree failure changes nothing.
  expect(reply.ok).toBe(!unread);
  if (unread) {
    expect(reply.detail).toContain('Git could not list which staged paths differ from that commit');
    expect(reply.detail).toContain('"design/theme.ts"');
  } else {
    expect(status(top)).toBe('');
    expect(reply.detail).not.toContain('could not list');
  }
});

it.each(['en', 'es'])('bounds product-local staging and puts recovery first (%s)', async (lang) => {
  vi.stubEnv('LC_ALL', lang);
  const { top, root } = repo('apps/p');
  for (let i = 0; i < 400; i++) put(root, `staged/${String(i).padStart(3, '0')}.ts`, 'staged\n');
  put(top, 'root.txt', 'outside staging\n');
  put(top, 'apps/q/private.txt', 'other product staging\n');
  git(top, 'add', '-A');
  put(root, 'design/theme.ts', 'export const theme = 1;\n');
  const reply = await reviewed(root, ['design/theme.ts']);
  expect(reply.ok).toBe(true);
  expect(reply.detail).not.toMatch(/root\.txt|private\.txt|\.\.\//);
  const staged = reply.detail?.split('\n')[1] ?? '';
  expect(staged.match(/"staged\//g)).toHaveLength(10);
  expect(staged).toContain(lang === 'en' ? ' and 390 more.' : ' y 390 más.');
  expect(staged).not.toContain('staged/010.ts');
  expect(staged.length).toBeLessThan(1000);
  put(root, 'design/theme.ts', 'export const theme = 2;\n');
  const blocked = await commitWith(
    root,
    top,
    ['design/theme.ts'],
    (real) => async (args, index, input) => {
      if (args[0] === 'reset') throw new Error('index.lock exists');
      return real(args, index, input);
    },
  );
  expect(blocked.ok).toBe(false);
  expect(blocked.detail?.split('\n')[1]).toContain('git reset HEAD --');
  expect(blocked.detail?.split('\n')[2]).toBe(staged);
  expect(stagedAgainstHead(top).split('\n')).toHaveLength(403);
  expect(show(top, ':root.txt')).toBe('outside staging');
  expect(show(top, ':apps/q/private.txt')).toBe('other product staging');
});
