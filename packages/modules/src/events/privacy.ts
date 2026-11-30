import type { InferEntity } from '@buffcore/db';
import type { Contribution, Ctx, PrivacyDeletion, RetentionDays } from '@buffcore/server';
import {
  type AccountDeletion,
  type AccountPeople,
  onDeleteAccount,
  onDeleteSubject,
  onExportAccount,
  onRetention,
  privacySubjects,
  type SubjectDeletion,
} from '../privacy/index.ts';
import { daysAgo, forgetOf, peopleOf } from '../shared/privacy.ts';
import { Event } from './entities.ts';

/**
 * The events module's part of privacy requests (PRIVACY_SECURITY.md). An export lists the events
 * of the account, its members and its subjects (a profile). Events stay after a deletion,
 * anonymous: in every event that names a deleted person (as its account, subject, app install or
 * actor), its account, a subject of a person's type (`privacySubjects`: a profile), its app
 * install and a person actor become the request's anonymous ID, so an event about a deleted child
 * no longer leads to its family; the deleted IDs inside props are replaced too. Events older than
 * the product's period (25 months by default) go.
 */

const toExport = (e: InferEntity<typeof Event>) => ({
  name: e.name,
  at: e.at,
  actorKind: e.actorKind,
  subject: e.subjectType ? { type: e.subjectType, id: e.subjectId } : null,
  sessionId: e.sessionId ?? null,
  surface: e.surface,
  platform: e.platform,
  appVersion: e.appVersion,
  locale: e.locale,
  props: e.props,
});

async function exportEvents(ctx: Ctx, people: AccountPeople) {
  const { accountId, subjects } = people;
  const about = Object.entries(subjects).map(([type, ids]) => ({
    subjectType: type,
    subjectId: { $in: [...ids] },
  }));
  const rows = await ctx.em.find(
    Event,
    { $or: [{ accountId }, ...about, { actorId: { $in: peopleOf(people) } }] },
    { orderBy: { at: 'asc' } },
  );
  return rows.length ? { json: { 'events/events.json': rows.map(toExport) } } : {};
}

/** Actor kinds that are staff's or machines'; every other actor is a person, re-keyed. */
const NOT_PEOPLE = ['operator', 'client', 'agent', 'system'];

async function forgetEvents(
  ctx: Ctx,
  subject: SubjectDeletion | AccountDeletion,
): Promise<PrivacyDeletion> {
  const { ids, anonymousId: anon, pattern } = forgetOf(subject);
  const personTypes = [...privacySubjects.entries(ctx.app).keys()];
  await ctx.em.execute(
    `update events set
       account_id = case when account_id is null then null else ?::uuid end,
       subject_id = case when subject_type = any(array[?]::text[])
         or subject_id = any(array[?]::text[]) then ? else subject_id end,
       actor_id = case when actor_kind <> all(array[?]::text[])
         or actor_id = any(array[?]::text[]) then ? else actor_id end,
       props = regexp_replace((case when props->>'deviceId' is null then props
         else jsonb_set(props, '{deviceId}', to_jsonb(?::text)) end)::text, ?, ?, 'g')::jsonb
     where account_id = any(array[?]::uuid[]) or subject_id = any(array[?]::text[])
       or props->>'deviceId' = any(array[?]::text[]) or actor_id = any(array[?]::text[])`,
    [anon, personTypes, ids, anon, NOT_PEOPLE, ids, anon, anon, pattern, anon, ids, ids, ids, ids],
  );
  return {};
}

async function expireEvents(ctx: Ctx, days: RetentionDays): Promise<void> {
  await ctx.em.nativeDelete(Event, { at: { $lt: daysAgo(days.events) } });
}

export const eventsPrivacy: Contribution[] = [
  onExportAccount.add(exportEvents),
  onDeleteSubject.add(forgetEvents),
  onDeleteAccount.add(forgetEvents),
  onRetention.add(expireEvents),
];
