// The deploy's check over live records (contract 1): read only. `ape publish check` and the
// deploy find it through the `publish.release` registry, so the CLI needs no dependency on this
// package: a product without publish has nothing to check.
import type { DeployCheckResult } from '@buffcore/contracts/content';
import { type Contribution, type Ctx, registry } from '@buffcore/server';
import { type CheckOptions, checkRelease } from './run.ts';

export { BATCH, type CheckOptions, checkRelease } from './run.ts';

/** What the CLI calls. */
export interface ReleaseChecks {
  check(ctx: Ctx, options: CheckOptions): Promise<DeployCheckResult>;
}

/** Where the CLI finds it: one entry, `publish`. */
export const releaseChecks = registry<ReleaseChecks>('publish.release');

/** Publish's entry, for its `contributes`. */
export const releaseCheck: Contribution = releaseChecks.add({ publish: { check: checkRelease } });
