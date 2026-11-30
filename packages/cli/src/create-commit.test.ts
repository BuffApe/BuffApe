import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from './commands/create.ts';

const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
vi.mock('./bundled.ts', async (actual) => ({
  ...(await actual<typeof import('./bundled.ts')>()),
  bundledPath: () => join(repo, '.claude/skills'),
}));

let folder: string;
let config: string;
function git(...args: string[]) {
  return spawnSync('git', args, { cwd: join(folder, 'demo'), encoding: 'utf8' });
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'ape-create-commit-'));
  config = join(folder, 'gitconfig');
  writeFileSync(config, '');
  vi.stubEnv('GIT_CONFIG_GLOBAL', config);
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  vi.stubEnv('GIT_CONFIG_COUNT', '0');
  for (const key of [
    'GIT_AUTHOR_NAME',
    'GIT_AUTHOR_EMAIL',
    'GIT_COMMITTER_NAME',
    'GIT_COMMITTER_EMAIL',
    'EMAIL',
    'GIT_CONFIG',
  ])
    vi.stubEnv(key, undefined);
  vi.spyOn(process, 'cwd').mockReturnValue(folder);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = 0;
  // Only this test's own throwaway directory: no dependencies or pnpm links are installed.
  rmSync(folder, { recursive: true, force: true });
});

describe('ape create first commit', () => {
  it('commits all nonignored files with the person’s own author and committer', async () => {
    writeFileSync(config, '[user]\nname = Product Founder\nemail = founder@example.test\n');
    await create('demo', { json: true });
    expect(process.exitCode).toBe(0);
    expect(git('rev-list', '--count', 'HEAD').stdout.trim()).toBe('1');
    expect(git('log', '-1', '--format=%s').stdout.trim()).toBe('chore: a new BuffCore product');
    expect(git('log', '-1', '--format=%an|%ae|%cn|%ce').stdout.trim()).toBe(
      'Product Founder|founder@example.test|Product Founder|founder@example.test',
    );
    const tracked = git('ls-files').stdout.split('\n');
    expect(tracked).toContain('plan/brief.md');
    expect(tracked).toContain('.githooks/pre-commit');
    expect(tracked).not.toContain('.env');
    expect(git('status', '--porcelain').stdout).toBe('');
    expect(git('config', '--local', '--get', 'user.name').status).toBe(1);
    expect(git('config', 'core.hooksPath').stdout.trim()).toBe('.githooks');
    expect(console.error).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledOnce();
    expect(JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])).created).toBe('demo');
  });

  it.each(['', '[user]\nname = Product Founder\n'])(
    'skips without a complete identity, keeping JSON clean: %s',
    async (identity) => {
      writeFileSync(config, identity);
      await create('demo', { json: true });
      expect(process.exitCode).toBe(0);
      expect(git('rev-parse', '--verify', 'HEAD').status).not.toBe(0);
      expect(git('config', '--local', '--get', 'user.name').status).toBe(1);
      expect(git('config', '--local', '--get', 'user.email').status).toBe(1);
      // --json owns stdout and keeps stderr empty: the skip is in its one line.
      expect(console.error).not.toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledOnce();
      const result = JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0]));
      expect(result.created).toBe('demo');
      expect(result.commitSkipped).toBe('no-git-identity');
    },
  );

  it('says how to make the first commit in text mode when there is no identity', async () => {
    await create('demo', {});
    expect(process.exitCode).toBe(0);
    expect(git('rev-parse', '--verify', 'HEAD').status).not.toBe(0);
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('git config user.name and git config user.email'),
    );
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('git add -A and git commit -m "chore: a new BuffCore product"'),
    );
  });

  it('leaves commitSkipped out of the JSON when the first commit is made', async () => {
    writeFileSync(config, '[user]\nname = Product Founder\nemail = founder@example.test\n');
    await create('demo', { json: true });
    const result = JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0]));
    expect(result).not.toHaveProperty('commitSkipped');
  });

  it('leaves an existing history and the person’s uncommitted work alone with --here', async () => {
    writeFileSync(config, '[user]\nname = Product Founder\nemail = founder@example.test\n');
    await create('demo', { json: true });
    const head = git('rev-parse', 'HEAD').stdout;
    expect(head.trim()).toMatch(/^[a-f0-9]{40}$/);
    writeFileSync(join(folder, 'demo', 'notes.txt'), 'Personal work');
    vi.mocked(process.cwd).mockReturnValue(join(folder, 'demo'));
    await create('demo', { here: true, json: true });
    expect(git('rev-parse', 'HEAD').stdout).toBe(head);
    expect(git('status', '--porcelain').stdout).toContain('?? notes.txt');
  });
});
