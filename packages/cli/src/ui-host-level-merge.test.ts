import { chmodSync, existsSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { committedLevel } from './commands/agents-file.ts';
import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import type { HostMerge } from './commands/ui/merge-authority.ts';
import {
  createUiServer,
  listenLocal,
  Runner,
  Stack,
  studioRoutes,
  studioState,
} from './commands/ui/server.ts';
import { clearProducts, commit, git, product, put } from './test/autopilot-fixture.ts';

vi.mock('./commands/merge-check.ts', () => ({ mergeCheck: vi.fn(async () => true) }));

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((done) => server.close(() => done()))),
  );
  clearProducts();
  vi.unstubAllEnvs();
});

const agents = (level: string) => `---\ndefault: claude\nwork: {}\nlevel: ${level}\n---\n`;
async function fixture(host = true, merge?: HostMerge, nested = false) {
  const repo = product('review');
  const root = nested ? join(repo, 'product') : repo;
  if (nested) {
    put(root, 'buffcore.config.ts', 'export default {};\n');
    put(root, 'plan/agents.md', agents('review'));
    commit(repo);
  }
  const tree = join(repo, '.ape/worktrees/C-001');
  git(repo, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  const changeRoot = nested ? join(tree, 'product') : tree;
  const options = {
    product: 'Fixture',
    signIn: async () => ({
      viewer: {
        name: 'Person',
        email: 'person@example.test',
        role: 'owner' as const,
        rights: ['build' as const],
      },
    }),
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root),
    script: async () => '',
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    ...(host ? { level: { source: 'host' as const, where: 'Project console' } } : {}),
    ...(merge ? { merge } : {}),
  };
  const server = createUiServer({
    ...options,
    routes: studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
  });
  servers.push(server);
  const url = `http://127.0.0.1:${await listenLocal(server, 0)}`;
  const call = () =>
    fetch(`${url}/api/merge`, {
      method: 'POST',
      headers: { origin: url, 'content-type': 'application/json' },
      body: JSON.stringify({ change: 'C-001' }),
    });
  return { root, tree: changeRoot, call };
}

it.each(['en', 'es'])(
  '%s: refuses a level-changing person merge before local or delegated promotion',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    for (const delegated of [false, true]) {
      const merge = vi.fn<HostMerge>(async () => ({ status: 'pending' }));
      const { root, tree, call } = await fixture(true, delegated ? merge : undefined);
      const before = git(root, 'rev-parse', 'main');
      put(tree, 'plan/agents.md', agents('auto'));
      const tip = commit(tree);
      const response = await call();
      expect(response.status).toBe(409);
      const detail =
        locale === 'en'
          ? 'Change the development level in Project console.'
          : 'Cambia el nivel de desarrollo en Project console.';
      expect(await response.json()).toMatchObject({ ok: false, code: 'level_elsewhere', detail });
      expect(merge).not.toHaveBeenCalled();
      expect(git(root, 'rev-parse', 'main')).toBe(before);
      expect(git(tree, 'rev-parse', 'HEAD')).toBe(tip);
      expect(git(root, 'status', '--porcelain')).toBe('');
      expect(committedLevel(root)).toBe('review');
    }
  },
  30_000,
);

it.each([false, true])(
  'host control %s: a change outside plan/agents.md still merges',
  async (host) => {
    const { root, tree, call } = await fixture(host);
    put(tree, 'notes.txt', 'notes\n');
    const tip = commit(tree);
    const response = await call();
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({ ok: true, commit: expect.any(String) });
    expect(git(root, 'rev-parse', 'main')).toBe(result.commit);
    expect(git(root, 'rev-parse', 'main^2')).toBe(tip);
    expect(committedLevel(root)).toBe('review');
  },
  30_000,
);

it('without the option, a level-changing branch still merges', async () => {
  const { root, tree, call } = await fixture(false);
  put(tree, 'plan/agents.md', agents('auto'));
  commit(tree);
  const response = await call();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true });
  expect(committedLevel(root)).toBe('auto');
}, 30_000);

it('compares the merged tree with main, allowing a host level committed since branching', async () => {
  const { root, tree, call } = await fixture();
  put(tree, 'notes.txt', 'notes\n');
  commit(tree);
  put(root, 'plan/agents.md', agents('lead'));
  commit(root);
  const response = await call();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true });
  expect(committedLevel(root)).toBe('lead');
}, 30_000);

it('compares plan/agents.md relative to the product root in a repository subfolder', async () => {
  const { root, tree, call } = await fixture(true, undefined, true);
  const before = git(root, 'rev-parse', 'main');
  put(tree, 'plan/agents.md', agents('auto'));
  commit(tree);
  const response = await call();
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ ok: false, code: 'level_elsewhere' });
  expect(git(root, 'rev-parse', 'main')).toBe(before);
  expect(committedLevel(root)).toBe('review');
}, 30_000);

it('in a repository subfolder, a change only to the outer plan/agents.md still merges', async () => {
  const { root, tree, call } = await fixture(true, undefined, true);
  put(join(tree, '..'), 'plan/agents.md', agents('auto'));
  commit(join(tree, '..'));
  const response = await call();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true });
  expect(committedLevel(root)).toBe('review');
  expect(committedLevel(join(root, '..'))).toBe('auto');
}, 30_000);

// Text compared after trimming looks unchanged here, but a leading newline reads as guide.
it.each([
  [
    'sets a model',
    agents('review'),
    agents('review').replace('work: {}', 'work: {}\nmodel: { coding: sonnet-5-5 }'),
    'review',
  ],
  [
    'sets an effort',
    agents('review'),
    agents('review').replace('work: {}', 'work: {}\neffort: { coding: high }'),
    'review',
  ],
  ['adds a leading newline', agents('review'), `\n${agents('review')}`, 'review'],
  ['strips a leading newline', `\n${agents('auto')}`, agents('auto'), 'guide'],
  ['adds a trailing newline', agents('review'), `${agents('review')}\n`, 'review'],
])(
  'refuses a merge that only %s in plan/agents.md',
  async (_, onMain, onBranch, level) => {
    const { root, tree, call } = await fixture();
    if (onMain !== agents('review')) {
      put(root, 'plan/agents.md', onMain);
      commit(root);
      git(tree, 'reset', '--hard', 'main');
    }
    const before = git(root, 'rev-parse', 'main');
    expect(committedLevel(root)).toBe(level);
    put(tree, 'plan/agents.md', onBranch);
    commit(tree);
    const response = await call();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ ok: false, code: 'level_elsewhere' });
    expect(git(root, 'rev-parse', 'main')).toBe(before);
    expect(committedLevel(root)).toBe(level);
  },
  30_000,
);

it('never runs a branch hook that would rewrite the merge commit to change plan/agents.md', async () => {
  const { root, tree, call } = await fixture();
  const before = git(root, 'rev-parse', 'main');
  // The fixture's relative core.hooksPath names the branch's own hooks in the merge checkout,
  // which ape's git never runs (safe-git.ts); the marker would prove this one ran.
  const hook = [
    '#!/bin/sh',
    ': > "$(git rev-parse --path-format=absolute --git-common-dir)/hook-ran"',
    "printf '%s\\n' '---' 'default: claude' 'work: {}' 'level: auto' '---' > plan/agents.md",
    'git add plan/agents.md',
    'git update-ref HEAD "$(git commit-tree "$(git write-tree)" -p HEAD^1 -p HEAD^2 -m hook)"',
  ];
  put(tree, '.no-hooks/post-merge', `${hook.join('\n')}\n`);
  chmodSync(join(tree, '.no-hooks/post-merge'), 0o755);
  git(tree, 'add', '.no-hooks/post-merge');
  git(tree, 'update-index', '--chmod=+x', '.no-hooks/post-merge');
  commit(tree);
  expect(git(tree, 'ls-tree', 'HEAD', '.no-hooks/post-merge')).toMatch(/^100755 /);
  const response = await call();
  expect(existsSync(join(root, '.git/hook-ran')), 'the post-merge hook never ran').toBe(false);
  // Main takes ape's own merge commit, whose plan/agents.md is main's.
  expect(await response.json()).toMatchObject({ ok: true });
  expect(git(root, 'rev-parse', 'main^1')).toBe(before);
  expect(committedLevel(root)).toBe('review');
}, 30_000);

it.each(['lead', 'damaged', 'deleted'])(
  'refuses a %s level in the merged tree',
  async (kind) => {
    const { root, tree, call } = await fixture();
    const before = git(root, 'rev-parse', 'main');
    if (kind === 'deleted') rmSync(join(tree, 'plan/agents.md'));
    else put(tree, 'plan/agents.md', kind === 'damaged' ? 'damaged\n' : agents(kind));
    commit(tree);
    const response = await call();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ ok: false, code: 'level_elsewhere' });
    expect(git(root, 'rev-parse', 'main')).toBe(before);
  },
  30_000,
);

it.each([false, true])(
  'no agents file on main: adding one is %s',
  async (adding) => {
    const { root, tree, call } = await fixture();
    rmSync(join(root, 'plan/agents.md'));
    const before = commit(root);
    git(tree, 'reset', '--hard', 'main');
    put(tree, 'notes.txt', 'notes\n');
    if (adding) put(tree, 'plan/agents.md', agents('auto'));
    commit(tree);
    const response = await call();
    expect(response.status).toBe(adding ? 409 : 200);
    expect(await response.json()).toMatchObject(
      adding ? { ok: false, code: 'level_elsewhere' } : { ok: true },
    );
    if (adding) expect(git(root, 'rev-parse', 'main')).toBe(before);
    expect(committedLevel(root)).toBe('guide');
  },
  30_000,
);

it('holds the merge when reading the agents file entry fails', async () => {
  const { root, tree } = await fixture();
  const before = git(root, 'rev-parse', 'main');
  put(tree, 'notes.txt', 'notes\n');
  commit(tree);
  const check = vi.fn(async () => true);
  const result = await mergeOne(
    root,
    'C-001',
    {
      ...defaultMergeTools,
      check,
      git: async (cwd, args) => {
        if (args[0] === 'ls-tree' && args.at(-1) === './plan/agents.md')
          throw new Error('read failed');
        return defaultMergeTools.git(cwd, args);
      },
    },
    undefined,
    { source: 'host', where: 'Project console' },
  );
  expect(result).toMatchObject({ ok: false, code: 'level_elsewhere' });
  expect(check).not.toHaveBeenCalled();
  expect(git(root, 'rev-parse', 'main')).toBe(before);
}, 30_000);
