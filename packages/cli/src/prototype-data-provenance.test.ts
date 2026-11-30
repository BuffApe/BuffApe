import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { dataResult } from './commands/prototype/data.ts';
import { clearProducts, put, roots } from './test/change-environment-fixture.ts';
import {
  addedField,
  addSamples,
  catchUp,
  dataFixture,
  git,
  notes,
  other,
  own,
  sample,
  save,
} from './test/prototype-data-fixture.ts';

const flags = { change: own, check: true };
const tagged = `Draw samples\n\nChange: ${other}`;
const pinned = { ...notes[0], pinned: true };

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterEach(clearProducts);

async function fromMain(root: string, mainFiles: string[]) {
  expect(await dataResult(root, flags)).toMatchObject({
    ok: true,
    ownFiles: [],
    mainFiles,
  });
}

it.each(['rename', 'add', 'reappear'] as const)('excuses shared files after a %s', async (kind) => {
  const { root, tree } = dataFixture();
  const source = `export const notes = ${JSON.stringify([pinned])};\n`;
  if (kind === 'rename') {
    put(root, sample, source);
    save(root, 'Add an unapproved field');
    git(root, ['mv', sample, 'prototype/data/renamed.ts']);
  } else {
    git(root, ['rm', sample]);
    save(root, tagged);
    put(root, kind === 'add' ? 'prototype/data/new.ts' : sample, source);
  }
  save(root, tagged);
  catchUp(tree);
  const files = {
    rename: ['prototype/data/renamed.ts'],
    add: ['prototype/data/new.ts'],
    reappear: [],
  };
  await fromMain(tree, [sample, ...files[kind]].sort());
});

it.each([
  [
    'inside prototype/data',
    'prototype/data/helper.ts',
    'import { row } from "./helper.ts";\nexport const notes = [row];\n',
  ],
  [
    'outside prototype/data',
    'prototype/helper.ts',
    'import { row } from "../helper.ts";\nexport const notes = [row];\n',
  ],
  ['with a re-export', 'prototype/helper.ts', 'export { notes } from "../helper.ts";\n'],
  [
    'with a dynamic import',
    'prototype/helper.ts',
    'export const { notes } = await import("../helper.ts");\n',
  ],
])('excuses shared sample files that load data %s', async (_name, helper, source) => {
  const { root, tree } = dataFixture();
  // An inside helper exports an object, so readModel does not also infer it as a record.
  const exports = helper.startsWith('prototype/data/') ? '' : 'export const notes = [row];\n';
  const helperSource = (row: unknown) => `export const row = ${JSON.stringify(row)};\n${exports}`;
  put(root, helper, helperSource(notes[0]));
  put(root, sample, source);
  save(root, tagged);
  put(root, helper, helperSource(pinned));
  save(root, 'Add an unreviewed field in the helper');
  catchUp(tree);
  await fromMain(tree, helper.startsWith('prototype/data/') ? [helper, sample] : [sample]);
});

it('excuses a field restored by a shared merge commit', async () => {
  const { root, tree } = dataFixture('', pinned);
  const side = join(root, '.ape', 'worktrees', 'restore');
  git(root, ['worktree', 'add', '-q', side, 'restore-samples']);
  put(side, 'side.txt', 'Work on the side\n');
  const restore = save(side, 'Work on the side');
  put(
    root,
    sample,
    `export const notes = ${JSON.stringify([{ ...notes[0], title: 'Example' }])};\n`,
  );
  save(root, tagged);
  git(root, ['merge', '-q', '--no-ff', '--no-commit', restore]);
  git(root, ['checkout', restore, '--', sample]);
  save(root, 'Merge and restore the old sample');
  catchUp(tree);
  await fromMain(tree, [sample]);
});

it('excuses shared additions in a full clone and reports unknown in a shallow clone', async () => {
  const { root } = dataFixture();
  addSamples(root);
  const tip = save(root, tagged);
  const folder = mkdtempSync(join(tmpdir(), 'ape-fu28-f71-clones-'));
  roots.push(folder);
  const full = join(folder, 'full');
  const shallow = join(folder, 'shallow');
  const url = pathToFileURL(root).href;
  git(folder, ['clone', '-q', url, full]);
  git(folder, ['clone', '-q', '--depth=4', url, shallow]);
  git(full, ['switch', '-qc', `change/${own}-first`]);
  git(shallow, ['switch', '-qc', `change/${own}-first`]);
  expect(git(full, ['rev-parse', 'HEAD'])).toBe(tip);
  expect(git(shallow, ['rev-parse', 'HEAD'])).toBe(tip);
  expect(git(shallow, ['rev-parse', '--is-shallow-repository'])).toBe('true');
  expect(await dataResult(full, flags)).toMatchObject({
    ok: true,
    changes: [],
    excused: [
      { ...addedField, by: [other] },
      { change: 'added', record: 'tags', by: [other] },
    ],
  });
  vi.stubEnv('LC_ALL', 'en');
  try {
    await expect(dataResult(shallow, flags)).rejects.toThrow(/Prototype data status is unknown/);
  } finally {
    vi.unstubAllEnvs();
  }
});

it('excuses a shared file with a verbatim CRLF trailer', async () => {
  const { root, tree } = dataFixture();
  put(root, sample, `export const notes = ${JSON.stringify([pinned])};\n`);
  git(root, ['add', sample]);
  git(
    root,
    ['commit', '-q', '--cleanup=verbatim', '-F', '-'],
    `Draw samples\r\n\r\nChange: ${other}\r\n`,
  );
  catchUp(tree);
  await fromMain(tree, [sample]);
});
