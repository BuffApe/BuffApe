import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { automaticSave } from './commands/ui/autopilot-loop.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import { localIdentity } from './commands/ui/host.ts';
import { studioSave } from './commands/ui/save-route.ts';

const base = resolve('.ape/fu35-boundary');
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
  put('other.ts');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  const head = git(root, 'rev-parse', 'HEAD');
  const save = (files?: string[], fingerprint?: string) =>
    studioSave(root, { step: 'prototype', files, fingerprint });
  const hook = (text: string) => {
    put('.git/hooks/pre-commit', `#!/bin/sh\n${text}\n`);
    chmodSync(join(root, '.git/hooks/pre-commit'), 0o755);
  };
  return { root, put, head, save, hook };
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

describe('FU35 fix round exact save boundary', () => {
  it.each([false, true])(
    'saves a selected deletion without a replacement directory descendant (staged=%s)',
    async (stagedChild) => {
      const f = fixture();
      unlinkSync(join(f.root, 'a.ts'));
      f.put('a.ts/hidden.ts', 'not reviewed');
      if (stagedChild) git(f.root, 'add', '-A', '--', 'a.ts');
      const preview = await f.save(['a.ts']);
      const saved = await f.save(['a.ts'], fingerprint(preview));
      expect(saved.ok).toBe(true);
      expect(git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe('a.ts');
      expect(git(f.root, 'ls-tree', '-r', '--name-only', 'HEAD')).not.toContain('a.ts/hidden.ts');
      expect(readFileSync(join(f.root, 'a.ts/hidden.ts'), 'utf8')).toBe('not reviewed');
      if (stagedChild) expect(git(f.root, 'show', ':a.ts/hidden.ts')).toBe('not reviewed');
    },
  );
  it.each(['.ENV', 'server.pem', 'nested/private.KEY'])(
    'never lists or stages secret path %s',
    async (file) => {
      const f = fixture();
      f.put(file, 'synthetic secret fixture');
      f.put('safe.ts');
      expect(await f.save()).toHaveProperty('candidates', ['safe.ts']);
      const refused = await f.save([file]);
      expect(refused.ok).toBe(false);
      expect(refused.detail).toMatch(/secret/i);
      expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
      const reviewed = await f.save(['safe.ts']);
      expect((await f.save(['safe.ts'], fingerprint(reviewed))).ok).toBe(true);
      expect(git(f.root, 'ls-tree', '-r', '--name-only', 'HEAD')).not.toContain(file);
    },
  );
  it.each([false, true])('refuses a junction/symlink (outside=%s)', async (outside) => {
    const f = fixture();
    const target = outside ? fixture() : f;
    target.put('real/source.ts');
    symlinkSync(
      join(target.root, 'real'),
      join(f.root, 'linked'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const refused = await f.save(['linked/source.ts']);
    expect(refused.ok).toBe(false);
    expect(refused.detail).toMatch(/link|outside/i);
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
  });
  it('requires new review after selected index content changes without a working edit', async () => {
    const f = fixture();
    f.put('a.ts', 'reviewed source');
    const preview = await f.save(['a.ts']);
    git(f.root, 'add', 'a.ts');
    const refused = await f.save(['a.ts'], fingerprint(preview));
    expect(refused.ok).toBe(false);
    expect(fingerprint(refused)).not.toBe(fingerprint(preview));
    expect(refused).toHaveProperty('preview', ['a.ts']);
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.head);
  });
  it('reports an unstaged formatter edit honestly after a successful commit', async () => {
    const f = fixture();
    f.put('a.ts', 'reviewed source');
    const preview = await f.save(['a.ts']);
    f.hook('printf "formatted source" > a.ts');
    const saved = await f.save(['a.ts'], fingerprint(preview));
    expect(saved.ok).toBe(false);
    expect(saved).toHaveProperty('commit');
    expect(saved.detail).toMatch(/checks.*working|working.*checks/i);
    expect(git(f.root, 'show', 'HEAD:a.ts')).toBe('reviewed source');
    expect(readFileSync(join(f.root, 'a.ts'), 'utf8')).toBe('formatted source');
  });
  it('does not call a save good when a formatter stages edits the person never reviewed', async () => {
    const f = fixture();
    f.put('a.ts', 'reviewed source');
    const preview = await f.save(['a.ts']);
    f.hook('printf "formatted source" > a.ts\ngit add a.ts');
    const saved = await f.save(['a.ts'], fingerprint(preview));
    expect(saved.ok).toBe(false);
    // HS2: main never holds the bytes nobody reviewed.
    expect(saved).not.toHaveProperty('commit');
    expect(saved.detail).toContain('"a.ts"');
    expect(git(f.root, 'show', 'HEAD:a.ts')).toBe('tracked source');
    expect(readFileSync(join(f.root, 'a.ts'), 'utf8')).toBe('formatted source');
  });
});

it('automatically saves pending prototype source with the same secret exclusions', async () => {
  const f = fixture();
  f.put(
    'buffcore.config.ts',
    'export default { agents: { protected: [], hidden: [], owners: [] } };\n',
  );
  git(f.root, 'add', 'buffcore.config.ts');
  git(f.root, 'commit', '-qm', 'policy');
  f.put('prototype/current.ts', 'pending prototype');
  f.put('server.pem', 'synthetic secret');
  const chat = new ChatStore(f.root).create({ work: 'design', page: 'prototype' }, 'claude');
  const saved = await automaticSave(
    f.root,
    'prototype',
    chat,
    { identity: localIdentity(), hosted: false },
    () => true,
  );
  expect(git(f.root, 'show', `${saved}:prototype/current.ts`)).toBe('pending prototype');
  expect(git(f.root, 'diff-tree', '--no-commit-id', '--name-only', '-r', saved)).toBe(
    'prototype/current.ts',
  );
  expect(git(f.root, 'ls-tree', '-r', '--name-only', saved)).not.toContain('server.pem');
});
