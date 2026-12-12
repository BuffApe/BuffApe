// A block's change: its code is at a newer version than some stored records hold. The studio runs
// the deploy's own check (`checkRelease`, CT4) on this computer's development data and shows, for
// each such block, how many records upgrade cleanly and which the deploy would refuse. Production
// is checked again at deploy (`ape publish check`), read-only, before anything restarts. `passed` is
// the whole check's verdict: a block with no failures of its own still waits on the others.
import type { DeployCheckFailure } from '@buffcore/contracts/content';
import type { Ctx } from '@buffcore/server';
import { checkRelease } from '../check/run.ts';
import type { StudioBreak, StudioChange } from './types.ts';

/** The release name the studio's check runs under: this computer's code. */
export const STUDIO_RELEASE = 'development';

/** The most records a block's change lists; its count is every one. */
export const SHOWN = 50;

function breakOf(failure: DeployCheckFailure, type: string): StudioBreak | undefined {
  const problem = failure.problems.find((p) => p.type === type);
  if (!problem) return undefined;
  const issue = problem.issues?.[0];
  return {
    itemId: failure.itemId,
    path: failure.path,
    state: failure.state,
    problem: problem.problem,
    ...(issue ? { where: `body[${problem.index}].settings.${issue.path}` } : {}),
    ...(issue?.message ? { detail: issue.message } : {}),
  };
}

/**
 * The check's verdict for every block stored at an older version (`older`: the oldest stored
 * version and how many versions hold one), or nothing when no block is behind its code.
 */
export async function blockChanges(
  ctx: Ctx,
  older: ReadonlyMap<string, { from: number; total: number }>,
  current: ReadonlyMap<string, number>,
): Promise<Map<string, StudioChange>> {
  const changes = new Map<string, StudioChange>();
  if (!older.size) return changes;
  // Every refused version is counted for each block type it fails on, past the report's cap; a
  // dry run, so no refusal event is emitted for the studio's read.
  const found = new Map<string, { failing: number; breaking: StudioBreak[] }>();
  const each = (failure: DeployCheckFailure) => {
    for (const type of new Set(failure.problems.map((p) => p.type))) {
      if (!older.has(type)) continue;
      const entry = found.get(type) ?? { failing: 0, breaking: [] };
      entry.failing++;
      const shown = entry.breaking.length < SHOWN && breakOf(failure, type);
      if (shown) entry.breaking.push(shown);
      found.set(type, entry);
    }
  };
  const result = await checkRelease(ctx, { release: STUDIO_RELEASE, quiet: true, each });
  const checkedAt = new Date().toISOString();
  for (const [type, { from, total }] of older) {
    const { failing, breaking } = found.get(type) ?? { failing: 0, breaking: [] };
    changes.set(type, {
      from,
      to: current.get(type) ?? from,
      total,
      breaking,
      failing,
      passed: result.passed,
      checkedAt,
    });
  }
  return changes;
}
