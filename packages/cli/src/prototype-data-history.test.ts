import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { data, dataResult } from './commands/prototype/data.ts';
import { HOST_GIT_MAX_BUFFER, hostGit, localGitEnv } from './commands/safe-git.ts';
import { clearProducts, put } from './test/change-environment-fixture.ts';
import {
  addedField,
  addedRecord,
  addSamples,
  catchUp,
  changePlan,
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
vi.mock('./commands/safe-git.ts', async (original) => {
  const actual = await original<typeof import('./commands/safe-git.ts')>();
  return { ...actual, hostGit: vi.fn(actual.hostGit) };
});

afterEach(() => {
  process.exitCode = undefined;
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  clearProducts();
});

const flags = { change: own, check: true };
const sampleFiles = [sample, 'prototype/data/tags.ts'];
const excused = [
  { ...addedField, by: [other] },
  { ...addedRecord, by: [other] },
];

it('compares product-relative trees with bounded reads and preserves attributed JSON additions', async () => {
  const { root, tree, repo, worktree, commit } = dataFixture('apps/product');
  const approval = `prototype/versions/${own}.json`;
  const version = readFileSync(join(tree, approval), 'utf8');
  const drawing = join(repo, '.ape', 'worktrees', other);
  git(repo, ['worktree', 'add', '-qb', 'change/C-097-tags', drawing]);
  addSamples(join(drawing, 'apps/product'), {
    ...notes[0],
    pinned: true,
    archived: true,
    color: 'blue',
  });
  const drawn = save(drawing, `Draw samples\n\nChange: ${other}`);
  git(repo, ['merge', '-q', '--no-ff', '--no-edit', drawn]);
  put(root, 'plan/changes/C-098-colors.md', changePlan('C-098', 'Colors', 'node -v'));
  put(
    root,
    sample,
    'export const notes = [{id:"n1",title:"Groceries",old:true,pinned:true,archived:true,color:"green"}];\n',
  );
  save(repo, 'Adjust sample colors\n\nChange: C-098');
  catchUp(worktree);
  const result = await dataResult(tree, flags);
  const by = [other, 'C-098'];
  expect(result).toMatchObject({
    ok: true,
    against: { snapshot: commit },
    ownFiles: [],
    mainFiles: sampleFiles,
    changes: [],
    excused: [
      { ...addedField, by },
      { ...addedField, field: 'archived', by },
      { ...addedField, field: 'color', by },
      { ...addedRecord, by: [other] },
    ],
  });
  expect(readFileSync(join(tree, approval), 'utf8')).toBe(version);
  const reads = vi.mocked(hostGit).mock.calls.map(([, args]) => args);
  expect(reads.filter(([command]) => command === 'diff')).toHaveLength(1);
  expect(reads.filter(([command]) => command === 'log')).toHaveLength(2);
  expect(reads.filter((args) => args.includes('--is-shallow-repository'))).toHaveLength(1);
  for (const [, , options] of vi.mocked(hostGit).mock.calls)
    expect(options).toMatchObject({
      maxBuffer: HOST_GIT_MAX_BUFFER,
      timeout: 10_000,
      env: localGitEnv,
    });
});

it.each([
  ['no trailer', 'Draw samples'],
  ['its own trailer', `Draw samples\n\nChange: ${own}`],
  ['an unknown longer ID', `Draw samples\n\nChange: ${other}0`],
  ['a body paragraph', `Draw samples\n\nChange: ${other}\nSome prose follows.\n\nMore prose.`],
])('excuses shared edits with %s', async (_case, message) => {
  const { root, tree } = dataFixture();
  addSamples(root);
  save(root, message);
  catchUp(tree);
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: true,
    ownFiles: [],
    mainFiles: sampleFiles,
  });
});

it('keeps additions committed only on the checkout', async () => {
  const { root, tree } = dataFixture();
  addSamples(tree);
  save(tree, `Draw on the branch\n\nChange: ${other}`);
  put(root, 'unrelated.txt', 'Other work\n');
  save(root, 'Unrelated change');
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: false,
    ownFiles: sampleFiles,
    mainFiles: [],
    changes: [addedField, addedRecord],
    excused: [],
  });
});

it('ignores a later commit on main even when it edits the same sample file', async () => {
  const { root, tree } = dataFixture();
  put(root, 'plan/changes/C-098-colors.md', changePlan('C-098', 'Colors', 'node -v'));
  addSamples(root);
  save(root, `Draw samples\n\nChange: ${other}`);
  catchUp(tree);
  put(root, sample, 'export const notes = [{id:"n1",title:"Dentist",old:true,pinned:true}];\n');
  save(root, 'Adjust sample values\n\nChange: C-098');
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: true,
    mainFiles: sampleFiles,
    excused,
  });
});

it('keeps an addition when the same record name comes from different sample files', async () => {
  const { root, tree } = dataFixture();
  put(root, 'prototype/data/z.ts', `export const notes = ${JSON.stringify(notes)};\n`);
  save(root, `Draw another list\n\nChange: ${other}`);
  catchUp(tree);
  put(tree, sample, `export const notes = ${JSON.stringify([{ ...notes[0], pinned: true }])};\n`);
  save(tree, `Own samples\n\nChange: ${own}`);
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: false,
    ownFiles: [sample],
    mainFiles: ['prototype/data/z.ts'],
    changes: [addedField],
    excused: [],
  });
});

it('treats uncommitted sample changes as unknown', async () => {
  const { root, tree } = dataFixture();
  addSamples(root);
  save(root, `Draw samples\n\nChange: ${other}`);
  catchUp(tree);
  put(tree, sample, `export const notes = ${JSON.stringify(notes)};\n`);
  vi.stubEnv('LC_ALL', 'en');
  await expect(dataResult(tree, flags)).rejects.toThrow(/unknown.*uncommitted edits/);
});

it('reports removed fields and changed types in the model and excuses the main files', async () => {
  const { root, tree } = dataFixture();
  addSamples(root, { id: 'n1', title: 42, pinned: true });
  save(root, `Draw samples\n\nChange: ${other}`);
  catchUp(tree);
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: true,
    ownFiles: [],
    mainFiles: sampleFiles,
    changes: [
      { change: 'changed', record: 'notes', field: 'title' },
      { change: 'removed', record: 'notes', field: 'old' },
    ],
    excused,
  });
});

it('blocks as unknown when the tree diff cannot be read', async () => {
  const { root, tree } = dataFixture();
  addSamples(root);
  save(root, `Draw samples\n\nChange: ${other}`);
  catchUp(tree);
  const actual = (
    await vi.importActual<typeof import('./commands/safe-git.ts')>('./commands/safe-git.ts')
  ).hostGit;
  vi.mocked(hostGit).mockImplementation(async (cwd, args, options) => {
    if (args[0] === 'diff') throw new Error('Git read failed');
    return actual(cwd, args, options);
  });
  vi.stubEnv('LC_ALL', 'en');
  await expect(dataResult(tree, flags)).rejects.toThrow(/Prototype data status is unknown/);
  vi.mocked(hostGit).mockImplementation(actual);
});

it('prints additive JSON with exit zero for attributed drift', async () => {
  const { root, tree } = dataFixture();
  addSamples(root);
  save(root, `Draw samples\n\nChange: ${other}`);
  state.tree = tree;
  catchUp(tree);
  const written: string[] = [];
  const stdout = vi
    .spyOn(process.stdout, 'write')
    .mockImplementation((chunk) => written.push(String(chunk)) > 0);
  try {
    await data({ ...flags, json: true });
  } finally {
    stdout.mockRestore();
  }
  expect(Number(process.exitCode ?? 0)).toBe(0);
  expect(JSON.parse(written.join(''))).toMatchObject({
    ok: true,
    records: [{ name: 'notes' }, { name: 'tags' }],
    relationships: [],
    against: { commit: expect.any(String), snapshot: expect.any(String) },
    changes: [],
    excused,
    ownFiles: [],
    mainFiles: sampleFiles,
  });
});
