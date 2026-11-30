import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { commitFiles } from './commands/ui/save-commit.ts';
import { type Git, gitFor } from './commands/ui/save-git.ts';
import { studioSave } from './commands/ui/save-route.ts';

const base = resolve('.ape/fu35-tree-compare');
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
  git(root, 'config', 'core.hooksPath', join(root, '.git/hooks'));
  const put = (file: string, text = 'synthetic source') => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  put('a.ts', 'tracked source');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  const head = git(root, 'rev-parse', 'HEAD');
  const hook = (text: string) => {
    put('.git/hooks/pre-commit', `#!/bin/sh\n${text}\n`);
    chmodSync(join(root, '.git/hooks/pre-commit'), 0o755);
  };
  const save = async () => {
    put('a.ts', 'reviewed source');
    const preview = await studioSave(root, { step: 'prototype', files: ['a.ts'] });
    return {
      preview,
      saved: () =>
        studioSave(root, {
          step: 'prototype',
          files: ['a.ts'],
          fingerprint: fingerprintOf(preview),
        }),
    };
  };
  return { root, put, head, hook, save };
}
afterEach(() => {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(`${base}${sep}case-`)) throw new Error('Unexpected fixture path');
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
const fingerprintOf = (result: object) => {
  if (!('fingerprint' in result) || typeof result.fingerprint !== 'string')
    throw new Error('Missing review fingerprint');
  return result.fingerprint;
};

describe('FU35 reviewed save compares the staged tree before main moves', () => {
  it('still saves when no hook changes anything', async () => {
    const f = fixture();
    const { saved } = await f.save();
    const result = await saved();
    expect(result.ok).toBe(true);
    expect(git(f.root, 'show', 'HEAD:a.ts')).toBe('reviewed source');
  });
  it('refuses before committing when a hook rewrites a reviewed file after staging', async () => {
    const f = fixture();
    const { saved } = await f.save();
    f.hook('printf "formatted source" > a.ts\ngit add a.ts');
    const result = await saved();
    // HS2: the comparison comes before main moves.
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty('commit');
    expect(result.detail).toContain('"a.ts"');
    expect(result.detail).toContain('a repository check changed these files');
    expect(result.detail).not.toMatch(/^Saved/m);
    expect(result.detail).not.toContain('Record');
  });
  it.each([
    ['the commit succeeded', false],
    ['Git failed after HEAD moved', true],
  ])('never says saved when the tree comparison cannot be made (%s)', async (_name, failCommit) => {
    const f = fixture();
    f.put('a.ts', 'reviewed source');
    const read = gitFor(f.root);
    let committed = false;
    const wrapped: Git = async (args, index, input) => {
      if (committed && args[0] === 'diff')
        throw new Error('Injected failure of the tree comparison');
      const out = await read(args, index, input);
      if (args[0] === 'update-ref') {
        committed = true;
        if (failCommit) throw new Error('Injected error after the real commit');
      }
      return out;
    };
    const run = (fingerprint?: string) =>
      commitFiles(
        f.root,
        wrapped,
        { step: 'prototype', fingerprint },
        f.head,
        ['a.ts'],
        async () => undefined,
      );
    const preview = await run();
    const result = await run(fingerprintOf(preview));
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('commit', git(f.root, 'rev-parse', 'HEAD'));
    expect(result).not.toHaveProperty('changed');
    expect(result.detail).toContain('could not be confirmed');
  });
  it('names the extra file a hook staged', async () => {
    const f = fixture();
    const { saved } = await f.save();
    f.put('scratch/notes.md', 'keep');
    f.hook('git add scratch/notes.md');
    const result = await saved();
    expect(result.ok).toBe(false);
    expect(result.detail).toContain('"scratch/notes.md"');
    expect(result.detail).not.toContain('"a.ts"');
  });
  it('compares before main moves, so Git failing after the update cannot publish a changed tree', async () => {
    const f = fixture();
    f.put('a.ts', 'reviewed source');
    const read = gitFor(f.root);
    const run = (fingerprint?: string) =>
      commitFiles(
        f.root,
        wrapped,
        { step: 'prototype', fingerprint },
        f.head,
        ['a.ts'],
        async () => undefined,
      );
    const wrapped: Git = async (args, index, input) => {
      const out = await read(args, index, input);
      if (args[0] === 'update-ref') throw new Error('Injected error after the real commit');
      return out;
    };
    const preview = await commitFiles(
      f.root,
      read,
      { step: 'prototype' },
      f.head,
      ['a.ts'],
      async () => undefined,
    );
    f.hook('printf "formatted source" > a.ts\ngit add a.ts');
    const result = await run(fingerprintOf(preview));
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty('commit');
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
    expect(result.detail).toContain('"a.ts"');
    expect(result.detail).toContain('a repository check changed these files');
  });
});
