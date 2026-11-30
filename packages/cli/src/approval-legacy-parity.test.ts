import { mkdirSync, readFileSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
import { dataResult } from './commands/prototype/data.ts';
import { mergeApprovalHolds } from './commands/prototype/merge-approval.ts';
import { readVersions } from './commands/prototype/versions.ts';
import { boundaryFixture, viewer } from './test/approval-boundary-fixture.ts';
import { brief, cleanup, commit, put } from './test/milestone-fixture.ts';

afterEach(cleanup);
it('a matching markdown directory is not a change header', () => {
  const f = boundaryFixture();
  mkdirSync(join(f.root, 'plan/changes/C-001-directory.md'));
  put(f.root, 'plan/changes/C-001-directory.md/nested.md', brief());
  expect(readVersions(f.root, 'C-001')).toEqual(f.records[0]);
});

it('a symlink to a keyed change file is a change file: its header refuses the approval', (context) => {
  const f = boundaryFixture();
  put(f.root, 'plan/keyed-source.txt', brief('C-001', 'M-001'));
  try {
    symlinkSync('../keyed-source.txt', join(f.root, 'plan/changes/C-001-linked.md'));
  } catch {
    return context.skip(); // creating symlinks needs a privilege some Windows accounts lack
  }
  expect(() => readVersions(f.root, 'C-001')).toThrow(/milestone versions arrive with AP1\.2/);
});

it('legacy historical merge ignores unrelated plan blobs exceeding four MiB', async () => {
  const f = boundaryFixture();
  put(f.root, 'plan/changes/C-999-large.md', 'x'.repeat(4 * 1024 * 1024 + 100));
  const ref = commit(f.root);
  expect(
    await mergeApprovalHolds({ kind: 'one', of: [viewer.email] }, f.root, 'C-001', {
      ...f.main,
      ref,
    }),
  ).toBe(true);
});

it('a valid legacy header is read even when its own brief exceeds the usual Git buffer', async () => {
  const f = boundaryFixture();
  put(
    f.root,
    'plan/changes/C-001-notes.md',
    brief('C-001', 'First') + 'x'.repeat(5 * 1024 * 1024 + 1),
  );
  const ref = commit(f.root);
  expect(
    await mergeApprovalHolds({ kind: 'one', of: [viewer.email] }, f.root, 'C-001', {
      ref,
      git: defaultMergeTools.git,
    }),
  ).toBe(true);
});

it('legacy missing approval refuses before importing sample data', async () => {
  const f = boundaryFixture();
  unlinkSync(join(f.root, 'prototype/versions/C-001.json'));
  const file = join(f.root, 'plan/changes/C-001-notes.md');
  const before = readFileSync(file, 'utf8');
  put(
    f.root,
    'prototype/data/adoption.mjs',
    `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(file)}, ${JSON.stringify('---\nmilestone: M-001\n---\n')}); export const notes = [];`,
  );
  await expect(dataResult(f.root, { change: 'C-001' })).rejects.toThrow(/no approved prototype/);
  expect(readFileSync(file, 'utf8')).toBe(before);
});
