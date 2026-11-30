import { afterEach, expect, it, vi } from 'vitest';
import { data, dataResult } from './commands/prototype/data.ts';
import { clearProducts, put } from './test/change-environment-fixture.ts';
import {
  catchUp,
  dataFixture,
  git,
  notes,
  other,
  own,
  sample,
  save,
} from './test/prototype-data-fixture.ts';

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
const newSample = 'prototype/data/labels.ts';
const labels = 'export const labels = [{ id: "l1" }];\n';

async function checkOutput(tree: string, locale = 'en') {
  state.tree = tree;
  vi.stubEnv('LC_ALL', locale);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await data(flags);
  return {
    code: Number(process.exitCode ?? 0),
    output: log.mock.calls.flat().join('\n'),
    error: errors.mock.calls.flat().join('\n'),
  };
}

it.each([false, true])(
  'passes after main merges a new sample file (imports: %s)',
  async (imports) => {
    const { root, tree } = dataFixture();
    git(root, ['switch', '-qc', `change/${other}-labels`]);
    if (imports) {
      put(root, 'prototype/label.ts', labels);
      put(root, newSample, 'export { labels } from "../label.ts";\n');
    } else {
      put(root, newSample, labels);
    }
    const drawn = save(root, `Draw labels\n\nChange: ${other}`);
    git(root, ['switch', '-q', 'main']);
    git(root, ['merge', '-q', '--no-ff', '--no-edit', drawn]);
    catchUp(tree);
    const { code, output } = await checkOutput(tree);
    expect(code, output).toBe(0);
    expect(output).toContain(`from main: 1 file (${newSample})`);
  },
);

it('blocks a new sample file from this branch even when it imports and exports no records', async () => {
  const { tree } = dataFixture();
  put(tree, 'prototype/label.ts', 'export const label = "Example";\n');
  put(tree, newSample, 'export { label } from "../label.ts";\n');
  save(tree, 'Add a sample label');
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: false,
    ownFiles: [newSample],
    mainFiles: [],
    changes: [],
  });
});

const writeNotes = (root: string, title: string) =>
  put(root, sample, `export const notes = ${JSON.stringify([{ ...notes[0], title }])};\n`);

it('blocks this branch’s edit of the same file main edited, even if it restores the approved values', async () => {
  const { root, tree, commit } = dataFixture();
  writeNotes(root, 'From main');
  save(root, 'Update notes on main');
  catchUp(tree);
  git(tree, ['checkout', commit, '--', sample]);
  save(tree, 'Restore the earlier notes');
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: false,
    ownFiles: [sample],
    mainFiles: [],
    changes: [],
  });
});

it('blocks deletion of a sample file that supplied no records', async () => {
  const { tree } = dataFixture();
  const emptySample = 'prototype/data/tags.ts';
  git(tree, ['rm', emptySample]);
  save(tree, 'Remove the empty sample list');
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: false,
    ownFiles: [emptySample],
    mainFiles: [],
    changes: [],
  });
});

it('blocks a file the branch edited and then reverted itself, even when main edited it too', async () => {
  const { root, tree } = dataFixture();
  writeNotes(tree, 'From the branch');
  const changed = save(tree, 'Update notes on the branch');
  git(tree, ['revert', '--no-edit', changed]);
  writeNotes(root, 'From main');
  save(root, 'Update notes on main');
  catchUp(tree);
  expect(await dataResult(tree, flags)).toMatchObject({
    ok: false,
    ownFiles: [sample],
    mainFiles: [],
  });
});

it.each([
  ['en', "This change's own commits changed", 'from main: 1 file'],
  ['es', 'Los commits de este cambio modificaron', 'de main: 1 archivo'],
])('names the source of both lists in %s', async (locale, ownHeading, mainHeading) => {
  const { root, tree } = dataFixture();
  put(root, newSample, labels);
  save(root, 'Add labels on main');
  catchUp(tree);
  writeNotes(tree, 'From the branch');
  save(tree, 'Update notes on the branch');
  const { code, output } = await checkOutput(tree, locale);
  expect(code).toBe(1);
  expect(output).toMatch(new RegExp(`${ownHeading}[^\\n]*\\n  ${sample}`));
  expect(output.split('\n').filter((line) => line.startsWith(mainHeading))).toEqual([
    `${mainHeading} (${newSample})`,
  ]);
});

it.each(['missing main', 'missing branch', 'no merge base', 'missing approved data'])(
  'blocks as unknown with %s',
  async (kind) => {
    const { root, tree, commit } = dataFixture();
    switch (kind) {
      case 'missing main':
        git(root, ['branch', '-m', 'other']);
        break;
      case 'missing branch':
        git(tree, ['branch', '-m', 'other']);
        break;
      case 'no merge base': {
        const unrelated = git(root, ['commit-tree', 'HEAD^{tree}', '-m', 'Unrelated history']);
        git(root, ['update-ref', 'refs/heads/main', unrelated]);
        break;
      }
      case 'missing approved data':
        git(tree, ['rm', `prototype/snapshots/${commit}/data.json`]);
        save(tree, 'Remove approval data');
        break;
    }
    const { code, error } = await checkOutput(tree);
    expect(code).toBe(2);
    expect(error).toContain(`Prototype data status is unknown for ${own}.`);
  },
);
