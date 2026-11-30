import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { data, dataResult } from './commands/prototype/data.ts';
import { clearProducts, put } from './test/change-environment-fixture.ts';
import {
  addSamples,
  catchUp,
  dataFixture,
  git,
  notes,
  other,
  own,
  padding,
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
const writeNotes = (root: string, title: string) =>
  put(root, sample, `export const notes = ${JSON.stringify([{ ...notes[0], title }])};\n`);

async function exitCode(tree: string) {
  state.tree = tree;
  vi.stubEnv('LC_ALL', 'en');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await data(flags);
  return { code: Number(process.exitCode ?? 0), error: errors.mock.calls.flat().join('\n') };
}

it.each(['edit', 'new file'])(
  'blocks this branch’s %s even when main made the same bytes',
  async (kind) => {
    const { root, tree } = dataFixture();
    const file = kind === 'edit' ? sample : labels;
    const same = (dir: string) =>
      kind === 'edit' ? writeNotes(dir, 'Same') : put(dir, file, 'export const labels = [];\n');
    same(root);
    save(root, 'Same bytes on main');
    same(tree);
    save(tree, 'Same bytes on the branch');
    catchUp(tree);
    expect(await dataResult(tree, flags)).toMatchObject({
      ok: false,
      ownFiles: [file],
      mainFiles: [],
    });
  },
);

it('excuses main’s edit of another line of a file the branch edited before its approval', async () => {
  const prior = { ...notes[0], title: 'Before' };
  const { root, tree } = dataFixture('', prior, { onBranch: true, padded: true });
  const text = `export const notes = ${JSON.stringify([prior])};\n${padding}`;
  put(root, sample, text.replace('// end of samples', '// edited on main'));
  save(root, 'Edit the last line on main');
  catchUp(tree);
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: true,
    ownFiles: [],
    mainFiles: [sample],
  });
});

it('blocks this branch’s edit after an approval taken on the branch', async () => {
  const { tree } = dataFixture('', { ...notes[0], title: 'Before' }, { onBranch: true });
  writeNotes(tree, 'After approval');
  save(tree, 'Edit after the approval');
  expect(await dataResult(tree, flags)).toMatchObject({ ok: false, ownFiles: [sample] });
});

it('blocks as unknown at a detached HEAD that is the change tip', async () => {
  const { tree } = dataFixture();
  git(tree, ['checkout', '-q', '--detach']);
  const { code, error } = await exitCode(tree);
  expect(code).toBe(2);
  expect(error).toContain(`Prototype data status is unknown for ${own}.`);
  expect(error).toContain('branch');
});

it('passes at the detached merge candidate that joins main and the change tip', async () => {
  const { root, tree } = dataFixture();
  addSamples(root);
  save(root, `Draw samples\n\nChange: ${other}`);
  catchUp(tree);
  const main = git(root, ['rev-parse', 'main']);
  const tip = git(tree, ['rev-parse', 'HEAD']);
  const candidate = git(tree, ['commit-tree', 'HEAD^{tree}', '-p', main, '-p', tip, '-m', 'merge']);
  git(tree, ['checkout', '-q', '--detach', candidate]);
  expect(await dataResult(tree, flags)).toMatchObject({ ok: true, ownFiles: [] });
});

it('keeps the model differences in changes and attributes only named additions to excused', async () => {
  const { root, tree } = dataFixture();
  addSamples(root);
  save(root, 'Draw samples with no change trailer');
  catchUp(tree);
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: true,
    ownFiles: [],
    mainFiles: ['prototype/data/notes.ts', 'prototype/data/tags.ts'],
    changes: [
      { change: 'added', record: 'notes', field: 'pinned' },
      { change: 'added', record: 'tags' },
    ],
    excused: [],
  });
});

const blocked = (tree: string, ownFiles: string[]) =>
  expect(dataResult(tree, flags)).resolves.toMatchObject({ ok: false, ownFiles, mainFiles: [] });

it.each(['rename', 'mode', 'symlink', 'gitlink', 'revert of main'])(
  'blocks this branch’s %s of a sample file',
  async (kind) => {
    const { root, tree } = dataFixture();
    const dir = 'prototype/data/';
    // A person's Git settings must not hide a change from the check.
    git(tree, ['config', 'diff.ignoreSubmodules', 'all']);
    git(tree, ['config', 'diff.renames', 'copies']);
    if (kind === 'rename') {
      git(tree, ['mv', sample, `${dir}renamed.ts`]);
      save(tree, 'Rename');
      return blocked(tree, [sample, `${dir}renamed.ts`]);
    }
    if (kind === 'mode') {
      // The file on disk gets the mode too, or a Git that reads modes sees an unsaved edit.
      chmodSync(join(tree, sample), 0o755);
      git(tree, ['update-index', '--chmod=+x', sample]);
      git(tree, ['commit', '-q', '-m', 'Mode only']);
      return blocked(tree, [sample]);
    }
    if (kind === 'symlink' || kind === 'gitlink') {
      const link = `${dir}${kind === 'symlink' ? 'alias' : 'a-link'}`;
      const target =
        kind === 'symlink'
          ? `120000,${git(tree, ['hash-object', '-w', '--stdin'], 'notes.ts')}`
          : `160000,${git(tree, ['rev-parse', 'HEAD'])}`;
      git(tree, ['update-index', '--add', '--cacheinfo', `${target},${link}`]);
      if (kind === 'gitlink') mkdirSync(join(tree, link), { recursive: true });
      else git(tree, ['checkout-index', '-f', '--', link]);
      git(tree, ['commit', '-q', '-m', 'Add a link']);
      return blocked(tree, [link]);
    }
    writeNotes(root, 'From main');
    const edit = save(root, 'Edit notes on main');
    catchUp(tree);
    git(tree, ['revert', '--no-edit', edit]);
    return blocked(tree, [sample]);
  },
);

it('blocks a conflict resolved to a third value, and one resolved to main’s bytes', async () => {
  for (const resolution of ['third', 'main']) {
    const { root, tree } = dataFixture();
    writeNotes(root, 'From main');
    save(root, 'Edit notes on main');
    writeNotes(tree, 'From the branch');
    save(tree, 'Edit notes on the branch');
    try {
      git(tree, ['merge', '--no-edit', git(root, ['rev-parse', 'main'])]);
    } catch {
      // The conflict is the point.
    }
    writeNotes(tree, resolution === 'main' ? 'From main' : 'A third title');
    git(tree, ['add', '.']);
    git(tree, ['commit', '-q', '--no-edit']);
    expect(await dataResult(tree, flags)).toMatchObject({ ok: false, ownFiles: [sample] });
    clearProducts();
  }
});

it('blocks a sample edit hidden in a merge commit that no own commit made', async () => {
  const { root, tree } = dataFixture();
  put(root, 'unrelated.txt', 'Other work\n');
  save(root, 'Unrelated change on main');
  git(tree, ['merge', '--no-commit', '--no-ff', git(root, ['rev-parse', 'main'])]);
  put(tree, labels, 'export const labels = [];\n');
  git(tree, ['add', '.']);
  git(tree, ['commit', '-q', '--no-edit']);
  expect(await dataResult(tree, flags)).toMatchObject({ ok: false, ownFiles: [labels] });
});
