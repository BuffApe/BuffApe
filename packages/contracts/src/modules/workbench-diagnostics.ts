import { z } from 'zod';

export const snapshotAccessSentenceSchema = z.enum([
  'prototype.snapshotGitAccess',
  'prototype.snapshotLockAccess',
  'prototype.snapshotDataAccess',
  'prototype.portAccess',
  'prototype.browserAccess',
]);
export type SnapshotAccessSentence = z.infer<typeof snapshotAccessSentenceSchema>;

/** Closed diagnostic vocabulary: arbitrary process text has no top-level field. */
export const diagnosticSentenceSchema = z.enum([
  'ui.snapshot.failed.problems',
  'ui.snapshot.failed.empty',
  'ui.snapshot.failed.keptScene',
  'ui.snapshot.failed.timeout',
  'ui.snapshot.failed.output',
  'ui.snapshot.failed.servers',
  'ui.snapshot.failed.evidence',
  'ui.snapshot.failed.evidence.open',
  'ui.compare.failed',
  'ui.compare.output',
  'ui.compare.notVersion',
  'ui.compare.unknownChange',
  'ui.compare.noVersion',
  'ui.compare.noFromSnapshot',
  'ui.compare.noToSnapshot',
  'ui.compare.noCheckoutSnapshot',
  'ui.compare.noGit',
  'ui.compare.unexpected',
  'prototype.milestonePending',
  'prototype.checkoutChanged',
  ...snapshotAccessSentenceSchema.options,
  'ui.checks.failed',
  'checks.snapshot.aborted',
  'checks.snapshot.noRunner',
  'checks.snapshot.noReason',
  'ui.snapshot.lock.failed',
  'ui.snapshot.stopped',
  'ui.snapshot.shutdown',
  'ui.snapshot.sourceChanged',
  'change.merge.locked',
  'change.merge.releasing',
]);
export const safeDiagnosticsSchema = z
  .strictObject({
    findings: z
      .array(
        z
          .strictObject({
            path: z.string(),
            line: z.number().int().positive().optional(),
            message: z.string(),
          })
          .readonly(),
      )
      .readonly(),
    subjects: z.array(z.string()).readonly().optional(),
    checks: z
      .array(
        z.strictObject({ command: z.string(), lines: z.array(z.string()).readonly() }).readonly(),
      )
      .readonly()
      .optional(),
    notice: z.enum(['checks', 'afterMerge']).optional(),
    total: z.number().int().nonnegative(),
    sentence: diagnosticSentenceSchema.optional(),
    version: z.number().int().positive().optional(),
  })
  .readonly()
  .brand<'SafeDiagnostics'>();
export type SafeDiagnostics = z.infer<typeof safeDiagnosticsSchema>;
export type DiagnosticSentence = z.infer<typeof diagnosticSentenceSchema>;
