import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { testEnv } from '@buffcore/server/testing';
import { afterEach, expect, it } from 'vitest';
import { mergeOne } from './commands/change-merge.ts';
import { postMergeRun } from './commands/ui/post-merge.ts';
import { writeSnapshotEvidence } from './commands/ui/snapshot-evidence.ts';
import { writeBrand } from './test/brand-fixture.ts';
import { clearProducts, commit, git, product, put } from './test/change-environment-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

afterEach(clearProducts);

it('writes real validation reports, data and design under ignored Git storage, preserving the gate and the next merge', async () => {
  const { root } = product();
  put(root, 'buffcore.config.ts', 'export default { locales: ["en"] };');
  put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
  put(
    root,
    'prototype/data/example.ts',
    'export const examples = [{ id: "one", title: "Example" }];',
  );
  writeBrand(root);
  const fixture = testEnv();
  put(
    root,
    '.env',
    Object.entries(fixture)
      .filter(([, value]) => typeof value === 'string')
      .map(([key, value]) => `${key}=${value}`)
      .join('\n'),
  );
  const commitId = commit(root);
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [fileURLToPath(new URL('../bin/ape.mjs', import.meta.url)), 'prototype', 'snapshot', '--json'],
    {
      cwd: root,
      env: snapshotEnvironment({ APE_SNAPSHOT_VALIDATION_COMMIT: commitId }),
      windowsHide: true,
    },
  ).catch((error: { message: string; stdout: string; stderr: string }) => {
    throw new Error(`${error.message}\n${error.stdout}\n${error.stderr}`);
  });
  const result = JSON.parse(stdout);
  expect(result.ok).toBe(true);
  const folder = resolve(root, result.folder);
  expect(folder).toBe(join(root, '.git', 'ape-validation', commitId, 'snapshots', result.commit));
  for (const name of ['report.json', 'data.json', 'design.json'])
    expect(existsSync(join(folder, name))).toBe(true);
  expect(JSON.parse(readFileSync(join(folder, 'report.json'), 'utf8')).commit).toBe(result.commit);
  expect(git(root, 'status', '--porcelain', '--untracked-files=all')).toBe('');
  expect(git(root, 'rev-parse', 'HEAD')).toBe(commitId);
  expect(
    (await postMergeRun(root, { [`post-merge:${commitId}`]: { state: 'passed' } }))?.state,
  ).toBe('failed');
  await writeSnapshotEvidence(root, {
    commit: commitId,
    result: 'passed',
    at: new Date().toISOString(),
  });
  expect((await postMergeRun(root, {}))?.state).toBe('passed');
  const next = join(root, '.ape/worktrees/C-002');
  git(root, 'worktree', 'add', '-qb', 'change/C-002-second', next);
  put(next, 'second.txt', 'second change');
  commit(next);
  expect(
    await mergeOne(root, 'C-002', {
      git: async (cwd, args) => git(cwd, ...args),
      check: async () => true,
    }),
  ).toMatchObject({ ok: true });
}, 30_000);

it('refuses validation output attributed to a different commit', async () => {
  const { root } = product();
  const { validationDirectory } = await import('./commands/prototype/validation.ts');
  expect(() => validationDirectory(root, '0'.repeat(40))).toThrow('Main moved');
});
