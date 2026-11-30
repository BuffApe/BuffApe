import type { AutoChoice } from '@buffcore/contracts/workbench';
import { defaultMergeTools } from '../change-merge.ts';
import { readVersions } from '../prototype/versions.ts';
import { primeRecordLocation, readAutoChoices, recordKnown } from './autopilot-records.ts';
import { readBrandApproval } from './brand-approval.ts';

/** Stop presenting an old agent choice when a person has replaced its artifact. */
export async function autoChoiceFacts(
  root: string,
  hostedAuthority = false,
): Promise<AutoChoice[] | undefined> {
  // The record's place is read without blocking first; unknown after that means no choices are shown.
  if (!recordKnown(root)) await primeRecordLocation(root);
  if (!recordKnown(root)) return undefined;
  const choices = readAutoChoices(root);
  if (!choices) return undefined;
  const visible: AutoChoice[] = [];
  for (const choice of choices) {
    try {
      if (hostedAuthority && ['brand', 'prototype'].includes(choice.step)) {
        // Historical attribution only: studio-routes must supply the host's current projection.
      } else if (choice.step === 'brand') {
        const signature = readBrandApproval(root)?.signatures[0];
        if (
          signature?.agent !== choice.agent ||
          signature.by !== choice.by ||
          !signature.fingerprint.startsWith(`${choice.direction}:`)
        )
          continue;
      } else if (choice.step === 'prototype') {
        if (!choice.change) continue;
        const record = readVersions(root, choice.change);
        const signature = record.approved?.approval.signatures[0];
        if (
          record.approved?.version !== choice.version ||
          signature?.agent !== choice.agent ||
          signature.by !== choice.by
        )
          continue;
      } else if (choice.step === 'merge') {
        await defaultMergeTools.git(root, [
          'merge-base',
          '--is-ancestor',
          choice.commit,
          'refs/heads/main',
        ]);
      } else {
        const file = choice.step === 'plan' ? 'plan/roadmap.md' : `plan/${choice.step}.md`;
        await defaultMergeTools.git(root, ['diff', '--quiet', choice.commit, '--', file]);
      }
      visible.push(choice);
    } catch {
      /* Unreadable or replaced artifacts are not current choices. */
    }
  }
  return visible;
}
