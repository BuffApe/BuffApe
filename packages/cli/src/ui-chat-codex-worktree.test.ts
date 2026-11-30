import type * as childProcess from 'node:child_process';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { hostGitSync } from './commands/safe-git.ts';
import { agentStart } from './commands/ui/chat/process.ts';
import { buildArgs, buildEnv } from './commands/ui/chat/prompt.ts';
import { worktreeEnvironment } from './commands/ui/worktree-environment.ts';
import { initFixtureGit } from './test/fixture-git.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof childProcess>()),
  spawn: vi.fn(),
}));

const scratch = resolve('.ape');
let fixture: string;
let root: string;
let tree: string;
let sibling: string;
let globalConfig: string;

function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv): string {
  return execFileSync('git', ['--no-optional-locks', ...args], {
    cwd,
    encoding: 'utf8',
    env,
    stdio: 'pipe',
    windowsHide: true,
  }).trim();
}

beforeAll(() => {
  mkdirSync(scratch, { recursive: true });
  fixture = mkdtempSync(join(scratch, 'codex git '));
  root = join(fixture, 'product');
  mkdirSync(root);
  initFixtureGit(root);
  git(root, ['config', '--local', 'commit.gpgSign', 'false']);
  git(root, ['config', '--local', 'core.hooksPath', '.no-hooks']);
  tree = join(root, '.ape', 'worktrees', 'C-001');
  sibling = join(root, '.ape', 'worktrees', 'C-002');
  git(root, ['worktree', 'add', '-q', '-b', 'change/C-001-test', tree]);
  git(root, ['worktree', 'add', '-q', '-b', 'change/C-002-test', sibling]);
  writeFileSync(join(tree, '.env.example'), 'FIXTURE_SETTING=example\n');
  git(tree, ['add', '--', '.env.example']);
  writeFileSync(join(tree, '.env'), 'PRIVATE_SETTING=secret\n');
  globalConfig = join(root, 'fixture.gitconfig');
  writeFileSync(globalConfig, '[safe]\n  directory = *\n');
});

afterAll(() => {
  if (fixture?.startsWith(join(scratch, 'codex git ')))
    rmSync(fixture, { recursive: true, force: true, maxRetries: 3 });
});
afterEach(() => vi.unstubAllEnvs());

const options = () => ({ work: 'coding' as const, folder: tree, root, change: 'C-001' });
const externalOwner = () => ({
  GIT_CONFIG_GLOBAL: globalConfig,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TEST_ASSUME_DIFFERENT_OWNER: '1',
});

it('trusts just the exact linked worktree in Codex and in real Git, including for a commit', () => {
  const path = realpathSync.native(tree).replaceAll('\\', '/');
  const scoped = buildEnv('codex', options());
  expect(scoped).toEqual({
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'safe.directory',
    GIT_CONFIG_VALUE_0: '',
    GIT_CONFIG_KEY_1: 'safe.directory',
    GIT_CONFIG_VALUE_1: path,
    GIT_CONFIG_PARAMETERS: '',
    GIT_TERMINAL_PROMPT: '0',
  });
  for (const session of [undefined, 'fixture-session']) {
    const args = buildArgs('codex', { ...options(), session });
    const shell = args.find((arg) => arg.startsWith('shell_environment_policy.set='));
    expect(shell).toContain(`GIT_CONFIG_VALUE_1=${JSON.stringify(path)}`);
    expect(shell?.match(/safe\.directory/g)).toHaveLength(2);
    expect(shell).not.toContain('*');
    expect(args).not.toContain('--sandbox');
  }
  for (const input of [
    { ...options(), folder: root },
    { ...options(), work: 'design' as const },
  ]) {
    expect(buildEnv('codex', input)).toBeUndefined();
    expect(buildArgs('codex', input).join()).not.toContain('safe.directory');
  }
  expect(buildEnv('claude', options())).toBeUndefined();
  const redirected = join(root, '.ape', 'worktrees', 'C-003');
  symlinkSync(sibling, redirected, 'junction');
  expect(buildEnv('codex', { ...options(), folder: redirected })).toBeUndefined();

  // Use Git's own ownership test switch and start with a wildcard in an isolated fixture config.
  const base = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)),
  );
  const env = { ...base, ...externalOwner(), ...scoped };
  expect(git(tree, ['rev-parse', '--show-toplevel'], env)).toBe(path);
  expect(() => git(root, ['status', '--short'], env)).toThrow(/dubious ownership/);
  expect(() => git(sibling, ['status', '--short'], env)).toThrow(/dubious ownership/);
  writeFileSync(join(tree, 'changed.txt'), 'fixture');
  git(tree, ['add', '--', 'changed.txt'], env);
  git(tree, ['commit', '-m', 'Fixture change'], env);
  expect(git(tree, ['log', '-1', '--format=%s'], env)).toBe('Fixture change');
});

it('launches the Codex process with scoped trust and removes inherited Git overrides', () => {
  const bin = join(fixture, 'bin');
  mkdirSync(bin);
  const executable = join(bin, process.platform === 'win32' ? 'codex.exe' : 'codex');
  writeFileSync(executable, 'fixture', { mode: 0o755 });
  const start = agentStart(root, {
    PATH: bin,
    SystemRoot: process.env.SystemRoot,
    GIT_DIR: 'untrusted',
    Git_Config_Parameters: 'untrusted',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'safe.directory',
    GIT_CONFIG_VALUE_0: '*',
  });
  const env = buildEnv('codex', options());
  const args = buildArgs('codex', options());
  start({ program: 'pnpm', args: ['exec', 'codex', ...args], json: true, env }, tree);
  const spawned = vi.mocked(spawn).mock.calls.at(-1);
  expect(spawned).toEqual([
    realpathSync.native(executable),
    args,
    expect.objectContaining({ cwd: tree, env: expect.objectContaining(env ?? {}) }),
  ]);
  const settings = (spawned?.[2] as childProcess.SpawnOptions | undefined)?.env;
  expect(
    Object.fromEntries(Object.entries(settings ?? {}).filter(([key]) => /^GIT_/i.test(key))),
  ).toEqual(env);
});

it('Ape passes only scoped trust to the Git command that reads the tracked example', () => {
  const env = buildEnv('codex', options()) ?? {};
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.stubEnv('GIT_DIR', join(root, 'untrusted'));

  const args = ['show', ':./.env.example'];
  const scopes = { env: { ...externalOwner(), GIT_CONFIG_GLOBAL: join(root, 'no-config') } };
  expect(hostGitSync(tree, args, scopes)).toBe('FIXTURE_SETTING=example\n');
  expect(() => hostGitSync(sibling, ['rev-parse', 'HEAD'], scopes)).toThrow(/dubious ownership/);
  expect(
    worktreeEnvironment(tree, { ...env, PRIVATE_SETTING: 'secret', GIT_DIR: 'untrusted' }),
  ).toEqual({
    values: { FIXTURE_SETTING: 'example' },
    source: env,
  });
  expect(worktreeEnvironment(sibling, env).source).toEqual({});
  vi.stubEnv('GIT_CONFIG_VALUE_1', '*');
  expect(() => hostGitSync(tree, args, scopes)).toThrow(/dubious ownership/);
});
