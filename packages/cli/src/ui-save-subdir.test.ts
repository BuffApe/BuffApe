import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readVersions, recordVersion } from './commands/prototype/versions.ts';
import { commitFiles } from './commands/ui/save-commit.ts';
import { type Git, gitFor } from './commands/ui/save-git.ts';
import { studioSave } from './commands/ui/save-route.ts';

// HS2: a hook's change is reviewed again, so several cases run one more reviewed save.
vi.setConfig({ testTimeout: 60_000 });

/**
 * A product in a subdirectory of its repository (the playground is one): the person's staging and
 * the paths a hook touches outside the product follow the same rules as at the repository root.
 */
const base = resolve('.ape/fu35-subdir');
const roots: string[] = [];
const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
const git = (cwd: string, ...args: string[]) => run(cwd, ...args).trim();
const put = (root: string, file: string, text: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
function repo() {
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
  const root = join(top, 'apps/p');
  put(
    root,
    'buffcore.config.ts',
    'export default { agents: { protected: [], hidden: [], owners: [] } };\n',
  );
  put(root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');
  put(root, 'a.ts', 'original\n');
  put(root, 'other.ts', 'other\n');
  git(top, 'add', '.');
  git(top, 'commit', '-qm', 'fixture');
  return { top, root };
}
function hook(top: string, body: string) {
  put(top, '.no-hooks/pre-commit', `#!/bin/sh\n${body}\n`);
  chmodSync(join(top, '.no-hooks/pre-commit'), 0o755);
  git(top, 'add', '.no-hooks/pre-commit');
  git(top, 'commit', '-qnm', 'hook');
}
type Reply = { ok: boolean; commit?: string; detail?: string; fingerprint?: string };
const save = async (root: string, fingerprint?: string, files?: string[]) =>
  (await studioSave(root, { step: 'brand', fingerprint, files } as never)) as Reply;
async function reviewed(root: string, files: string[]) {
  const review = await save(root, undefined, files);
  return save(root, review.fingerprint, files);
}
const status = (top: string) => run(top, 'status', '--porcelain', '-uall').replace(/\n$/, '');
const show = (top: string, spec: string) => git(top, 'show', spec);
const formatTheme =
  'if [ -f apps/p/design/theme.ts ]; then printf "formatted\\n" > apps/p/design/theme.ts; git add apps/p/design/theme.ts; fi';

afterEach(() => {
  vi.unstubAllEnvs();
  for (const top of roots.splice(0)) {
    if (!top.startsWith(`${base}${sep}case-`)) throw new Error('Unexpected fixture path');
    rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

describe('FU35 a product in a subdirectory keeps the person’s staging', () => {
  it('a changed reply keeps a reviewed file the person staged with other content', async () => {
    const { top, root } = repo();
    hook(top, formatTheme);
    put(root, 'a.ts', 'staged by the person\n');
    git(root, 'add', 'a.ts');
    put(root, 'a.ts', 'reviewed\n');
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    const confirm = await reviewed(root, ['a.ts', 'design/theme.ts']);
    expect(confirm.ok).toBe(false);
    expect(show(top, ':apps/p/a.ts')).toBe('staged by the person');
    expect(readFileSync(join(root, 'a.ts'), 'utf8')).toBe('reviewed\n');
    expect(status(top)).toBe('MM apps/p/a.ts\n?? apps/p/design/theme.ts');
  });

  it('a plain save keeps the same staging', async () => {
    const { top, root } = repo();
    put(root, 'a.ts', 'staged by the person\n');
    git(root, 'add', 'a.ts');
    put(root, 'a.ts', 'reviewed\n');
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    expect((await reviewed(root, ['a.ts', 'design/theme.ts'])).ok).toBe(true);
    expect(show(top, ':apps/p/a.ts')).toBe('staged by the person');
    expect(status(top)).toBe('MM apps/p/a.ts');
  });

  it('a staged-tree refusal keeps staging a hook dropped from the temporary index', async () => {
    const { top, root } = repo();
    hook(top, 'git rm -q --cached apps/p/other.ts');
    const head = git(top, 'rev-parse', 'HEAD');
    put(root, 'other.ts', 'person staged\n');
    git(root, 'add', 'other.ts');
    put(root, 'other.ts', 'person working\n');
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    expect((await reviewed(root, ['design/theme.ts'])).ok).toBe(false);
    expect(git(top, 'rev-parse', 'HEAD')).toBe(head);
    expect(show(top, ':apps/p/other.ts')).toBe('person staged');
    expect(readFileSync(join(root, 'other.ts'), 'utf8')).toBe('person working\n');
  });

  it('a plain save keeps staging that is not part of it', async () => {
    const { top, root } = repo();
    put(root, 'other.ts', 'person staged\n');
    git(root, 'add', 'other.ts');
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    expect((await reviewed(root, ['design/theme.ts'])).ok).toBe(true);
    expect(show(top, ':apps/p/other.ts')).toBe('person staged');
  });

  it('a changed reply moves nothing, also for a file the hook changed outside the product', async () => {
    const { top, root } = repo();
    hook(top, `${formatTheme}\nprintf "regenerated\\n" > root.txt\ngit add root.txt`);
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    const head = git(top, 'rev-parse', 'HEAD');
    const confirm = await reviewed(root, ['design/theme.ts']);
    expect(confirm.ok).toBe(false);
    expect(git(top, 'rev-parse', 'HEAD')).toBe(head);
    expect(status(top)).toBe(' M root.txt\n?? apps/p/design/theme.ts');
  });

  it('a path outside the product that the person staged stays staged', async () => {
    const { top, root } = repo();
    hook(top, `${formatTheme}\nprintf "regenerated\\n" > root.txt\ngit add root.txt`);
    put(top, 'root.txt', 'person staged\n');
    git(top, 'add', 'root.txt');
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    expect((await reviewed(root, ['design/theme.ts'])).ok).toBe(false);
    expect(show(top, ':root.txt')).toBe('person staged');
  });

  it('keeps what the person staged while the commit hook was running', async () => {
    const { top, root } = repo();
    // The hook runs while the real index is open: the person stages theme.ts meanwhile.
    hook(
      top,
      `${formatTheme}
h=$(printf 'staged mid-save\\n' | git hash-object -w --stdin)
env -u GIT_INDEX_FILE git update-index --add --cacheinfo 100644,$h,apps/p/design/theme.ts`,
    );
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    const confirm = await reviewed(root, ['design/theme.ts']);
    expect(confirm.ok).toBe(false);
    expect(show(top, ':apps/p/design/theme.ts')).toBe('staged mid-save');
  });

  it('names the git reset to run when the index cannot follow the commit', async () => {
    const reply = await blocked('reset', ['design/theme.ts']);
    expect(reply.ok).toBe(false);
    expect(reply.detail).toContain('git reset HEAD -- with these paths:');
    expect(reply.detail?.split('\n')[1]).toContain('"design/theme.ts"');
  });

  it('Brand: git add -A of the reviewed file and a formatter hook: clean status', async () => {
    const { top, root } = repo();
    hook(top, formatTheme);
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    git(top, 'add', '-A');
    expect((await reviewed(root, ['design/theme.ts'])).ok).toBe(false);
    // HS2: nothing moved; the person stages and reviews the formatted file.
    git(top, 'add', '-A');
    expect((await reviewed(root, ['design/theme.ts'])).ok).toBe(true);
    expect(status(top)).toBe('');
    expect(git(top, 'diff', '--cached', 'HEAD')).toBe('');
    expect(await save(root)).toMatchObject({ ok: true });
  });

  it('Prototype: git add -A of the snapshot files and a formatter hook: clean, and the version records', async () => {
    const { top, root } = repo();
    hook(
      top,
      `for f in apps/p/prototype/snapshots/*/report.json; do [ -f "$f" ] || continue; printf '%s\\n' "$(cat "$f")" > "$f.tmp" && mv "$f.tmp" "$f"; git add "$f"; done`,
    );
    put(
      root,
      'plan/changes/C-001-notes.md',
      '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
    );
    git(top, 'add', '-A');
    git(top, 'commit', '-qm', 'change');
    const head = git(top, 'rev-parse', 'HEAD');
    put(
      root,
      `prototype/snapshots/${head}/report.json`,
      JSON.stringify({
        commit: head,
        createdAt: new Date().toISOString(),
        dirty: false,
        scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
        problems: [],
      }),
    );
    put(root, `prototype/snapshots/${head}/data.json`, '{"records":[],"relationships":[]}');
    git(top, 'add', '-A');
    const files = [
      `prototype/snapshots/${head}/data.json`,
      `prototype/snapshots/${head}/report.json`,
    ];
    const review = (await studioSave(root, { step: 'prototype', files } as never)) as Reply & {
      fingerprint?: string;
    };
    const body = { step: 'prototype', fingerprint: review.fingerprint, files } as never;
    expect(((await studioSave(root, body)) as Reply).ok).toBe(false);
    // HS2: nothing moved; the person stages and reviews the formatted report.
    git(top, 'add', '-A');
    const again = (await studioSave(root, { step: 'prototype', files } as never)) as Reply;
    const confirm = { step: 'prototype', fingerprint: again.fingerprint, files } as never;
    expect(((await studioSave(root, confirm)) as Reply).ok).toBe(true);
    expect(status(top)).toBe('');
    await recordVersion(root, 'C-001', 'After the formatter');
    expect(readVersions(root, 'C-001').versions).toHaveLength(1);
  });

  it('staging with other content than the reviewed file is kept byte for byte', async () => {
    const { top, root } = repo();
    hook(top, formatTheme);
    put(root, 'design/theme.ts', 'staged by the person\n');
    git(root, 'add', 'design/theme.ts');
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    expect((await reviewed(root, ['design/theme.ts'])).ok).toBe(false);
    expect(show(top, ':apps/p/design/theme.ts')).toBe('staged by the person');
  });

  /** A save whose real `reset` or `diff-index` cannot run: the reply of its confirm step. */
  async function blocked(fail: string, files: string[], hookBody?: string) {
    const { top, root } = repo();
    if (hookBody) hook(top, hookBody);
    put(root, 'a.ts', 'staged by the person\n');
    git(root, 'add', 'a.ts');
    put(root, 'a.ts', 'reviewed\n');
    for (const file of files.filter((file) => file !== 'a.ts'))
      put(root, file, 'export const theme = 1;\n');
    const real = gitFor(root);
    const locked: Git = (args, index, input) =>
      args[0] === fail ? Promise.reject(new Error('cannot run')) : real(args, index, input);
    const head = git(top, 'rev-parse', 'HEAD');
    const guard = async () => undefined;
    const review = await commitFiles(root, locked, { step: 'brand' }, head, files, guard);
    const body = { step: 'brand', fingerprint: (review as { fingerprint?: string }).fingerprint };
    return commitFiles(root, locked, body as never, head, files, guard);
  }

  it.each([
    ['en', "in the product's folder, run git reset HEAD -- with these paths:"],
    ['es', 'en la carpeta del producto, ejecuta git reset HEAD -- con estas rutas:'],
  ])('names every recovery path beyond ten and where to reset (%s)', async (lang, words) => {
    vi.stubEnv('LC_ALL', lang);
    const files = [
      'design/theme.ts',
      ...Array.from({ length: 11 }, (_, i) => `design/f${i}.ts`),
    ].sort();
    const { detail } = await blocked('reset', files);
    expect(detail).toContain(words);
    for (const file of files) expect(detail?.split('\n')[1]).toContain(JSON.stringify(file));
    for (const file of files) expect(detail?.split('\n')[0]).toContain(JSON.stringify(file));
  });

  it('a failed plain-save refresh names only the paths it meant to reset', async () => {
    const reply = await blocked('reset', ['a.ts', 'design/theme.ts']);
    expect(reply.ok).toBe(false);
    expect(reply.detail).toContain('refreshing the index failed');
    const line = (reply.detail ?? '').split('\n')[1] ?? '';
    expect(line).toContain('"design/theme.ts"');
    expect(line).not.toContain('"a.ts"');
  });

  it('names the saved paths when the staging cannot be read after the commit', async () => {
    const reply = await blocked('diff-index', ['design/theme.ts']);
    expect(reply.ok).toBe(false);
    expect(reply.detail).toContain('refreshing the index failed');
    expect(reply.detail).toContain('"design/theme.ts"');
  });
});
