import { randomBytes } from 'node:crypto';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { t } from '../change-merge.en.ts';
import { lockPath } from '../change-merge.ts';
import { releaseArtifact } from './approval-artifact.ts';
import {
  type ApprovalArtifact,
  type ApprovalContext,
  artifactCurrent,
  authorityFor,
  authorityRefusal,
  judge,
} from './approval-authority.ts';
import { t as checkT } from './command-environment.en.ts';
import type { CommandSpec } from './commands.ts';
import { releaseHolds, releaseT } from './release-approval.ts';
import type { UiAnswer, UiRequest } from './routes.ts';
import type { Runner } from './runner.ts';
import { type SnapshotTarget, snapshotProblem, snapshotTarget } from './snapshot-evidence.ts';
import { snapshotGateText } from './snapshot-view.ts';

/** What a release writes in the merge lock: merges refused meanwhile say a release is deploying. */
export const RELEASE_LOCK = 'release';

/**
 * Remove the lock only while it is still this release's: a person may have deleted it (a refusal
 * names the file), and a merge may hold it since. Never throws, so a run's end can't crash `ape ui`.
 */
export function freeReleaseLock(path: string, token: string): void {
  try {
    if (readFileSync(path, 'utf8') === token) unlinkSync(path);
  } catch {
    // Gone already, or unreadable: nothing of this release's to remove.
  }
}

/** Keep HEAD still across the approval check and the child's later read in prepareDeploy. */
export async function runRelease(
  runner: Runner,
  id: string,
  spec: CommandSpec,
  request?: Pick<UiRequest, 'identity' | 'approval'>,
): Promise<UiAnswer> {
  const path = await lockPath(runner.cwd);
  const token = `${RELEASE_LOCK}:${randomBytes(6).toString('hex')}`;
  try {
    writeFileSync(path, token, { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      return { status: 409, body: { error: t('change.merge.locked', { path }) } };
    throw error;
  }
  let started = false;
  try {
    let target: SnapshotTarget;
    try {
      target = snapshotTarget(runner.cwd);
      const problem = snapshotProblem(target);
      if (problem)
        return { status: 409, body: { error: snapshotGateText(target.commit, problem) } };
    } catch {
      return { status: 409, body: { error: checkT('checks.snapshot.definition') } };
    }
    const context = request && authorityFor(request);
    if (context) {
      const refusal = await hostReleaseGate(target, context);
      if (refusal) return refusal;
    } else if (!releaseHolds(target.root))
      return { status: 409, body: { error: releaseT('ui.release.required') } };
    started = runner.run(id, { ...spec, cwd: target.root }, () => freeReleaseLock(path, token));
    return started
      ? { status: 202, body: { ok: true } }
      : { status: 409, body: { error: releaseT('ui.release.running') } };
  } finally {
    if (!started) freeReleaseLock(path, token);
  }
}

async function hostReleaseGate(
  target: SnapshotTarget,
  context: ApprovalContext,
): Promise<UiAnswer | undefined> {
  let artifact: ApprovalArtifact | undefined;
  const resolve = () => {
    const current = releaseArtifact(target.root);
    if (current.commit !== target.commit) throw new Error();
    artifact ??= current;
    return current;
  };
  const answer = await judge(context, resolve, 'check');
  if (!answer.allowed) return authorityRefusal(answer.code);
  if (!answer.approval) return authorityRefusal('approval_authority_invalid');
  if (!artifactCurrent(artifact, resolve)) return authorityRefusal('approval_artifact_changed');
  try {
    const problem = snapshotProblem(target);
    if (problem) return { status: 409, body: { error: snapshotGateText(target.commit, problem) } };
  } catch {
    return { status: 409, body: { error: checkT('checks.snapshot.definition') } };
  }
}
