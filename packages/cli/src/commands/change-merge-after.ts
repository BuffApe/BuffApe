import { join } from 'node:path';
import { type MergeResult, type MergeTools, refuse } from './change-merge.ts';
import { dirty } from './change-merge-clean.ts';
import { boundedTail, failedChecks, type MergeFailure } from './change-merge-failure.ts';
import { refusing } from './merge-check.ts';

/** The source check must finish without editing the checkout or changing its pinned tip. */
export async function checkMergeSource(
  path: string,
  change: string,
  offset: string,
  tip: string,
  { git, check }: MergeTools,
): Promise<MergeResult | undefined> {
  let failure: MergeFailure | undefined;
  if (!(await check(join(path, offset), change, undefined, undefined, (f) => (failure = f))))
    return failedChecks('before', failure);
  if ((await dirty(path, git, offset)) || tip !== (await git(path, ['rev-parse', 'HEAD'])))
    return refuse('checks', 'change.merge.before');
}

/**
 * Run the change's checks on the merged commit, in its temporary checkout: the refusal says which
 * step stopped (a named check, a checker that could not start, files the checks changed), or
 * nothing when they pass. The checkout is bare Git: a product's packages come from main's folders
 * above it, so a package the branch added is not there.
 */
export async function checkMerged(
  path: string,
  change: string,
  offset: string,
  commit: string,
  tools: MergeTools,
): Promise<MergeResult | undefined> {
  const { git, check } = tools;
  let failure: MergeFailure | undefined;
  if (!(await check(join(path, offset), change, undefined, undefined, (f) => (failure = f))))
    return failedChecks('after', failure);
  const status = await git(path, ['status', '--porcelain=v1', '--untracked-files=all']);
  if (status || commit !== (await git(path, ['rev-parse', 'HEAD'])))
    return failedChecks('after', {
      kind: 'changed',
      tail: boundedTail(status, refusing(join(path, offset))),
    });
}
