import { type PrototypeVersions, prototypeVersionsSchema } from '@buffcore/contracts/approvals';
import { ApprovalRefusal } from '../approval-rules.ts';
import { readVersions as readLegacyVersions } from './legacy-versions.ts';
import { t } from './messages.ts';
import { milestoneGit } from './milestone-git.ts';
import { changeMilestone, milestoneContext, planSource } from './milestone-membership.ts';
import { resolveMilestone } from './milestone-versions.ts';
import { resolveVersions } from './resolve-versions.ts';

export { readMilestoneVersions } from './milestone-versions.ts';

/** Library metadata reader. Callers use the legacy reader's AP1.1 refusal instead. */
export function loadVersions(root: string, change: string, ref?: string) {
  if (!/^C-\d{3,}$/.test(change)) throw new ApprovalRefusal(t('prototype.unknown', { change }));
  const milestone = changeMilestone(planSource(root), change);
  if (milestone)
    return resolveVersions(change, {
      milestone: resolveMilestone(root, change, milestone, ref, milestoneContext(root)),
    });
  if (!ref) return resolveVersions(change, { legacy: readLegacyVersions(root, change) });
  const path = `prototype/versions/${change}.json`;
  const record: PrototypeVersions = prototypeVersionsSchema.parse(
    JSON.parse(milestoneGit(root, ['show', `${ref}:./${path}`]).toString('utf8')),
  );
  if (record.change !== change) throw new Error(t('prototype.record', { change }));
  return resolveVersions(change, { legacy: record });
}
