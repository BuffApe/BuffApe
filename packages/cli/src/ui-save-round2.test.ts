import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { commitFiles } from './commands/ui/save-commit.ts';
import { type Git, gitFor } from './commands/ui/save-git.ts';
import { studioSave } from './commands/ui/save-route.ts';
import { selectedIndex } from './commands/ui/save-tree.ts';

const base = resolve('.ape/fu35-round2');
const roots: string[] = [];
const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
function fixture() {
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  roots.push(root);
  git(root, 'init', '-qb', 'main');
  git(root, 'config', 'user.name', 'Synthetic person');
  git(root, 'config', 'user.email', 'person@example.test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.hooksPath', '.no-hooks');
  const put = (file: string, text = 'synthetic source') => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  const commit = () => {
    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'fixture');
    return git(root, 'rev-parse', 'HEAD');
  };
  put('a.ts', 'original source');
  const head = commit();
  return { root, put, commit, head, read: gitFor(root) };
}
afterEach(() => {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(`${base}${sep}case-`)) throw new Error('Unexpected fixture path');
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
const fingerprint = (result: object) => {
  if (!('fingerprint' in result) || typeof result.fingerprint !== 'string')
    throw new Error('Missing review fingerprint');
  return result.fingerprint;
};

describe('FU35 final fix round', () => {
  it.each(['ETIMEDOUT', 'EIO', 'head-read'])(
    'reports the real commit after an update-ref %s error',
    async (fault) => {
      const f = fixture();
      f.put('a.ts', 'reviewed source');
      const preview = await commitFiles(
        f.root,
        f.read,
        { step: 'prototype' },
        f.head,
        ['a.ts'],
        async () => undefined,
      );
      let committed = false;
      let readFailed = false;
      const read: Git = async (args, index, input) => {
        if (
          fault === 'head-read' &&
          committed &&
          args[0] === 'rev-parse' &&
          args.at(-1) === 'HEAD' &&
          !readFailed
        ) {
          readFailed = true;
          throw new Error('Injected read error after git commit returned');
        }
        const result = await f.read(args, index, input);
        if (args[0] === 'update-ref') {
          committed = true;
          if (fault !== 'head-read')
            throw Object.assign(new Error('Injected error after the real commit'), { code: fault });
        }
        return result;
      };
      const result = await commitFiles(
        f.root,
        read,
        { step: 'prototype', fingerprint: fingerprint(preview) },
        f.head,
        ['a.ts'],
        async () => undefined,
      );
      // HS2: main holds the commit, so the save settles it; an unreadable HEAD is not confirmed.
      if (fault === 'head-read') {
        expect(result.ok).toBe(false);
        expect(result).not.toHaveProperty('commit');
        expect(result.detail).toContain('could not be confirmed');
      } else expect(result).toMatchObject({ ok: true, commit: git(f.root, 'rev-parse', 'HEAD') });
      expect(result.detail).not.toContain('Nothing was committed');
      expect(git(f.root, 'show', 'HEAD:a.ts')).toBe('reviewed source');
    },
  );
  it('does not claim nothing was committed when HEAD cannot be checked', async () => {
    const f = fixture();
    f.put('a.ts', 'reviewed source');
    const preview = await commitFiles(
      f.root,
      f.read,
      { step: 'prototype' },
      f.head,
      ['a.ts'],
      async () => undefined,
    );
    let committed = false;
    const read: Git = async (args, index, input) => {
      if (committed && args[0] === 'rev-parse') throw new Error('HEAD unavailable');
      const result = await f.read(args, index, input);
      if (args[0] === 'update-ref') {
        committed = true;
        throw new Error('Commit response lost');
      }
      return result;
    };
    const result = await commitFiles(
      f.root,
      read,
      { step: 'prototype', fingerprint: fingerprint(preview) },
      f.head,
      ['a.ts'],
      async () => undefined,
    );
    expect(git(f.root, 'rev-parse', 'HEAD')).not.toBe(f.head);
    expect(result.detail).toContain('could not be confirmed');
    expect(result.detail).not.toContain('Nothing was committed');
  });
  it('checks main before saying a failed update made nothing', async () => {
    const f = fixture();
    f.put('a.ts', 'reviewed source');
    const preview = await commitFiles(
      f.root,
      f.read,
      { step: 'prototype' },
      f.head,
      ['a.ts'],
      async () => undefined,
    );
    const calls: string[][] = [];
    const read: Git = async (args, index, input) => {
      calls.push(args);
      if (args[0] === 'update-ref') throw new Error('Refused before recording');
      return f.read(args, index, input);
    };
    const result = await commitFiles(
      f.root,
      read,
      { step: 'prototype', fingerprint: fingerprint(preview) },
      f.head,
      ['a.ts'],
      async () => undefined,
    );
    const at = calls.findIndex((args) => args[0] === 'update-ref');
    expect(calls.slice(at + 1)).toContainEqual([
      'merge-base',
      '--is-ancestor',
      expect.any(String),
      'refs/heads/main',
    ]);
    expect(result.detail).toContain(
      'Git or a product hook refused the save. Nothing was committed.',
    );
    expect(result).not.toHaveProperty('commit');
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
  });
  it('keeps a changed submodule pointer as a gitlink update', async () => {
    const f = fixture();
    const source = fixture();
    source.put('version.ts', 'second');
    const next = source.commit();
    git(f.root, '-c', 'protocol.file.allow=always', 'submodule', 'add', source.root, 'vendor');
    git(join(f.root, 'vendor'), 'checkout', source.head);
    f.commit();
    git(join(f.root, 'vendor'), 'checkout', next);
    const preview = await studioSave(f.root, { step: 'prototype', files: ['vendor'] });
    const saved = await studioSave(f.root, {
      step: 'prototype',
      files: ['vendor'],
      fingerprint: fingerprint(preview),
    });
    expect(saved.ok).toBe(true);
    expect(git(f.root, 'ls-tree', 'HEAD', '--', 'vendor')).toBe(`160000 commit ${next}\tvendor`);
    expect(git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe('vendor');
  });
  it('reads 600 long staged paths exactly without an oversized Windows command line', async () => {
    const f = fixture();
    const files = Array.from(
      { length: 600 },
      (_, n) => `p-${String(n).padStart(3, '0')}-${'x'.repeat(66)}.ts`,
    );
    for (const file of files) f.put(file);
    git(f.root, 'add', '.');
    const wanted = new Set(files);
    const expected = git(f.root, 'ls-files', '--stage', '-z')
      .split('\0')
      .filter((entry) => wanted.has(entry.slice(entry.indexOf('\t') + 1)))
      .sort()
      .join('\0');
    const calls: string[][] = [];
    const read: Git = async (args, index, input) => {
      calls.push(args);
      return f.read(args, index, input);
    };
    expect(await selectedIndex(read, files)).toBe(expected);
    expect(calls.every((args) => args.join(' ').length < 8192)).toBe(true);
  });
  it('labels modified and deleted files relative to a product subfolder', async () => {
    const f = fixture();
    f.put('product/modified.ts');
    f.put('product/deleted.ts');
    f.commit();
    f.put('product/modified.ts', 'changed');
    unlinkSync(join(f.root, 'product/deleted.ts'));
    f.put('product/new.ts');
    const preview = await studioSave(join(f.root, 'product'), { step: 'prototype' });
    expect(preview).toHaveProperty('kinds', {
      'deleted.ts': 'delete',
      'modified.ts': 'modify',
      'new.ts': 'add',
    });
  });
  it('parses a deleted file whose name is also the status token D', async () => {
    const f = fixture();
    f.put('D');
    f.commit();
    unlinkSync(join(f.root, 'D'));
    const preview = await studioSave(f.root, { step: 'prototype' });
    expect(preview).toHaveProperty('kinds', { D: 'delete' });
  });
});
