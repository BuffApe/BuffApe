import {
  type DeployCheckFailure,
  type DeployCheckResult,
  MAX_REPORTED_FAILURES,
} from '@buffcore/contracts/content';
import type { EntityManager } from '@buffcore/db';
import { emit } from '@buffcore/modules/events';
import type { Ctx } from '@buffcore/server';
import { blocksOf } from '../blocks/registry.ts';
import { kindSchema, recordKinds } from '../records/kinds.ts';
import { checkVersion, FIRST, readBatch, unknownKind } from './versions.ts';

/** How many versions are read and checked at a time. */
export const BATCH = 200;

export interface CheckOptions {
  /** This release (`APE_RELEASE`): the one whose blocks the bodies are checked against. */
  release: string;
  /**
   * The owner's `--accept-newer-content`: records saved by a newer release (`newer_version`,
   * `unknown_type`, an unknown kind) are warnings, not refusals, so an older release can go back.
   * Upgrade problems refuse anyway.
   */
  acceptNewer?: boolean;
  batchSize?: number;
  /** A dry run (the studio's): no `content_deploy_refused` event. */
  quiet?: boolean;
  /** Sees every refused version, past the report's cap (the studio counts them per block). */
  each?: (failure: DeployCheckFailure) => void;
}

/** Count a failing version as a refusal, or a warning when the owner accepts newer content. */
function tally(result: DeployCheckResult, failure: DeployCheckFailure, options: CheckOptions) {
  const warn = Boolean(options.acceptNewer) && failure.newer;
  if (!warn) options.each?.(failure);
  const list = warn ? result.warnings : result.failures;
  if (warn) result.warned++;
  else result.failing++;
  if (list.length < MAX_REPORTED_FAILURES) list.push(failure);
}

/** Every version, a batch at a time, in ID order: each checked against this release, and counted. */
async function checkAll(
  ctx: Ctx,
  em: EntityManager,
  options: CheckOptions & { batchSize: number },
  result: DeployCheckResult,
) {
  const size = options.batchSize;
  const kinds = recordKinds.entries(ctx.app);
  const blocks = blocksOf(ctx.app);
  for (let after = FIRST; ; ) {
    const rows = await readBatch(em, [...kinds.keys()], after, size);
    for (const row of rows) {
      result.checked++;
      const def = kinds.get(row.kind);
      if (!def) {
        tally(result, unknownKind(row), options);
        continue;
      }
      const found = checkVersion(blocks, def, kindSchema(ctx.app, def), row);
      for (const type of found.types) result.usage[type] = (result.usage[type] ?? 0) + 1;
      if (found.ok) {
        if (found.upgraded) result.upgraded++;
        continue;
      }
      tally(result, found.failure, options);
    }
    if (rows.length < size) return;
    after = (rows.at(-1) as { id: string }).id;
  }
}

/**
 * The deploy's check over every published and draft version of every record kind (contract 1),
 * against this release's blocks and fields. It only reads: one read-only, repeatable-read
 * transaction gives it a consistent snapshot, read in batches of `batchSize` versions so memory
 * stays small on a large site, with no locks and no writes. `upgraded` counts the versions this
 * release will upgrade as they are read and saved; nothing is upgraded here. A refusal emits
 * `content_deploy_refused`, after the snapshot, unless the run is `quiet`.
 */
export async function checkRelease(ctx: Ctx, options: CheckOptions): Promise<DeployCheckResult> {
  const result: DeployCheckResult = {
    passed: true,
    release: options.release,
    checked: 0,
    upgraded: 0,
    usage: {},
    failures: [],
    failing: 0,
    warnings: [],
    warned: 0,
  };
  await ctx.em.transactional(async (em) => {
    await em.execute('set transaction isolation level repeatable read, read only');
    await checkAll(ctx, em, { ...options, batchSize: options.batchSize ?? BATCH }, result);
  });
  result.passed = result.failing === 0;
  if (!result.passed && !options.quiet) {
    const [first] = result.failures as [DeployCheckFailure];
    const reason = first.unknownKind
      ? 'unknown_kind'
      : (first.problems[0]?.problem ?? 'invalid_fields');
    await emit(ctx, 'content_deploy_refused', {
      props: { checked: result.checked, failing: result.failing, reason },
    });
  }
  return result;
}
