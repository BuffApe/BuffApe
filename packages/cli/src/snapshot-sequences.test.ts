import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultMergeTools, mergeOne } from './commands/change-merge.ts';
import { checkAfterMerge } from './commands/ui/post-merge.ts';
import { releaseApproval } from './commands/ui/release-approval.ts';
import type { DiagnosticRun } from './commands/ui/snapshot-diagnostics.ts';
import { readSnapshotEvidence } from './commands/ui/snapshot-evidence.ts';
import { mergeView } from './commands/ui/snapshot-view.ts';
import {
  child,
  clearProducts,
  commit,
  done,
  git,
  product,
  put,
  snapshot,
} from './test/change-environment-fixture.ts';
import { diagnosticRun } from './test/snapshot-diagnostics.ts';
import { deploy, prove, studio } from './test/snapshot-evidence-fixture.ts';

const tools = { ...defaultMergeTools, check: async () => true };
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  clearProducts();
});

it('a refused merge leaves main and its passing evidence as they were', async () => {
  const { root } = product(true);
  await prove(root);
  const before = readSnapshotEvidence(root);
  const head = git(root, 'rev-parse', 'HEAD');
  const result = await mergeOne(root, 'C-001', {
    ...tools,
    git: async (cwd, args) => {
      if (args[0] === 'update-ref') throw new Error('refused');
      return tools.git(cwd, args);
    },
  });
  expect(result).toMatchObject({ ok: false, reason: 'busy' });
  expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  expect(readSnapshotEvidence(root)).toEqual(before);
}, 30_000);

it('a thrown promotion after main moved cannot reuse evidence for the previous HEAD at either release door', async () => {
  const { root } = product(true);
  await prove(root);
  expect(releaseApproval(root).status).toBe(201);
  const before = git(root, 'rev-parse', 'HEAD');
  const result = await mergeOne(root, 'C-001', {
    ...tools,
    git: async (cwd, args) => {
      if (args[0] === 'read-tree' || (args[0] === 'update-ref' && args[2] === before))
        throw new Error('promotion and rollback refused');
      return tools.git(cwd, args);
    },
  });
  expect(result.ok).toBe(false);
  const head = git(root, 'rev-parse', 'HEAD');
  expect(head).not.toBe(before);
  const start = vi.fn(() => child());
  const ui = await studio(root, start);
  try {
    for (const [path, body] of [
      ['/api/approve', { kind: 'release' }],
      ['/api/run', deploy],
    ] as const) {
      const response = await ui.post(path, body);
      expect(response.status).toBe(409);
      expect(await response.text()).toContain(head);
    }
    expect(start).not.toHaveBeenCalled();
  } finally {
    await ui.close();
  }
}, 30_000);

it('stacked merges close old evidence and late validation names the last main HEAD', async () => {
  const { root } = product(true);
  const first = await mergeOne(root, 'C-001', tools);
  expect(first.ok).toBe(true);
  let finish!: (run: DiagnosticRun) => void;
  const pending = new Promise<DiagnosticRun>((resolve) => {
    finish = resolve;
  });
  const snapshot = vi.fn(async () => pending);
  const validating = checkAfterMerge(root, first, snapshot);
  await vi.waitFor(() => expect(snapshot).toHaveBeenCalledOnce(), { timeout: 10_000 });
  const second = join(root, '.ape/worktrees/C-002');
  git(root, 'worktree', 'add', '-qb', 'change/C-002-second', second);
  put(
    second,
    'plan/changes/C-002-second.md',
    '---\nid: C-002\ntitle: Second\ntype: feature\nmilestone: M1\ntouches: {}\ndoneWhen: [node -e "process.exit(0)"]\n---\nSecond.',
  );
  commit(second);
  expect((await mergeOne(root, 'C-002', tools)).ok).toBe(true);
  const head = git(root, 'rev-parse', 'HEAD');
  finish(diagnosticRun({ state: 'failed', output: 'checkout-1: text clipped' }));
  const result = await validating;
  expect(mergeView(result)).toMatchObject({ ok: false, detail: expect.stringContaining(head) });
  expect(result.ok).toBe(false);
  expect(readSnapshotEvidence(root)).toMatchObject({
    state: 'record',
    evidence: {
      commit: head,
      result: 'failed',
      diagnostics: { sentence: 'ui.snapshot.sourceChanged' },
    },
  });
  expect(releaseApproval(root).status).toBe(409);
  expect(
    await checkAfterMerge(root, { ok: true, commit: head }, async () =>
      diagnosticRun({ state: 'passed' }),
    ),
  ).toMatchObject({ ok: true, commit: head });
  expect(releaseApproval(root).status).toBe(201);
}, 60_000);

it('a passing manual Snapshot after a revert proves the new HEAD without any revert parser or owed list', async () => {
  const { root, tree } = product(true);
  const file = 'plan/changes/C-001-first.md';
  put(
    tree,
    file,
    readFileSync(join(tree, file), 'utf8').replace(
      'pnpm ape prototype snapshot',
      'pnpm ape prototype snapshot --scene missing-scene',
    ),
  );
  commit(tree);
  const merged = await mergeOne(root, 'C-001', tools);
  if (!merged.ok) throw new Error('Fixture merge refused');
  expect(
    (
      await checkAfterMerge(
        root,
        merged,
        async () => diagnosticRun({ state: 'failed', output: 'missing-scene' }),
        undefined,
        'C-001',
      )
    ).ok,
  ).toBe(false);
  git(root, 'revert', '-m', '1', '--no-edit', merged.commit);
  const head = git(root, 'rev-parse', 'HEAD');
  const start = vi.fn(() => {
    const process = child();
    queueMicrotask(() => done(process, snapshot));
    return process;
  });
  const ui = await studio(root, start);
  try {
    expect((await ui.post('/api/run', { id: 'snapshot' })).status).toBe(202);
    expect(start).toHaveBeenCalledOnce();
    expect(start.mock.calls[0]).toMatchObject([
      {
        program: 'ape',
        args: ['prototype', 'snapshot', '--scene-timeout', '120', '--own-first', '--json'],
        validationCommit: head,
      },
      root,
    ]);
    expect(readSnapshotEvidence(root)).toMatchObject({
      state: 'record',
      evidence: { commit: head, result: 'passed' },
    });
    expect(releaseApproval(root).status).toBe(201);
  } finally {
    await ui.close();
  }
}, 40_000);
