import {
  type MilestonePrototypeVersions,
  milestoneKeySchema,
  milestonePrototypeVersionsSchema,
} from '@buffcore/contracts/approvals';
import { parse } from 'yaml';
import { ApprovalRefusal } from '../approval-rules.ts';
import { t } from './messages.ts';
import {
  MilestoneVersionRefusal,
  milestoneContext,
  milestoneRefusal,
  readMilestoneMembership,
} from './milestone-membership.ts';

/** JSON that the YAML pass also accepts: no duplicate keys. */
export function milestoneJson(text: string): unknown {
  const value: unknown = JSON.parse(text);
  parse(text);
  return value;
}

/** Read every history entry and rederive its covers; an invalid historical grant stays closed. */
export function readMilestoneVersions(
  root: string,
  milestone: string,
  ref?: string,
  context = milestoneContext(root),
) {
  if (!milestoneKeySchema.safeParse(milestone).success)
    milestoneRefusal(milestone, t('prototype.milestoneKey'));
  const source = context.source(ref);
  const directory = 'prototype/versions/milestones';
  const path = `${directory}/${milestone}.json`;
  let record: MilestonePrototypeVersions;
  try {
    const files = source.files(directory).filter((file) => file.toLowerCase().endsWith('.json'));
    if (!files.includes(path)) milestoneRefusal(milestone, t('prototype.milestoneMissing'));
    for (const file of files) {
      const value = milestoneJson(source.read(file)) as { milestone?: unknown } | null;
      if (value?.milestone === milestone && file !== path)
        milestoneRefusal(milestone, t('prototype.milestoneDuplicate'));
    }
    record = milestonePrototypeVersionsSchema.parse(milestoneJson(source.read(path)));
    if (record.milestone !== milestone) milestoneRefusal(milestone, t('prototype.milestoneRecord'));
  } catch (error) {
    if (error instanceof ApprovalRefusal) throw error;
    return milestoneRefusal(milestone, t('prototype.milestoneRecord'));
  }
  const memberships = record.versions.map((version) => {
    const membership = context.membership(milestone, version.commit);
    if (JSON.stringify(version.covers) !== JSON.stringify(membership.covers))
      milestoneRefusal(milestone, t('prototype.milestoneCovers'));
    const approval = version.approval;
    if (
      approval &&
      (approval.kind !== 'prototype' ||
        approval.signatures.some(
          (signature) =>
            signature.commit !== version.commit ||
            signature.fingerprint !== `${version.report}:${version.data}:${version.design}`,
        ))
    )
      milestoneRefusal(milestone, t('prototype.milestoneApproval'));
    return membership;
  });
  return { record, memberships };
}

export function resolveMilestone(
  root: string,
  change: string,
  milestone: string,
  ref: string | undefined,
  context: ReturnType<typeof milestoneContext>,
) {
  const { record, memberships } = readMilestoneVersions(root, milestone, ref, context);
  let live: ReturnType<typeof readMilestoneMembership>;
  try {
    live = readMilestoneMembership(context.source(), milestone);
  } catch (error) {
    if (error instanceof ApprovalRefusal) throw error;
    return milestoneRefusal(milestone, t('prototype.milestoneRoadmap'));
  }
  const eligible = record.versions.filter((version, index) => {
    const frozen = memberships[index];
    if (!frozen) return false;
    const member = frozen.members.find((entry) => entry.change.id === change);
    const current = live.members.find((entry) => entry.change.id === change);
    return (
      JSON.stringify(live.covers) === JSON.stringify(frozen.covers) &&
      member &&
      member.change.file === current?.change.file &&
      member.text === current.text &&
      context.history(milestone, version.commit, change)
    );
  });
  if (record.versions.length && !eligible.length)
    throw new MilestoneVersionRefusal(t('prototype.milestoneNext', { change, milestone }));
  return {
    change,
    milestone,
    versions: record.versions.map(({ approval: _approval, ...version }) => version),
  };
}
