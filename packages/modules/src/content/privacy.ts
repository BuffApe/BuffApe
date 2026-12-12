import type { Contribution, Ctx, PrivacyDeletion } from '@buffcore/server';
import {
  type AccountDeletion,
  onDeleteAccount,
  onDeleteSubject,
  type SubjectDeletion,
} from '../privacy/index.ts';
import { forgetOf } from '../shared/privacy.ts';

/**
 * Content's part of privacy requests (PRIVACY_SECURITY.md). Content is the product's, not a
 * person's: it stays, and so does who made and approved each version, but a deleted person's ID
 * there (product code may write content as a member) becomes the request's anonymous ID. Nothing
 * is exported or expires.
 */

async function forgetAuthors(
  ctx: Ctx,
  subject: SubjectDeletion | AccountDeletion,
): Promise<PrivacyDeletion> {
  const { ids, anonymousId: anon } = forgetOf(subject);
  await ctx.em.execute(
    `update content_versions set
       created_by = case when created_by = any(array[?]::text[]) then ? else created_by end,
       updated_by = case when updated_by = any(array[?]::text[]) then ? else updated_by end
     where created_by = any(array[?]::text[]) or updated_by = any(array[?]::text[])`,
    [ids, anon, ids, anon, ids, ids],
  );
  await ctx.em.execute(
    `update content_sets set
       created_by = case when created_by = any(array[?]::text[]) then ? else created_by end,
       approved_by = case when approved_by = any(array[?]::text[]) then ? else approved_by end
     where created_by = any(array[?]::text[]) or approved_by = any(array[?]::text[])`,
    [ids, anon, ids, anon, ids, ids],
  );
  return {};
}

export const contentPrivacy: Contribution[] = [
  onDeleteSubject.add(forgetAuthors),
  onDeleteAccount.add(forgetAuthors),
];
