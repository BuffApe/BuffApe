import { expect, it } from 'vitest';
import {
  mergeHoldBodySchema,
  mergePreviewParamsSchema,
  mergePreviewSchema,
  workFactsSchema,
} from './workbench-work.ts';

const work = { worktrees: [], clashes: [], merging: null };
const merge = {
  change: 'C-001',
  head: 'a'.repeat(40),
  kind: 'waiting',
  at: '2026-11-12T10:00:00.000Z',
  detail: 'Waiting for the host to merge.',
};

it('accepts old work facts and the derived merge entries, each for one change', () => {
  expect(workFactsSchema.parse(work)).toEqual(work);
  expect(workFactsSchema.parse({ ...work, merges: [merge] }).merges).toEqual([merge]);
  expect(workFactsSchema.parse({ ...work, merges: [{ ...merge, again: true }] }).merges).toEqual([
    { ...merge, again: true },
  ]);
  expect(workFactsSchema.safeParse({ ...work, merges: [{ ...merge, again: false }] }).success).toBe(
    false,
  );
  expect(workFactsSchema.safeParse({ ...work, merges: [{ ...merge, change: 'x' }] }).success).toBe(
    false,
  );
  expect(workFactsSchema.safeParse({ ...work, merges: [{ ...merge, kind: 'held' }] }).success).toBe(
    false,
  );
  expect(workFactsSchema.safeParse({ ...work, merges: [{ ...merge, extra: 1 }] }).success).toBe(
    false,
  );
});

it('validates a preview, its scoped change and the hold setting while accepting old work facts', () => {
  const checks = { commands: ['pnpm verify'], more: 1 };
  const preview = {
    change: 'C-001',
    filesChanged: 1024,
    behind: 2,
    merge: 'conflict',
    held: true,
    busy: false,
    checks: { before: checks, after: checks },
  };
  expect(mergePreviewSchema.parse(preview)).toEqual(preview);
  expect(mergePreviewSchema.parse({ ...preview, limited: true }).limited).toBe(true);
  expect(mergePreviewSchema.safeParse({ ...preview, limited: false }).success).toBe(false);
  expect(mergePreviewSchema.safeParse({ ...preview, filesChanged: -1 }).success).toBe(false);
  expect(mergePreviewSchema.safeParse({ ...preview, merge: 'ready' }).success).toBe(false);
  expect(
    mergePreviewSchema.safeParse({
      ...preview,
      checks: { before: { commands: Array(21).fill('check'), more: 0 }, after: checks },
    }).success,
  ).toBe(false);
  expect(mergePreviewParamsSchema.safeParse({ change: 'C-001/another' }).success).toBe(false);
  expect(mergeHoldBodySchema.parse({ held: false })).toEqual({ held: false });
  expect(mergeHoldBodySchema.safeParse({ held: 'off' }).success).toBe(false);
  expect(mergeHoldBodySchema.safeParse({ held: true, agent: 'codex' }).success).toBe(false);
  expect(workFactsSchema.parse({ ...work, autopilotMergeHeld: true })).toMatchObject({
    autopilotMergeHeld: true,
  });
  expect(workFactsSchema.parse(work)).toEqual(work);
  const tree = {
    change: 'C-001',
    branch: 'change/C-001-notes',
    path: '/fixture',
    ahead: 1,
    behind: 2,
    dirty: 0,
    merge: 'clean',
    revision: 'base:tip',
  };
  expect(workFactsSchema.parse({ ...work, worktrees: [tree] }).worktrees).toEqual([tree]);
});
