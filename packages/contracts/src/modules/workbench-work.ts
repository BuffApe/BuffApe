import { z } from 'zod';
import { autoChoicesSchema } from './workbench-autopilot.ts';

const mergeState = z.enum(['clean', 'conflict', 'merged', 'unknown']);
const count = z.number().int().nonnegative();
export const mergeHoldBodySchema = z.strictObject({ held: z.boolean() });
export const mergePreviewParamsSchema = z.strictObject({ change: z.string().regex(/^C-\d{3,}$/) });
const previewChecks = z.object({ commands: z.array(z.string().max(512)).max(20), more: count });
export const mergePreviewSchema = z.object({
  change: mergePreviewParamsSchema.shape.change,
  filesChanged: count,
  behind: count,
  merge: mergeState,
  held: z.boolean(),
  busy: z.boolean(),
  checks: z.object({ before: previewChecks, after: previewChecks }).nullable(),
  limited: z.literal(true).optional(),
});
export type MergePreview = z.infer<typeof mergePreviewSchema>;

/** Read-only Git facts for the studio's Work page. */
export const workFactsSchema = z.object({
  worktrees: z.array(
    z.object({
      change: z.string(),
      branch: z.string(),
      path: z.string(),
      ahead: z.number().int(),
      behind: z.number().int(),
      merge: mergeState,
      dirty: z.number().int(),
      revision: z.string().optional(),
      /** A merged worktree the last sweep kept: in use, or its removal failed. */
      kept: z.enum(['inUse', 'unknown']).optional(),
    }),
  ),
  /** Worktrees that are no change's (a builder's, say), shown read-only. Absent on older studios. */
  others: z.array(z.object({ path: z.string(), branch: z.string().optional() })).optional(),
  clashes: z.array(
    z.object({
      a: z.string(),
      b: z.string(),
      shared: z.array(z.string()),
      entities: z
        .array(z.object({ kind: z.enum(['screen', 'table', 'service']), name: z.string() }))
        .optional(),
    }),
  ),
  merging: z.string().nullable(),
  /** Absent on older studios. An unreadable hold is on. */
  autopilotMergeHeld: z.boolean().optional(),
  /** Each change's host merge, derived on every read from the record and Git; never stored. */
  merges: z
    .array(
      z.strictObject({
        change: z.string().regex(/^C-\d{3,}$/),
        head: z.string(),
        kind: z.enum(['waiting', 'merged', 'refused']),
        /** A wait that has outlasted the ask: an explicit Merge may ask the host once more. */
        again: z.literal(true).optional(),
        /** An Autopilot wait, which a person may withdraw; absent on a person's own merge. */
        automatic: z.literal(true).optional(),
        at: z.iso.datetime(),
        detail: z.string(),
      }),
    )
    .optional(),
  /** The studio's saved choices, including an automatic merge's exact revert command. */
  autopilot: autoChoicesSchema.optional(),
});
export type WorkFacts = z.infer<typeof workFactsSchema>;
