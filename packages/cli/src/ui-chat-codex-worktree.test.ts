import type * as childProcess from 'node:child_process';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { safeGit } from './commands/git-safety.ts';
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

// Ape's Git carries the person's own safe.directory from their system and global config
// (git-safety.ts); a hosted runner's /etc/gitconfig holds `safe.directory = *`. These checks run
// with that wildcard in both, so they hold whatever the machine trusts.
const owner = { GIT_TEST_ASSUME_DIFFERENT_OWNER: '1' };
const scopedTurn = () => {
  for (const [key, value] of Object.entries(buildEnv('codex', options()) ?? {}))
    vi.stubEnv(key, value);
};
/** `safeGit`'s call, run; the owner switch comes in as a caller's setting. */
const runSafeGit = (cwd: string, args: string[]) => {
  const call = safeGit(cwd, args, owner);
  return execFileSync(call.file, call.args, { ...call.options, encoding: 'utf8', stdio: 'pipe' });
};
const head = ['rev-parse', '--abbrev-ref', 'HEAD'];

const machineTrustsAll = () => {
  vi.stubEnv('GIT_CONFIG_SYSTEM', globalConfig);
  vi.stubEnv('GIT_CONFIG_GLOBAL', globalConfig);
};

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
  machineTrustsAll();

  const args = ['show', ':./.env.example'];
  // Ape's git sets its own system and global config; of these, only Git's owner switch reaches it.
  const scopes = { env: owner };
  expect(hostGitSync(tree, args, scopes)).toBe('FIXTURE_SETTING=example\n');
  expect(() => hostGitSync(sibling, ['rev-parse', 'HEAD'], scopes)).toThrow(/dubious ownership/);
  expect(() => hostGitSync(root, ['rev-parse', 'HEAD'], scopes)).toThrow(/dubious ownership/);
  expect(
    worktreeEnvironment(tree, { ...env, PRIVATE_SETTING: 'secret', GIT_DIR: 'untrusted' }),
  ).toEqual({
    values: { FIXTURE_SETTING: 'example' },
    source: env,
  });
  expect(worktreeEnvironment(sibling, env).source).toEqual({});
  vi.stubEnv('GIT_CONFIG_PARAMETERS', "'safe.directory'='*'");
  expect(() => hostGitSync(tree, args, scopes)).toThrow(/dubious ownership/);
  vi.stubEnv('GIT_CONFIG_PARAMETERS', '');
  vi.stubEnv('GIT_CONFIG_VALUE_1', '*');
  expect(() => hostGitSync(tree, args, scopes)).toThrow(/dubious ownership/);
});

it("outside a scoped turn, Ape's Git keeps the person's own safe.directory", () => {
  for (const key of ['COUNT', 'KEY_0', 'VALUE_0', 'KEY_1', 'VALUE_1', 'PARAMETERS'])
    vi.stubEnv(`GIT_CONFIG_${key}`, undefined);
  const scopes = { env: owner };
  const empty = join(root, 'empty.gitconfig');
  writeFileSync(empty, '');
  for (const [system, global] of [
    [globalConfig, empty],
    [empty, globalConfig],
  ]) {
    vi.stubEnv('GIT_CONFIG_SYSTEM', system);
    vi.stubEnv('GIT_CONFIG_GLOBAL', global);
    expect(hostGitSync(sibling, ['rev-parse', 'HEAD'], scopes)).toMatch(/^[0-9a-f]{40}\s*$/);
  }
  vi.stubEnv('GIT_CONFIG_SYSTEM', empty);
  vi.stubEnv('GIT_CONFIG_GLOBAL', empty);
  expect(() => hostGitSync(sibling, ['rev-parse', 'HEAD'], scopes)).toThrow(/dubious ownership/);
});

it("every Ape git entry gives a scoped turn's worktree its exact trust and nothing more", () => {
  scopedTurn();
  machineTrustsAll();
  expect(runSafeGit(tree, head).trim()).toBe('change/C-001-test');
  expect(() => runSafeGit(sibling, head)).toThrow(/dubious ownership/);
  expect(() => runSafeGit(root, head)).toThrow(/dubious ownership/);
});

it("a caller's own Git settings never skip a scoped turn's start over, and keep their order", () => {
  scopedTurn();
  machineTrustsAll();
  const own = {
    GIT_CONFIG_COUNT: '3',
    ...{ GIT_CONFIG_KEY_0: 'fixture.first', GIT_CONFIG_VALUE_0: 'one' },
    ...{ GIT_CONFIG_KEY_1: 'core.quotepath', GIT_CONFIG_VALUE_1: 'false' },
    ...{ GIT_CONFIG_KEY_2: 'fixture.last', GIT_CONFIG_VALUE_2: 'three' },
  };
  const scopes = { env: { ...owner, ...own } };
  expect(() => hostGitSync(sibling, head, scopes)).toThrow(/dubious ownership/);
  expect(() => hostGitSync(root, head, scopes)).toThrow(/dubious ownership/);
  // A caller's own count replaces the worktree's exact trust (it comes after it), so the worktree
  // is refused too: it fails closed. No caller of Ape's passes one.
  expect(() => hostGitSync(tree, head, scopes)).toThrow(/dubious ownership/);
  const { env } = safeGit(sibling, head, scopes.env).options;
  const listed = execFileSync('git', ['config', '--list', '--show-scope'], {
    cwd: fixture,
    env: { ...env, GIT_CEILING_DIRECTORIES: fixture },
    encoding: 'utf8',
  });
  expect(listed.split('\n').filter((line) => line.startsWith('command\t'))).toEqual([
    'command\tsafe.directory=',
    'command\tfixture.first=one',
    'command\tcore.quotepath=false',
    'command\tfixture.last=three',
  ]);
  // A count of 0 holds no entries, whatever its first one says: the start over still comes first.
  const none = { ...owner, GIT_CONFIG_COUNT: '0', GIT_CONFIG_KEY_0: 'safe.directory' };
  const empty = { env: { ...none, GIT_CONFIG_VALUE_0: '' } };
  expect(() => hostGitSync(sibling, head, empty)).toThrow(/dubious ownership/);
});

it('a scope carried only in GIT_CONFIG_PARAMETERS counts; a non-empty safe.directory does not', () => {
  machineTrustsAll();
  for (const key of ['COUNT', 'KEY_0', 'VALUE_0', 'KEY_1', 'VALUE_1'])
    vi.stubEnv(`GIT_CONFIG_${key}`, undefined);
  // Every form of git's reset: with an empty value, with none, and the old single-quoted one.
  for (const reset of [
    "'safe.directory'=''",
    "'safe.directory'=",
    "'safe.directory'",
    "'safe.directory='",
  ]) {
    vi.stubEnv('GIT_CONFIG_PARAMETERS', `'core.quotepath'='false' ${reset}`);
    expect(() => hostGitSync(sibling, head, { env: owner }), reset).toThrow(/dubious ownership/);
    expect(() => hostGitSync(root, head, { env: owner }), reset).toThrow(/dubious ownership/);
  }
  // The person's own command-line trust is not a scope: their carried safe.directory stays.
  for (const trust of ["'safe.directory'='/x'", "'safe.directory=/x'"]) {
    vi.stubEnv('GIT_CONFIG_PARAMETERS', trust);
    expect(hostGitSync(sibling, head, { env: owner }).trim(), trust).toBe('change/C-002-test');
  }
  vi.stubEnv('GIT_CONFIG_PARAMETERS', '');
  vi.stubEnv('GIT_CONFIG_COUNT', '1');
  vi.stubEnv('GIT_CONFIG_KEY_0', 'safe.directory');
  vi.stubEnv('GIT_CONFIG_VALUE_0', root);
  expect(hostGitSync(sibling, head, { env: owner }).trim()).toBe('change/C-002-test');
});
