import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { releaseApproval } from './commands/ui/release-approval.ts';
import {
  snapshotFiles,
  snapshotTarget,
  writeSnapshotEvidence,
} from './commands/ui/snapshot-evidence.ts';
import {
  child,
  clearProducts,
  commit,
  done,
  git,
  product,
  put,
  roots,
} from './test/change-environment-fixture.ts';
import { deploy, evidence, prove, studio } from './test/snapshot-evidence-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

// Each test runs a real snapshot; under a full parallel run one can pass 5 s.
vi.setConfig({ testTimeout: 15_000 });

afterEach(clearProducts);
async function shares(root: string, alias: string) {
  expect(snapshotFiles(alias)).toEqual(snapshotFiles(root));
  await writeSnapshotEvidence(root, evidence(root, 'failed'));
  expect(releaseApproval(alias).status).toBe(409);
  await prove(alias);
  const approval = releaseApproval(root);
  expect(approval.status, JSON.stringify(approval.body)).toBe(201);
  const process = child();
  let cwd = '';
  const ui = await studio(alias, (spec, base) => {
    cwd = spec.cwd ?? base;
    return process;
  });
  try {
    const response = await ui.post('/api/run', deploy);
    expect(response.status, await response.text()).toBe(202);
    expect(cwd).toBe(snapshotTarget(root).root);
    done(process, { result: 'unchanged' });
  } finally {
    await ui.close();
  }
}

it('the primary and an agent-linked worktree share evidence and release main rather than the agent branch', async () => {
  const { root, tree } = product(true);
  expect(git(root, 'rev-parse', 'HEAD')).not.toBe(git(tree, 'rev-parse', 'HEAD'));
  await shares(root, tree);
});

it('recognizes committed scene path casing the same way as the product filesystem', async () => {
  const { root } = product(true);
  git(root, 'mv', 'prototype', 'renamed-prototype');
  git(root, 'mv', 'renamed-prototype', 'Prototype');
  git(root, 'mv', 'Prototype/scenes.ts', 'Prototype/renamed.ts');
  git(root, 'mv', 'Prototype/renamed.ts', 'Prototype/Scenes.ts');
  commit(root);
  const found = existsSync(join(root, 'prototype/scenes.ts'));
  expect(snapshotTarget(root).required).toBe(found);
  if (found) {
    expect(releaseApproval(root).status).toBe(409);
    const start = vi.fn(() => child());
    const ui = await studio(root, start);
    try {
      expect((await ui.post('/api/run', deploy)).status).toBe(409);
      expect(start).not.toHaveBeenCalled();
      unlinkSync(join(root, 'Prototype/Scenes.ts'));
      expect(snapshotTarget(root).required).toBe(true);
      expect(releaseApproval(root).status).toBe(409);
    } finally {
      await ui.close();
    }
  }
});

it('an unavailable case probe cannot accept an unrecognized product definition', async () => {
  const { root } = product();
  git(root, 'mv', 'buffcore.config.ts', 'renamed-config.ts');
  git(root, 'mv', 'renamed-config.ts', 'BUFFCORE.CONFIG.TS');
  commit(root);
  const found = existsSync(join(root, 'buffcore.config.ts'));
  expect(releaseApproval(root).status).toBe(found ? 201 : 409);
  unlinkSync(join(root, 'BUFFCORE.CONFIG.TS'));
  expect(releaseApproval(root).status).toBe(409);
  const start = vi.fn(() => child());
  const ui = await studio(root, start);
  try {
    expect((await ui.post('/api/run', deploy)).status).toBe(409);
    expect(start).not.toHaveBeenCalled();
  } finally {
    await ui.close();
  }
});

it.skipIf(process.platform !== 'win32')(
  'the real 8.3 short spelling shares the same Git evidence key',
  async () => {
    const { root } = product(true);
    const short = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '$f = New-Object -ComObject Scripting.FileSystemObject; $f.GetFolder($env:APE_TEST_FOLDER).ShortPath',
      ],
      {
        cwd: root,
        encoding: 'utf8',
        env: snapshotEnvironment({ APE_TEST_FOLDER: root }),
        windowsHide: true,
      },
    ).trim();
    expect(short.toLowerCase()).not.toBe(root.toLowerCase());
    await shares(root, short);
  },
  20_000,
);

it('a junction or symlink shares the same Git evidence key', async (context) => {
  const { root } = product(true);
  const folder = mkdtempSync(join(tmpdir(), 'ape-proof-alias-'));
  roots.push(folder);
  const alias = join(folder, 'product');
  try {
    symlinkSync(root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? ''))
      context.skip();
    throw error;
  }
  try {
    await shares(root, alias);
  } finally {
    unlinkSync(alias);
  }
});

it('a separate-git-dir repository and its linked worktree share the real common directory key', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ape-proof-separate-'));
  roots.push(root);
  mkdirSync(join(root, '.ape'));
  git(root, 'init', '-qb', 'main', '--separate-git-dir', join(root, '.ape', 'repository.git'));
  git(root, 'config', 'user.email', 'fixture@example.test');
  git(root, 'config', 'user.name', 'Fixture');
  git(root, 'config', 'core.hooksPath', '.no-hooks');
  git(root, 'config', 'commit.gpgsign', 'false');
  put(root, '.gitignore', '.ape/\n');
  put(root, 'buffcore.config.ts', 'export default {};');
  put(root, 'prototype/scenes.ts', 'export default { scenes: [] };');
  commit(root);
  const tree = join(root, '.ape', 'linked');
  git(root, 'worktree', 'add', '-qb', 'studio', tree);
  expect(snapshotFiles(root).evidence).toContain('repository.git');
  await shares(root, tree);
}, 20_000);
