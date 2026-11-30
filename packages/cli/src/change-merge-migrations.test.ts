import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { changeResult } from './commands/change.ts';
import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import { readRecord, updateRecord } from './commands/ui/autopilot-records.ts';
import { catchUpOne } from './commands/ui/catch-up.ts';
import { mergeHoldName } from './commands/ui/merge-hold.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { initFixtureGit } from './test/fixture-git.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
const roots: string[] = [];
const id = 'C-001';
const branch = 'change/C-001-address';
const plan = `---
id: C-001
title: Address
type: feature
milestone: First
touches: {}
doneWhen:
  - node -e "require('node:fs').writeFileSync('check-evidence.txt', '')"
---
Store an address.
`;
const native = (key: string) => `apps/api/src/modules/${key}`;
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['--no-optional-locks', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
  }).trim();

function put(root: string, path: string, content: string) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function commit(root: string) {
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'Fixture');
}

function migration(root: string, dir: string, name: string, folder = '') {
  put(
    root,
    `${dir}/migrations/${folder}${name}.ts`,
    `export default { name: '${name}', up: '', down: '' };`,
  );
}

function fixture(baseName?: string) {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-migration-clash-'));
  roots.push(root);
  initFixtureGit(root);
  git(root, 'config', 'core.hooksPath', '.no-hooks');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.autocrlf', 'false');
  put(root, '.gitignore', '.ape/\n');
  put(root, 'buffcore.config.ts', 'export default { agents: { protected: [] } };');
  put(root, 'plan/changes/C-001-address.md', plan);
  if (baseName) migration(root, native('contacts'), baseName);
  commit(root);
  const tree = join(root, '.ape', 'change');
  git(root, 'worktree', 'add', '-qb', branch, tree);
  const winner = join(root, '.ape', 'kind');
  git(root, 'worktree', 'add', '-qb', 'kind', winner);
  return { root, tree, winner };
}

type Fixture = ReturnType<typeof fixture>;
function publishKind({ root, winner }: Fixture) {
  commit(winner);
  git(root, 'merge', '--no-ff', '--no-edit', 'kind');
}

const load = async () => ({
  modules: [],
  screens: { app: [], admin: [] },
  services: { processes: [] },
});
const checkChange = (tree: string) => changeResult(id, { check: true, json: true }, load, tree);

beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const refusal = 'main already has contacts/0008-kind: renumber yours';
const state = ({ root, tree }: Fixture) => [
  git(root, 'reflog', 'show', 'refs/heads/main'),
  git(root, 'reflog', 'show', `refs/heads/${branch}`),
  git(root, 'worktree', 'list', '--porcelain'),
  git(root, 'count-objects', '-v'),
  git(root, 'status', '--porcelain'),
  git(tree, 'status', '--porcelain'),
];

it.each(['merge', 'catch-up', 'check'] as const)(
  'refuses %s before writing anything',
  async (door) => {
    const f = fixture();
    migration(f.tree, native('contacts'), '0008-address');
    commit(f.tree);
    migration(f.winner, native('contacts'), '0008-kind');
    publishKind(f);
    const before = state(f);
    const check = vi.fn(async () => true);
    const gitStep = vi.fn(defaultMergeTools.git);
    const tools = { ...defaultMergeTools, check, git: gitStep };
    if (door === 'check') {
      const inventory = vi.fn(load);
      expect(await changeResult(undefined, { check: true }, inventory, f.tree)).toEqual({
        ok: false,
        message: refusal,
      });
      expect(inventory).not.toHaveBeenCalled();
    } else {
      const run = door === 'merge' ? mergeOne : catchUpOne;
      expect(await run(f.root, id, tools)).toMatchObject({
        ok: false,
        reason: 'conflict',
        detail: refusal,
      });
      // The lock path is only queried when about to acquire the merge lock.
      expect(gitStep.mock.calls.map(([, args]) => args[0])).not.toContain('merge-tree');
      expect(gitStep.mock.calls.flatMap(([, args]) => args)).not.toContain('--git-common-dir');
      expect(check).not.toHaveBeenCalled();
    }
    expect(state(f)).toEqual(before);
    expect(existsSync(join(f.tree, 'check-evidence.txt'))).toBe(false);
  },
);

it('refuses a Studio merge before writing a merge record', async () => {
  const f = fixture();
  migration(f.tree, native('contacts'), '0008-address');
  commit(f.tree);
  migration(f.winner, native('contacts'), '0008-kind');
  publishKind(f);
  const route = mergeRoutes(f.root).find((entry) => entry.path === '/api/merge');
  if (!route) throw new Error('Missing merge route');
  expect(
    await route.handle({
      body: async () => ({ change: id }),
      req: { headers: {} } as IncomingMessage,
      params: {},
      hosted: false,
    }),
  ).toMatchObject({ status: 409, body: { ok: false, reason: 'conflict', detail: refusal } });
  expect(existsSync(join(f.root, '.git', 'ape-autopilot'))).toBe(false);
});

it('leaves a held automatic merge request intact when Studio refuses a migration clash', async () => {
  const f = fixture();
  migration(f.tree, native('contacts'), '0008-address');
  commit(f.tree);
  migration(f.winner, native('contacts'), '0008-kind');
  publishKind(f);
  expect(
    updateRecord(f.root, (record) => ({
      ...record,
      pending: [
        {
          change: id,
          head: git(f.tree, 'rev-parse', 'HEAD'),
          main: git(f.root, 'rev-parse', 'main'),
          askedAt: new Date().toISOString(),
          revision: 'pending',
          automatic: true,
        },
      ],
    })),
  ).toBe(true);
  put(f.root, `.git/${mergeHoldName}`, 'on\n');
  const before = readRecord(f.root);
  expect(before?.pending).toHaveLength(1);
  const route = mergeRoutes(f.root).find((entry) => entry.path === '/api/merge');
  if (!route) throw new Error('Missing merge route');
  expect(
    await route.handle({
      body: async () => ({ change: id }),
      req: { headers: {} } as IncomingMessage,
      params: {},
      hosted: false,
    }),
  ).toMatchObject({ status: 409, body: { ok: false, reason: 'conflict', detail: refusal } });
  expect(readRecord(f.root)).toEqual(before);
});

it('checks a registered migration in a subfolder against its owning module', async () => {
  const f = fixture();
  const dir = native('contacts');
  migration(f.tree, dir, '0008-address', 'region/');
  put(
    f.tree,
    `${dir}/migrations/index.ts`,
    "import address from './region/0008-address.ts';\nexport default [address];",
  );
  commit(f.tree);
  migration(f.winner, dir, '0008-kind');
  publishKind(f);
  expect(await checkChange(f.tree)).toEqual({ ok: false, message: refusal });
});

function shallowChange(candidate = false) {
  const f = fixture();
  if (candidate) migration(f.tree, native('contacts'), '0008-address');
  else put(f.tree, 'ordinary.txt', 'Ordinary change');
  commit(f.tree);
  migration(f.winner, native('contacts'), '0008-kind');
  publishKind(f);
  const checkout = join(f.root, '.ape', 'shallow');
  git(
    f.root,
    'clone',
    '-q',
    '--depth=1',
    '--no-single-branch',
    pathToFileURL(f.root).href,
    checkout,
  );
  git(checkout, 'switch', '-q', '--track', `origin/${branch}`);
  expect(git(checkout, 'rev-parse', '--is-shallow-repository')).toBe('true');
  expect(() => git(checkout, 'merge-base', 'main', 'HEAD')).toThrow();
  return checkout;
}

it('checks an ordinary change in a divergent depth-one clone', async () => {
  expect(await checkChange(shallowChange())).toMatchObject({ ok: true });
});

it('asks to deepen a depth-one clone when migration numbers could clash', async () => {
  const checkout = shallowChange(true);
  expect(await checkChange(checkout)).toEqual({
    ok: false,
    message: 'Deepen the Git history to check whether the migration numbers clash with main.',
  });
  vi.stubEnv('LC_ALL', 'es-ES');
  expect(await checkChange(checkout)).toEqual({
    ok: false,
    message:
      'Amplía el historial de Git para comprobar si los números de migración coinciden con los de main.',
  });
});

it.each([
  ['the same name', 'contacts', '0008-kind'],
  ['another module', 'people', '0008-address'],
  ['a gap', 'contacts', '0007-address'],
  ['a higher number', 'contacts', '0010-address'],
])('does not refuse %s', async (_case, key, name) => {
  const { root, tree, winner } = fixture();
  migration(tree, native(key), name);
  commit(tree);
  migration(winner, native('contacts'), '0008-kind');
  publishKind({ root, tree, winner });
  expect(await checkChange(tree)).toMatchObject({ ok: true });
  // The successful check's command writes evidence. Remove it before catching up.
  rmSync(join(tree, 'check-evidence.txt'));
  expect(await catchUpOne(root, id)).toMatchObject({ ok: true });
  expect(await mergeOne(root, id, { ...defaultMergeTools, check: async () => true })).toMatchObject(
    {
      ok: true,
    },
  );
});

it('only considers files absent from the merge base', async () => {
  const f = fixture('0008-address');
  put(f.tree, `${native('contacts')}/migrations/0008-address.ts`, 'export default {};');
  commit(f.tree);
  rmSync(join(f.winner, native('contacts'), 'migrations', '0008-address.ts'));
  migration(f.winner, native('contacts'), '0008-kind');
  publishKind(f);
  expect(await checkChange(f.tree)).toMatchObject({ ok: true });
});

it('compares an extension by its declared module key across differently named packages', async () => {
  const f = fixture();
  const add = (worktree: string, pkg: string, key: string, name: string) => {
    const dir = `packages/${pkg}/src`;
    put(worktree, `packages/${pkg}/package.json`, JSON.stringify({ name: `@fixture/${pkg}` }));
    put(worktree, `${dir}/server.ts`, `export default defineExtension({ key: '${key}' });`);
    migration(worktree, dir, name);
  };
  add(f.winner, 'phone-book', 'contacts', '0008-kind');
  publishKind(f);
  add(f.tree, 'address-book', 'directory', '0008-address');
  commit(f.tree);
  expect(await checkChange(f.tree)).toMatchObject({ ok: true });
  add(f.tree, 'address-book', 'contacts', '0008-address');
  commit(f.tree);
  vi.stubEnv('LC_ALL', 'es-ES');
  expect(await checkChange(f.tree)).toEqual({
    ok: false,
    message: 'main ya tiene contacts/0008-kind: cambia el número de tu migración',
  });
});
