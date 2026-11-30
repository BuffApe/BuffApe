import type { Contribution, Ctx, PrivacyDeletion } from '@buffcore/server';
import {
  type AccountDeletion,
  type AccountPeople,
  onDeleteAccount,
  onDeleteSubject,
  onExportAccount,
  onRetention,
  type SubjectDeletion,
} from '../privacy/index.ts';
import { daysAgo, forgetOf, peopleOf } from '../shared/privacy.ts';
import { ErrorEvent } from './entities.ts';
import { KEEP_DAYS } from './service.ts';

/**
 * Error tracking's part of privacy requests (PRIVACY_SECURITY.md). Messages are scrubbed when
 * captured; an occurrence names its person only as the actor. An export lists the errors the
 * account's members and its subjects (a profile) met; a deletion replaces a deleted actor, and the
 * deleted IDs in its tags, with the request's anonymous ID. Occurrences go after 30 days, even in
 * a group that never comes back (capturing trims only the group it adds to). Groups hold no person.
 */

async function exportErrors(ctx: Ctx, people: AccountPeople) {
  const rows = await ctx.em.find(
    ErrorEvent,
    { actorId: { $in: peopleOf(people) } },
    { orderBy: { at: 'asc' } },
  );
  const errors = rows.map((e) => ({
    at: e.at,
    source: e.source,
    where: e.where ?? null,
    release: e.release ?? null,
    message: e.message,
  }));
  return errors.length ? { json: { 'errors/errors.json': errors } } : {};
}

async function forgetErrors(
  ctx: Ctx,
  subject: SubjectDeletion | AccountDeletion,
): Promise<PrivacyDeletion> {
  const { ids, anonymousId: anon, pattern } = forgetOf(subject);
  await ctx.em.execute(
    `update error_events set actor_id = ?, tags = regexp_replace(tags::text, ?, ?, 'g')::jsonb
     where actor_id = any(array[?]::text[])`,
    [anon, pattern, anon, ids],
  );
  return {};
}

async function expireErrors(ctx: Ctx): Promise<void> {
  await ctx.em.nativeDelete(ErrorEvent, { at: { $lt: daysAgo(KEEP_DAYS) } });
}

export const errorsPrivacy: Contribution[] = [
  onExportAccount.add(exportErrors),
  onDeleteSubject.add(forgetErrors),
  onDeleteAccount.add(forgetErrors),
  onRetention.add(expireErrors),
];
