import { existsSync } from 'node:fs';
import { approvalHolds } from '@buffcore/contracts/approvals';
import type { Chat } from '@buffcore/contracts/workbench';
import { approvalRule } from '../../approval-rules.ts';
import { needsPrototype } from '../../change-screens.ts';
import { t } from '../../prototype/messages.ts';
import { MilestoneVersionsPending, requireLegacyChange } from '../../prototype/milestone-key.ts';
import { newerWaits } from '../../prototype/supersede.ts';
import { approvedVersion, readVersions } from '../../prototype/versions.ts';
import { hostedVersions, prototypeArtifact } from '../approval-artifact.ts';
import { authorityFor, judge } from '../approval-authority.ts';
import { authorityVersion } from '../studio-versions.ts';
import type { TurnPerson } from './person.ts';
import { TranslatedChatError } from './prompt.ts';
import { workingTree, writesInChange } from './worktree.ts';

/** Its sentence reaches the chat as it is (chatErrorMessage shows a TranslatedChatError). */
export class CodingApprovalRefusal extends TranslatedChatError {
  constructor(change: string, message = t('prototype.noApproval', { change })) {
    super(message);
  }
}

function requireLegacyCoding(root: string, chat: Chat): void {
  const change = chat.change as string;
  requireLegacyChange(root, change);
  const tree = workingTree(root, chat);
  if (existsSync(tree)) requireLegacyChange(tree, change);
}

/**
 * Every chat that writes in a change's worktree (coding, tests, fixes) needs the approved current
 * prototype version, unless main commits that the change has no screens (change-screens.ts).
 * Re-read at launch, including resumed turns; an older approval cannot authorize the current
 * draft.
 */
export async function requireCodingApproval(root: string, chat: Chat, person?: TurnPerson) {
  if (!writesInChange(chat) || !chat.change) return;
  const change = chat.change;
  try {
    requireLegacyCoding(root, chat);
    // A change with no screens (its header says so) has no prototype to approve.
    if (!(await needsPrototype(root, change))) return;
    const readCurrent = () =>
      person?.approval
        ? authorityVersion(root, change).versions.at(-1)
        : readVersions(root, change).versions.at(-1);
    const current = readCurrent();
    if (!current) throw new Error();
    if (person?.approval) {
      const context = authorityFor(person);
      if (!context) throw new Error();
      const resolve = () => {
        const latest = readCurrent();
        if (JSON.stringify(latest) !== JSON.stringify(current)) throw new Error();
        return prototypeArtifact(root, change, current.version);
      };
      const answer = await judge(context, resolve, 'check');
      if (answer.allowed && answer.approval && approvalHolds(answer.approval, new Date())) return;
      // The same refusal; its words say when an earlier version is the one the host approved, and
      // count the newest version's signatures when the host has some.
      const held = (await hostedVersions(root, authorityVersion(root, change), context)).approved;
      const round = answer.allowed ? answer.approval : undefined;
      const pending = round && { version: current.version, approval: round };
      if (held && held.version < current.version)
        throw new CodingApprovalRefusal(
          change,
          newerWaits({ change, versions: [], ...(pending ? { pending } : {}) }, current.version),
        );
      throw new Error();
    }
    const approved = approvedVersion(root, change);
    const record = readVersions(root, change);
    const approval = record.approved?.approval;
    const rule = approvalRule(root, 'prototype');
    if (approved.version < current.version)
      throw new CodingApprovalRefusal(change, newerWaits(record, current.version));
    if (
      approved.version !== current.version ||
      !approval ||
      approval.kind !== 'prototype' ||
      !approvalHolds({ ...approval, ...(rule ? { rule } : {}) }, new Date())
    )
      throw new Error();
  } catch (error) {
    if (error instanceof CodingApprovalRefusal) throw error;
    throw new CodingApprovalRefusal(
      change,
      error instanceof MilestoneVersionsPending ? error.message : undefined,
    );
  }
}
