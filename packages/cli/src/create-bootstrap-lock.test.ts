import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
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
let root: string;
let config: string;
const lockText = "lockfileVersion: '9.0'\n# synthetic first install\n";
function git(...args: string[]) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}
function put(file: string, text: string) {
  writeFileSync(join(root, file), text);
}
function bootstrap() {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  return spawnSync(pkg.scripts.bootstrap, {
    shell: true,
    cwd: root,
    encoding: 'utf8',
    timeout: 30_000,
  });
}
function count() {
  return Number(git('rev-list', '--count', 'HEAD'));
}
function expectUncommitted(before = 1) {
  expect(count()).toBe(before);
  expect(readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8')).toBe(lockText);
}

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'ape-bootstrap-lock-'));
  root = join(folder, 'demo');
  config = join(folder, 'gitconfig');
  writeFileSync(config, '[user]\nname = Product Founder\nemail = founder@example.test\n');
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
    'GIT_INDEX_FILE',
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_COMMON_DIR',
  ])
    vi.stubEnv(key, undefined);
  vi.stubEnv('APE_LOCALE', 'en');
  vi.stubEnv('BOOTSTRAP_FAIL', '');
  vi.stubEnv('BOOTSTRAP_DURING', '');
  vi.spyOn(process, 'cwd').mockReturnValue(folder);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  await create('demo', { json: true }, undefined, async () => true);
  expect(process.exitCode ?? 0).toBe(0);
  const tools = join(folder, 'tools');
  mkdirSync(tools);
  // All install/service/setup calls go to this synthetic runner; no packages or services run.
  const runner = join(tools, 'pnpm.cjs');
  writeFileSync(
    runner,
    `
const fs = require('node:fs');
const cp = require('node:child_process');
const args = process.argv.slice(2).join(' ');
fs.appendFileSync(${JSON.stringify(join(folder, 'calls'))}, args + '\\n');
if (args === process.env.BOOTSTRAP_FAIL) process.exit(19);
if (args === 'install' && process.env.BOOTSTRAP_DURING !== 'no-lock')
  fs.writeFileSync('pnpm-lock.yaml', ${JSON.stringify(lockText)});
if (args === 'ape seed' && process.env.BOOTSTRAP_DURING === 'branch')
  cp.execFileSync('git', ['checkout', '-qb', 'work']);
if (args === 'ape seed' && process.env.BOOTSTRAP_DURING === 'commit')
  cp.execFileSync('git', ['commit', '--allow-empty', '-qm', 'custom history']);
`,
  );
  writeFileSync(join(tools, 'pnpm.cmd'), `@"${process.execPath}" "${runner}" %*\r\n`);
  writeFileSync(join(tools, 'pnpm'), `#!/bin/sh\n"${process.execPath}" "${runner}" "$@"\n`);
  chmodSync(join(tools, 'pnpm'), 0o755);
  vi.stubEnv('PATH', `${tools}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH}`);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = 0;
  rmSync(folder, { recursive: true, force: true });
});

describe('the generated product first bootstrap', () => {
  it('passes the generated product’s own Biome check, including formatting', () => {
    const biome = createRequire(import.meta.url).resolve('@biomejs/biome/bin/biome', {
      paths: [repo],
    });
    const result = spawnSync(process.execPath, [biome, 'check', '.'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(result.status, `${result.stdout}${result.stderr}`).toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain('noUndeclaredEnvVars');
  });

  it.each([
    ['en', 'staged'],
    ['en', 'unstaged'],
    ['es', 'staged'],
    ['es', 'unstaged'],
  ])('refuses a hook widening the lockfile commit (%s, %s notes)', (locale, state) => {
    vi.stubEnv('APE_LOCALE', locale);
    put('notes.txt', 'original notes\n');
    git('add', '--', 'notes.txt');
    git('commit', '--amend', '--no-edit', '-q');
    // Different sizes keep Git from mistaking same-tick edits for unchanged notes.
    if (state === 'staged') {
      put('notes.txt', 'staged notes, edited\n');
      git('add', '--', 'notes.txt');
    }
    put('notes.txt', 'unstaged notes, edited later\n');
    put('other.txt', 'untracked work\n');
    // Only the generated fixture's hook: it succeeds after adding an unrelated path.
    put('.githooks/pre-commit', '#!/bin/sh\ngit add -- notes.txt\n');
    chmodSync(join(root, '.githooks/pre-commit'), 0o755);
    const head = git('rev-parse', 'HEAD');
    const staged = git('diff', '--cached', '--binary');
    const unstaged = git('diff', '--binary');
    // Index bytes include stat-cache noise; compare staged paths, modes, blobs and stages.
    // The former 119 -> 120 entry increase came from the same-size notes fixture race.
    const index = git('ls-files', '--stage');
    const notes = readFileSync(join(root, 'notes.txt'));
    const other = readFileSync(join(root, 'other.txt'));
    expect(
      git('diff', '--name-only', '--', 'notes.txt').split('\n'),
      'Fixture must expose modified notes.txt before bootstrap',
    ).toContain('notes.txt');
    const result = bootstrap();
    expect(result.status, result.stderr).toBe(0);
    expect(git('ls-files', '--stage')).toBe(index);
    expectUncommitted();
    expect(git('rev-parse', 'HEAD')).toBe(head);
    expect(git('diff', '--cached', '--binary')).toBe(staged);
    expect(git('diff', '--binary')).toBe(unstaged);
    expect(readFileSync(join(root, 'notes.txt'))).toEqual(notes);
    expect(readFileSync(join(root, 'other.txt'))).toEqual(other);
    expect(git('status', '--porcelain')).toContain('?? pnpm-lock.yaml');
    expect(result.stderr).toContain(
      locale === 'en' ? 'a Git hook added other files' : 'un hook de Git añadió otros archivos',
    );
    expect(result.stderr).toContain('git commit --only');
    expect(result.stdout).not.toContain(
      locale === 'en' ? 'Saved the first bootstrap lockfile.' : 'Se guardó el archivo',
    );
  });

  it.each(['en', 'es'])(
    'saves only its new root lockfile with the person’s identity and hooks (%s)',
    (locale) => {
      vi.stubEnv('APE_LOCALE', locale);
      put('notes.txt', 'staged version\n');
      git('add', '--', 'notes.txt');
      put('notes.txt', 'unstaged version\n');
      put('other.txt', 'untracked work\n');
      const index = git('ls-files', '--stage');
      const diff = git('diff', '--binary');
      const result = bootstrap();
      expect(result.status, result.stderr).toBe(0);
      expect(count()).toBe(2);
      expect(git('diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe(
        'pnpm-lock.yaml',
      );
      expect(git('show', 'HEAD:pnpm-lock.yaml')).toBe(lockText.trim());
      expect(git('log', '-1', '--format=%an|%ae|%cn|%ce')).toBe(
        'Product Founder|founder@example.test|Product Founder|founder@example.test',
      );
      expect(
        git('ls-files', '--stage')
          .split('\n')
          .filter((line) => !line.endsWith('\tpnpm-lock.yaml'))
          .join('\n'),
      ).toBe(index);
      expect(git('diff', '--binary')).toBe(diff);
      expect(readFileSync(join(root, 'other.txt'), 'utf8')).toBe('untracked work\n');
      expect(result.stdout).toContain(
        locale === 'en' ? 'Saved the first bootstrap lockfile.' : 'Se guardó el archivo',
      );
      const calls = readFileSync(join(folder, 'calls'), 'utf8').trim().split('\n');
      expect(calls).toEqual([
        'install',
        'services:up',
        'ape migrate',
        'ape seed',
        'exec biome check --staged --no-errors-on-unmatched',
      ]);
      expect(git('config', '--local', '--get-regexp', '^core.hooksPath$')).toBe(
        'core.hookspath .githooks',
      );
      expect(git('status', '--porcelain')).not.toContain('pnpm-lock.yaml');
    },
  );

  it.each([
    'tracked',
    'untracked',
    'ignored',
    'custom',
    'old',
    'wrong branch',
    'detached',
    'modified wrapper',
    'modified package',
  ])('never saves a lockfile for an ineligible product: %s', (kind) => {
    if (kind === 'tracked') {
      put('pnpm-lock.yaml', 'previous lock\n');
      git('add', '--', 'pnpm-lock.yaml');
      git('commit', '-qm', 'existing lock');
    }
    if (kind === 'untracked') put('pnpm-lock.yaml', 'previous lock\n');
    if (kind === 'ignored') {
      put('.gitignore', `${readFileSync(join(root, '.gitignore'), 'utf8')}\npnpm-lock.yaml\n`);
    }
    if (kind === 'custom') git('commit', '--amend', '-qm', 'my existing product');
    if (kind === 'old') git('commit', '--allow-empty', '-qm', 'old product work');
    if (kind === 'wrong branch') git('checkout', '-qb', 'work');
    if (kind === 'detached') git('checkout', '--detach', '-q');
    if (kind === 'modified wrapper')
      put(
        'scripts/bootstrap-lock.words.mjs',
        `${readFileSync(join(root, 'scripts/bootstrap-lock.words.mjs'), 'utf8')}\n// custom\n`,
      );
    if (kind === 'modified package')
      put('package.json', `${readFileSync(join(root, 'package.json'), 'utf8')}\n`);
    const before = count();
    const result = bootstrap();
    expect(result.status, result.stderr).toBe(0);
    expectUncommitted(before);
    expect(result.stdout).not.toContain('Saved the first bootstrap lockfile.');
  });

  it('leaves later lock updates to the person’s ordinary save', () => {
    expect(bootstrap().status).toBe(0);
    expect(count()).toBe(2);
    put('pnpm-lock.yaml', 'later edits\n');
    const result = bootstrap();
    expect(result.status).toBe(0);
    expectUncommitted(2);
    expect(result.stdout).not.toContain('Saved the first bootstrap lockfile.');
  });

  it('does not recreate a previously tracked lockfile with a staged deletion', () => {
    put('pnpm-lock.yaml', 'previous lock\n');
    git('add', '--', 'pnpm-lock.yaml');
    git('commit', '--amend', '--no-edit', '-q');
    git('rm', '--', 'pnpm-lock.yaml');
    expect(bootstrap().status).toBe(0);
    expectUncommitted();
    expect(git('show', 'HEAD:pnpm-lock.yaml')).toBe('previous lock');
    expect(git('diff', '--cached', '--name-status')).toBe('D\tpnpm-lock.yaml');
  });

  it('does not claim a save if setup produced no lockfile', () => {
    vi.stubEnv('BOOTSTRAP_DURING', 'no-lock');
    const result = bootstrap();
    expect(result.status).toBe(0);
    expect(count()).toBe(1);
    expect(existsSync(join(root, 'pnpm-lock.yaml'))).toBe(false);
    expect(result.stdout).not.toContain('Saved the first bootstrap lockfile.');
  });

  it('gives manual guidance when create also had no identity and no first commit', () => {
    git('update-ref', '-d', 'refs/heads/main');
    writeFileSync(config, '');
    const result = bootstrap();
    expect(result.status).toBe(0);
    expect(spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root }).status).not.toBe(0);
    expect(result.stderr).toContain('Git needs your identity');
    expect(result.stderr).toContain('git commit --only');
    expect(readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8')).toBe(lockText);
    expect(result.stdout).not.toContain('Saved the first bootstrap lockfile.');
  });

  it.each(['install', 'services:up', 'ape migrate', 'ape seed'])(
    'preserves a failed %s exit and does not finalize bootstrap',
    (step) => {
      vi.stubEnv('BOOTSTRAP_FAIL', step);
      const result = bootstrap();
      expect(result.status).toBe(19);
      expect(count()).toBe(1);
      expect(result.stdout).not.toContain('Saved the first bootstrap lockfile.');
      const calls = readFileSync(join(folder, 'calls'), 'utf8').trim().split('\n');
      expect(calls.at(-1)).toBe(step);
      if (step !== 'install') expectUncommitted();
      else expect(existsSync(join(root, 'pnpm-lock.yaml'))).toBe(false);
    },
  );

  it.each(['en', 'es'])('keeps the new lock and explains a missing identity (%s)', (locale) => {
    vi.stubEnv('APE_LOCALE', locale);
    writeFileSync(config, '');
    const result = bootstrap();
    expect(result.status).toBe(0);
    expectUncommitted();
    expect(result.stderr).toContain('git config user.name');
    expect(result.stderr).toContain('git commit --only');
    expect(result.stderr).toContain(
      locale === 'en' ? 'Git needs your identity' : 'Git necesita tu identidad',
    );
    expect(result.stdout).not.toContain('Saved the first bootstrap lockfile.');
    expect(git('status', '--porcelain')).toContain('?? pnpm-lock.yaml');
  });

  it.each(['pre-commit', 'commit-msg'])(
    'honors a refusing %s hook, keeping unrelated staging intact',
    (hook) => {
      put('notes.txt', 'staged version\n');
      git('add', '--', 'notes.txt');
      put('notes.txt', 'unstaged version\n');
      const index = git('ls-files', '--stage');
      // This is only the generated test fixture's hook, never a repository hook.
      put(`.githooks/${hook}`, '#!/bin/sh\necho attempted >> .git/hook-attempts\nexit 1\n');
      chmodSync(join(root, '.githooks', hook), 0o755);
      const diff = git('diff', '--binary');
      const result = bootstrap();
      expect(result.status).toBe(0);
      expectUncommitted();
      expect(readFileSync(join(root, '.git/hook-attempts'), 'utf8').trim()).toBe('attempted');
      expect(result.stderr).toContain('Git did not save the lockfile');
      expect(result.stderr).toContain('git commit --only');
      expect(result.stdout).not.toContain('Saved the first bootstrap lockfile.');
      expect(
        git('ls-files', '--stage')
          .split('\n')
          .filter((line) => !line.endsWith('\tpnpm-lock.yaml'))
          .join('\n'),
      ).toBe(index);
      expect(git('diff', '--binary')).toBe(diff);
    },
  );

  it.each(['branch', 'commit'])('rechecks %s after setup before committing', (kind) => {
    vi.stubEnv('BOOTSTRAP_DURING', kind);
    const result = bootstrap();
    expect(result.status).toBe(0);
    expectUncommitted(kind === 'commit' ? 2 : 1);
    expect(result.stdout).not.toContain('Saved the first bootstrap lockfile.');
  });
});
