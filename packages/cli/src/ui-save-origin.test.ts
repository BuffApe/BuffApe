import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { commitFiles } from './commands/ui/save-commit.ts';
import * as saveGit from './commands/ui/save-git.ts';
import { type Git, gitFor } from './commands/ui/save-git.ts';
import { planningSaveFiles, savePrototypeApproval, studioSave } from './commands/ui/save-route.ts';

// A loaded machine can take tens of seconds for a case's several git runs.
vi.setConfig({ testTimeout: 60_000 });

/** Commit identity follows its parent, regardless of hooks, subjects or signatures. */
const base = resolve('.ape/fu35-origin');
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
  const root = prefix ? join(top, prefix) : top;
  put(
    root,
    'buffcore.config.ts',
    'export default { agents: { protected: [], hidden: [], owners: [] } };\n',
  );
  put(root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');
  put(root, 'design/b.ts', 'export const b = 1;\n');
  put(root, 'prototype/versions/C-001.json', '{"approved":false}\n');
  git(top, 'add', '.');
  git(top, 'commit', '-qm', 'fixture');
  return { top, root, p: (file: string) => (prefix ? `${prefix}/${file}` : file) };
}
function hook(top: string, name: string, body: string) {
  put(top, `.no-hooks/${name}`, `#!/bin/sh\n${body}\n`);
  chmodSync(join(top, '.no-hooks', name), 0o755);
  git(top, 'add', `.no-hooks/${name}`);
  git(top, '-c', 'core.hooksPath=.off', 'commit', '-qm', `hook ${name}`);
}
const prefixSubject = `sed -i '1s/^/ABC-1 /' "$1"`;
type Reply = { ok: boolean; commit?: string; detail?: string; fingerprint?: string };
const save = async (root: string, step: string, fingerprint?: string, files?: string[]) =>
  (await studioSave(root, { step, fingerprint, files } as never)) as Reply;
async function reviewed(root: string, files: string[], step = 'brand') {
  const review = await save(root, step, undefined, files);
  return save(root, step, review.fingerprint, files);
}
const status = (top: string) => run(top, 'status', '--porcelain', '-uall').replace(/\n$/, '');
const show = (top: string, spec: string) => git(top, 'show', spec);

const keys = mkdtempSync(join(tmpdir(), 'fu35-keys-'));
afterAll(() => rmSync(keys, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
const keyed = (() => {
  try {
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', join(keys, 'k')], {
      stdio: 'pipe',
      windowsHide: true,
    });
    return true;
  } catch {
    return false;
  }
})();

describe.each([
  ['the repository root', ''],
  ['a subfolder product', 'apps/p'],
])("FU35 the save's own commit whatever its message (%s)", (_, prefix) => {
  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of roots.splice(0))
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  /** A Brand save of a changed and a new file, then a Reload and a terminal commit. */
  async function brandSave(
    top: string,
    root: string,
    p: (file: string) => string,
    subject?: string,
  ) {
    put(root, 'design/b.ts', 'export const b = 2;\n');
    put(root, 'design/new.ts', 'export const n = 1;\n');
    const head = git(top, 'rev-parse', 'HEAD');
    const reply = await reviewed(root, ['design/b.ts', 'design/new.ts']);
    expect(reply).toMatchObject({ ok: true });
    expect(git(top, 'rev-parse', 'HEAD')).not.toBe(head);
    if (subject) expect(git(top, 'log', '-1', '--format=%s')).toBe(subject);
    expect(status(top)).toBe('');
    expect(await save(root, 'brand')).toMatchObject({ ok: true, files: [] });
    git(top, 'commit', '-qn', '--allow-empty', '-m', 'terminal commit');
    expect(show(top, `HEAD:${p('design/b.ts')}`)).toBe('export const b = 2;');
    expect(show(top, `HEAD:${p('design/new.ts')}`)).toBe('export const n = 1;');
  }

  it.each([
    [
      'a commit-msg hook prefixes the subject',
      'commit-msg',
      prefixSubject,
      'ABC-1 brand: saved from the studio (2 files)',
    ],
    [
      'a prepare-commit-msg hook is not run',
      'prepare-commit-msg',
      `sed -i '1s/^/[main] /' "$1"`,
      'brand: saved from the studio (2 files)',
    ],
    [
      'a post-commit hook rewords the commit',
      'post-commit',
      `m="$(git rev-parse --git-dir)/amended"; [ -f "$m" ] || { touch "$m"; git commit --amend -qn -m reworded; }`,
      'reworded',
    ],
  ])('a Brand save stays a plain save when %s', async (_name, file, body, subject) => {
    const { top, root, p } = repo(prefix);
    hook(top, file, body);
    await brandSave(top, root, p, subject);
  });

  const once = (body: string) =>
    `m="$(git rev-parse --git-dir)/once"; [ -f "$m" ] || { touch "$m"; ${body}; }`;

  it("a post-commit hook that stages a file into the studio's index leaves a plain save", async () => {
    const { top, root, p } = repo(prefix);
    hook(top, 'post-commit', once('echo gen > GEN.txt; git add GEN.txt'));
    put(root, 'design/b.ts', 'export const b = 2;\n');
    expect(await reviewed(root, ['design/b.ts'])).toMatchObject({ ok: true });
    expect(status(top)).toBe('?? GEN.txt');
    expect(show(top, `:${p('design/b.ts')}`)).toBe('export const b = 2;');
  });

  it('a post-commit hook that commits on top leaves the index on the saved tree and names recovery', async () => {
    const { top, root, p } = repo(prefix);
    hook(top, 'post-commit', once('git commit -qn --allow-empty -m "ci trigger"'));
    const files = ['design/b.ts', ...Array.from({ length: 11 }, (_, i) => `design/f${i}.ts`)];
    for (const file of files) put(root, file, 'export const b = 2;\n');
    const reply = await reviewed(root, files);
    expect(reply).toMatchObject({ ok: false });
    expect(reply.commit).toBeUndefined();
    expect(reply.detail).toContain('git reset HEAD --');
    for (const file of files) expect(reply.detail).toContain(JSON.stringify(file));
    expect(show(top, `:${p('design/b.ts')}`)).toBe('export const b = 2;');
    expect(git(top, 'diff', '--cached', '--name-only')).toBe('');
    // The step, after the person edited the file again: the next save commits the new content.
    put(root, 'design/b.ts', 'export const b = 3;\n');
    git(root, 'reset', '-q', 'HEAD', '--', ...files);
    expect(await reviewed(root, ['design/b.ts'])).toMatchObject({ ok: true });
    expect(status(top)).toBe('');
    expect(show(top, `HEAD:${p('design/b.ts')}`)).toBe('export const b = 3;');
  });

  it('a planning save stays a plain save when a hook rewrites the subject', async () => {
    const { top, root } = repo(prefix);
    hook(top, 'commit-msg', prefixSubject);
    put(root, 'plan/brief.md', 'Brief.\n');
    expect(await reviewed(root, ['plan/brief.md'], 'plan')).toMatchObject({ ok: true });
    expect(status(top)).toBe('');
    expect(await planningSaveFiles(root)).toEqual([]);
  });

  const approved = '{"approved":true}';
  it.each([
    ['commit-msg', prefixSubject, true, approved, false],
    ['post-commit', once('git commit -qn --allow-empty -m top'), false, approved, false],
    // HS2: a pre-commit hook that changes the reviewed tree never moves main.
    ['pre-commit', 'echo extra > extra.txt; git add extra.txt', false, '{"approved":false}', false],
    ['pre-commit', 'echo >> "$record"; git add "$record"', false, '{"approved":false}', false],
    ['pre-commit', 'exit 1', false, '{"approved":false}', false],
    ['post-commit', once('git commit -qn --allow-empty -m top'), false, approved, true],
  ])('approval %# after %s: %s', async (name, body, plain, head, unread) => {
    const { top, root, p } = repo(prefix);
    const file = 'prototype/versions/C-001.json';
    hook(top, name, `record=${p(file)}; ${body}`);
    if (unread) {
      const real = gitFor(root);
      vi.spyOn(saveGit, 'approvalGit').mockResolvedValueOnce(async (args, index, input) => {
        if (args[0] === 'show') throw new Error('HEAD unreadable');
        return real(args, index, input);
      });
    }
    const approve = () => {
      put(root, file, `${approved}\n`);
      return 'record';
    };
    const reply = savePrototypeApproval(root, 'C-001', approve, 'person@example.test');
    if (plain) await expect(reply).resolves.toBe('record');
    else await expect(reply).rejects.toThrow();
    expect(run(top, 'show', `HEAD:${p(file)}`)).toBe(`${head}\n`);
    const kept = !unread && head === approved;
    expect(readFileSync(join(root, file), 'utf8')).toBe(`{"approved":${kept}}\n`);
    if (plain) expect(status(top)).toBe('');
  });

  it("the save's own commit reached through a failed update-ref follows when a hook also rewrites its subject", async () => {
    const { top, root } = repo(prefix);
    hook(top, 'commit-msg', prefixSubject);
    put(root, 'design/b.ts', 'export const b  =  1;\n');
    put(root, 'design/theme.ts', 'export const theme = 1;\n');
    git(top, 'add', '-A');
    const real = gitFor(root);
    const timedOut: Git = async (args, index, input) => {
      const out = await real(args, index, input);
      if (args[0] === 'update-ref')
        throw Object.assign(new Error('Git timed out'), { code: 'ETIMEDOUT' });
      return out;
    };
    const files = ['design/b.ts', 'design/theme.ts'];
    const review = await save(root, 'brand', undefined, files);
    const reply: Reply = await commitFiles(
      root,
      timedOut,
      { step: 'brand', fingerprint: review.fingerprint } as never,
      git(top, 'rev-parse', 'HEAD'),
      files,
      async () => undefined,
    );
    // Main holds the commit after the stopped update: the save reports it and the index follows.
    expect(reply.ok).toBe(true);
    expect(reply.commit).toBe(git(top, 'rev-parse', 'HEAD'));
    expect(git(top, 'log', '-1', '--format=%s')).toBe(
      'ABC-1 brand: saved from the studio (2 files)',
    );
    expect(status(top)).toBe('');
    expect(await save(root, 'brand')).toMatchObject({ ok: true, files: [] });
  });

  it.runIf(keyed)(
    'a Brand save stays a plain save with signed commits and log.showSignature',
    async () => {
      const { top, root, p } = repo(prefix);
      git(top, 'config', 'gpg.format', 'ssh');
      git(top, 'config', 'user.signingkey', join(keys, 'k').replace(/\\/g, '/'));
      git(top, 'config', 'commit.gpgsign', 'true');
      git(top, 'config', 'log.showSignature', 'true');
      await brandSave(top, root, p);
    },
  );
});

it('fails a terminal commit in a case that lost its .git, never reaching this checkout', () => {
  const { top } = repo('');
  const checkout = () => execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const head = checkout();
  try {
    rmSync(join(top, '.git'), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    expect(() => git(top, 'commit', '-qn', '--allow-empty', '-m', 'terminal commit')).toThrow();
    // The code under test runs git with the test's own environment: fenced at `.ape` too.
    expect(() =>
      execFileSync('git', ['rev-parse', '--git-dir'], { cwd: top, stdio: 'pipe' }),
    ).toThrow();
    expect(checkout()).toBe(head);
  } finally {
    for (const dir of roots.splice(0))
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
