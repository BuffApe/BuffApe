import { afterEach, expect, it, vi } from 'vitest';
import { data, dataResult } from './commands/prototype/data.ts';
import { clearProducts, put } from './test/change-environment-fixture.ts';
import {
  addedField,
  catchUp,
  dataFixture,
  git,
  notes,
  other,
  own,
  sample,
  save,
} from './test/prototype-data-fixture.ts';

// Real Git repositories and merges: the default 5 s is too short on a busy computer.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const state = vi.hoisted(() => ({ tree: '' }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => state.tree,
}));

afterEach(() => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  clearProducts();
});

const flags = { change: own, check: true };
const labels = 'prototype/data/labels.ts';

async function unknown(tree: string) {
  state.tree = tree;
  vi.stubEnv('LC_ALL', 'en');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await data(flags);
  expect(Number(process.exitCode ?? 0)).toBe(2);
  expect(errors.mock.calls.flat().join('\n')).toContain(
    `Prototype data status is unknown for ${own}.`,
  );
}

it('blocks as unknown when an octopus merge is among the own commits', async () => {
  const { root, tree } = dataFixture();
  put(root, labels, 'export const labels = [];\n');
  save(root, 'Add labels on main');
  const branch = git(tree, ['branch', '--show-current']);
  git(tree, ['switch', '-qc', 'side']);
  put(tree, 'side.txt', 'Side work\n');
  save(tree, 'Side work');
  git(tree, ['switch', '-q', branch]);
  put(tree, 'branch.txt', 'Branch work\n');
  save(tree, 'Branch work');
  git(tree, ['merge', '-q', '--no-edit', 'main', 'side']);
  expect(git(tree, ['rev-list', '--parents', '-1', 'HEAD']).split(' ')).toHaveLength(4);
  await unknown(tree);
});

it('blocks as unknown when an ignored file sits in the sample folder', async () => {
  const { tree } = dataFixture();
  put(tree, '.gitignore', '.ape/\n.env\nprototype/data/local.ts\n');
  save(tree, 'Ignore a local sample file');
  put(tree, 'prototype/data/local.ts', 'export const local = [{ id: "x" }];\n');
  await unknown(tree);
});

it('ignores an ignored cache outside the sample folder', async () => {
  const { tree } = dataFixture();
  put(tree, '.gitignore', '.ape/\n.env\n.cache/\n');
  save(tree, 'Ignore a cache');
  put(tree, '.cache/entry.txt', 'cached\n');
  expect(await dataResult(tree, flags)).toMatchObject({ ok: true, ownFiles: [] });
});

it.each(['--assume-unchanged', '--skip-worktree'])(
  'blocks as unknown when a tracked sample file is marked %s',
  async (flag) => {
    const { tree } = dataFixture();
    git(tree, ['update-index', flag, sample]);
    put(tree, sample, 'export const notes = [{ id: "n1", title: "Hidden edit" }];\n');
    await unknown(tree);
  },
);

it('blocks as unknown on an unrelated branch at the change tip', async () => {
  const { tree } = dataFixture();
  git(tree, ['switch', '-qc', 'scratch']);
  await unknown(tree);
});

it('keeps an unnamed addition in changes when the file also has a named edit', async () => {
  const { root, tree } = dataFixture();
  const write = (row: object) =>
    put(root, sample, `export const notes = ${JSON.stringify([row])};\n`);
  write({ ...notes[0], title: 'Renamed' });
  save(root, `Rename the sample title\n\nChange: ${other}`);
  write({ ...notes[0], title: 'Renamed', pinned: true });
  save(root, 'Add a field with no change trailer');
  catchUp(tree);
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: true,
    ownFiles: [],
    mainFiles: [sample],
    changes: [addedField],
    excused: [],
  });
});
