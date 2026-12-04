// No secret leaves a fresh turn (S3d): an answer that quotes a value from the product's secret files
// is dropped for the selector, the critique and the approver, with the file named and the value
// nowhere: not in the report, the critique, the store or the console. Fake agents only.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentsFile } from '@buffcore/contracts/workbench';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runApprover, runCritic } from './commands/prototype/approver.ts';
import type { Run } from './commands/prototype/scene.ts';
import { runSelector } from './commands/prototype/selector.ts';
import { selectForRun } from './commands/prototype/selector-run.ts';
import type { SnapshotOptions } from './commands/prototype/snapshot.ts';
import { FreshLooks } from './commands/ui/chat/fresh.ts';
import { runFresh } from './commands/ui/chat/fresh-launch.ts';
import { leakedSecret, valuesOf } from './commands/ui/chat/fresh-secrets.ts';
import { answer, CRITIQUE, fakeAgent } from './test/fresh-fixture.ts';

/** The real home, read before any stub: no test here may scan it. */
const REAL_HOME = homedir();
const TOKEN = 'fixture-token-0123456789abcdef';
let root: string;
const logs: string[] = [];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'fresh-secrets-'));
  // An empty home of the test's own: the scan never reaches the person's secret folders.
  mkdirSync(join(root, 'empty-home'));
  vi.stubEnv('HOME', join(root, 'empty-home'));
  vi.stubEnv('USERPROFILE', join(root, 'empty-home'));
  writeFileSync(join(root, '.env'), `# fixture\nSHORT=abc\nAPI_TOKEN="${TOKEN}"\n`);
  writeFileSync(join(root, '.env.example'), 'API_TOKEN=placeholder-value-here\n');
  logs.length = 0;
  for (const level of ['log', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...args) => {
      logs.push(args.join(' '));
    });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** Every file under the product, read whole: the value must be in none but `.env`. */
function everywhere(dir = root): string {
  return readdirSync(dir, { withFileTypes: true })
    .map((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return everywhere(path);
      return entry.name === '.env' ? '' : readFileSync(path, 'utf8');
    })
    .join('\n');
}
const settings = { default: 'codex', work: {} } as unknown as AgentsFile;

it('names the secret file an answer quotes, never an example, a short value or a clean answer', () => {
  expect(leakedSecret(root, `Look: ${TOKEN}.`)).toBe('.env');
  expect(leakedSecret(root, 'placeholder-value-here and abc')).toBeUndefined();
  expect(leakedSecret(root, CRITIQUE)).toBeUndefined();
});

it('drops a selector answer that quotes a secret: the floor alone, the file named, the value nowhere', async () => {
  const { start, launches } = fakeAgent();
  const input = { base: 'a', diff: '', scenes: [], floor: ['n.light.en'], looks: [], misses: [] };
  const done = runSelector(root, input, { start, settings, env: {}, stop: vi.fn() });
  await vi.waitFor(() => expect(launches).toHaveLength(1));
  await answer(launches[0], JSON.stringify({ picks: [{ scene: 'x', reason: TOKEN }] }));
  const record = await done;
  expect(record).toMatchObject({ skipped: 'secret', file: '.env', picks: [] });
  const run = { looks: [], locales: [], matrix: 'floor', commit: 'abc1234' } as unknown as Run;
  const options = {
    scenes: { scenes: [] },
    dir: root,
    commit: 'abc1234',
    selector: async () => record,
  };
  await selectForRun(options as unknown as SnapshotOptions, run);
  expect(logs.join('\n')).toContain('.env');
  expect(`${JSON.stringify(record)}${JSON.stringify(run)}${logs.join('\n')}`).not.toContain(TOKEN);
});

it('drops an approver or critic answer that quotes a secret, leaving the version to a person', async () => {
  const { start, launches } = fakeAgent();
  const input = { change: 'C-001', version: 2, report: 'r', diff: '', critique: '' };
  const approved = runApprover(input, { root, start, settings, env: {} });
  await vi.waitFor(() => expect(launches).toHaveLength(1));
  await answer(launches[0], JSON.stringify({ decision: 'approve', reason: TOKEN }));
  expect(await approved).toEqual({ state: 'secret', agent: 'codex', file: '.env' });
  const critiqued = runCritic('prototype/snapshots/abc1234', { root, start, settings, env: {} });
  await vi.waitFor(() => expect(launches).toHaveLength(2));
  await answer(launches[1], `${CRITIQUE}\n${TOKEN}`);
  expect(await critiqued).toEqual({ state: 'secret', agent: 'codex', file: '.env' });
  expect(everywhere()).not.toContain(TOKEN);
});

it('writes no studio critique from an answer that quotes a secret, and says which file', async () => {
  mkdirSync(join(root, 'plan'));
  writeFileSync(join(root, 'plan/agents.md'), '---\ndefault: codex\nwork: {}\n---\n');
  const { start, launches } = fakeAgent();
  const fresh = new FreshLooks(root, start, vi.fn());
  expect(fresh.afterSnapshot({ checkout: root }, 'prototype/snapshots/abc1234')).toBe(true);
  await answer(launches[0], `${CRITIQUE}\n${TOKEN}`);
  expect(fresh.read('prototype').critique).toMatchObject({ state: 'failed', agent: 'codex' });
  expect(readdirSync(root)).not.toContain('design');
  expect(logs.join('\n')).toContain('.env');
  expect(`${everywhere()}${logs.join('\n')}`).not.toContain(TOKEN);
});

it('refuses a critique in a linked worktree that quotes the main checkout’s .env', async () => {
  const main = join(root, 'main');
  const tree = join(root, 'tree');
  mkdirSync(join(main, '.git', 'worktrees', 'tree'), { recursive: true });
  mkdirSync(tree);
  writeFileSync(join(main, '.git', 'worktrees', 'tree', 'commondir'), '../..\n');
  writeFileSync(join(tree, '.git'), `gitdir: ${join(main, '.git', 'worktrees', 'tree')}\n`);
  writeFileSync(join(main, '.env'), 'MAIN_SECRET=main-only-value-42xyz\n');
  const { start, launches } = fakeAgent();
  const critiqued = runCritic('prototype/snapshots/abc1234', {
    root: tree,
    start,
    settings,
    env: {},
  });
  await vi.waitFor(() => expect(launches).toHaveLength(1));
  await answer(launches[0], `${CRITIQUE}\nmain-only-value-42xyz`);
  expect(await critiqued).toMatchObject({ state: 'secret', file: '../main/.env' });
});

it('refuses a value from the home’s secret folders, named from the home', () => {
  const home = join(root, 'home');
  mkdirSync(join(home, 'secrets'), { recursive: true });
  writeFileSync(join(home, 'secrets', 'id_fixture'), 'AAAAfixture-key-material-0123\n');
  expect(leakedSecret(join(root), 'x AAAAfixture-key-material-0123 y', home)).toBe(
    '~/secrets/id_fixture',
  );
  expect(leakedSecret(join(root), 'nothing here', home)).toBeUndefined();
});

it('compares real values only: no plain words, plain URLs, comments or short values', () => {
  const env = [
    'NODE_ENV=development',
    'SITE=http://localhost:3000',
    'DATABASE_URL=postgres://app:pw-0123456789@db/app',
    'TOKEN=abcd1234efgh # the staging token',
    'PIN=1234567',
  ].join('\n');
  expect(valuesOf(env, '.env')).toEqual(['postgres://app:pw-0123456789@db/app', 'abcd1234efgh']);
  const json = JSON.stringify({
    name: 'fixture-acct',
    key: 'k-0123456789',
    nested: ['s3cr3t-value'],
  });
  expect(valuesOf(json, 'service.json')).toEqual(['k-0123456789', 's3cr3t-value']);
  expect(valuesOf(json, 'service.json')).not.toContain(json);
});

it('never scans the real home during these tests', () => {
  expect(homedir()).not.toBe(REAL_HOME);
});

it('scans the home the launch names, not the process’s own', async () => {
  const person = join(root, 'person');
  mkdirSync(join(person, '.aws'), { recursive: true });
  writeFileSync(
    join(person, '.aws', 'credentials'),
    'aws_secret_access_key = Fixture0123456789Key',
  );
  const { start, launches } = fakeAgent();
  const run = runFresh(start, { folder: root, prompt: 'x', home: person });
  await answer(launches[0], 'It reads Fixture0123456789Key.');
  expect(await run.result).toMatchObject({ secret: '~/.aws/credentials' });
});

it('skips only plain URLs and short plain words under ordinary keys', () => {
  const env = [
    'SLACK_WEBHOOK=https://hooks.slack.com/services/T000/B000/fixturehook',
    'TELEGRAM=https://api.telegram.org/bot123456:fixturebot/sendMessage',
    'CALLBACK=https://app.example.com/cb#access_token=fixturetoken',
    'LOCAL=http://127.0.0.1:4100',
    'SITE=https://example.com/',
    'NODE_ENV=development',
    'SESSION_SECRET=correcthorse',
    'MODE=averyveryverylongword',
  ].join('\n');
  expect(valuesOf(env, '.env')).toEqual([
    'https://hooks.slack.com/services/T000/B000/fixturehook',
    'https://api.telegram.org/bot123456:fixturebot/sendMessage',
    'https://app.example.com/cb#access_token=fixturetoken',
    'correcthorse',
    'averyveryverylongword',
  ]);
});

it('compares the home’s sign-in files and CODEX_HOME/auth.json, not caches', () => {
  const home = join(root, 'home');
  mkdirSync(join(home, '.aws', 'cache'), { recursive: true });
  writeFileSync(join(home, '.pypirc'), '[pypi]\npassword = pypi-fixture-0123456\n');
  writeFileSync(join(home, '.aws', 'cache', 'entry'), 'cached-fixture-0123456\n');
  const codex = join(root, 'codex-home');
  mkdirSync(codex);
  writeFileSync(
    join(codex, 'auth.json'),
    JSON.stringify({ tokens: { access: 'cx-fixture-0123456' } }),
  );
  vi.stubEnv('CODEX_HOME', codex);
  expect(leakedSecret(root, 'pypi-fixture-0123456', home)).toBe('~/.pypirc');
  expect(leakedSecret(root, 'cx-fixture-0123456', home)).toBe('codex-home/auth.json');
  expect(leakedSecret(root, 'cached-fixture-0123456', home)).toBeUndefined();
});

it('keeps the shallowest secret files when a place holds more than the cap', () => {
  const deep = join(root, 'a', 'b');
  mkdirSync(deep, { recursive: true });
  for (let index = 0; index < 401; index += 1)
    writeFileSync(join(deep, `f${index}.pem`), `deep-fixture-${index}-0000\n`);
  writeFileSync(join(root, 'z.pem'), 'shallow-fixture-0123456\n');
  expect(leakedSecret(root, 'shallow-fixture-0123456', join(root, 'empty-home'))).toBe('z.pem');
});
