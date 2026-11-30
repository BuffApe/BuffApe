import type { Contribution, Ctx, PrivacyDeletion } from '@buffcore/server';
import {
  type AccountDeletion,
  onDeleteAccount,
  onDeleteSubject,
  type SubjectDeletion,
} from '../privacy/index.ts';
import { forgetOf } from '../shared/privacy.ts';

/**
 * Generation's part of privacy requests (PRIVACY_SECURITY.md). A run is authoring work: it stays,
 * but a deleted person's ID as who started it becomes the request's anonymous ID. Its input is
 * the kind's (authoring never receives a person's data). Nothing is exported or expires.
 */

async function forgetStarters(
  ctx: Ctx,
  subject: SubjectDeletion | AccountDeletion,
): Promise<PrivacyDeletion> {
  const { ids, anonymousId: anon } = forgetOf(subject);
  await ctx.em.execute(
    'update generation_runs set started_by = ? where started_by = any(array[?]::text[])',
    [anon, ids],
  );
  return {};
}

export const generationPrivacy: Contribution[] = [
  onDeleteSubject.add(forgetStarters),
  onDeleteAccount.add(forgetStarters),
];
