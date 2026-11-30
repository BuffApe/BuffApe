import { createHash } from 'node:crypto';
import type { App, Contribution, Ctx, PrivacyDeletion, RetentionDays } from '@buffcore/server';
import {
  type AccountDeletion,
  type AccountPeople,
  onDeleteAccount,
  onDeleteSubject,
  onExportAccount,
  onRetention,
  type SubjectDeletion,
} from '../privacy/index.ts';
import { forgetOf, peopleOf } from '../shared/privacy.ts';
import { AiCall } from './entities.ts';

/**
 * The ai module's part of privacy requests (PRIVACY_SECURITY.md). A call names its person only as
 * `person_ref`, a keyed hash of the `personId` it was given. Its payloads are the input, the
 * output, the steps (streamed calls, tool loops and agent runs) and the error; the row, its
 * tokens and its cost stay.
 *
 * - An export lists the calls about the account's members and subjects (a profile), without payloads: the
 *   person's own words are in the export of the module they came from, and an answer may be a
 *   safety check's.
 * - Deleting a person clears the payloads of the calls about them (by `person_ref`, or a deleted ID
 *   in `refs`) and replaces their reference and those IDs with the request's anonymous ID.
 * - Payloads older than the product's period (30 days by default) are cleared.
 */

/** How `logCall` stores the person a call is about: pseudonymous, keyed by the app's secret. */
export const personRef = (app: App, personId: string): string =>
  createHash('sha256').update(`${app.env.APE_AUTH_SECRET}:${personId}`).digest('hex').slice(0, 32);

async function exportCalls(ctx: Ctx, people: AccountPeople) {
  const refs = peopleOf(people).map((id) => personRef(ctx.app, id));
  const rows = await ctx.em.find(AiCall, { personRef: { $in: refs } }, { orderBy: { at: 'asc' } });
  const calls = rows.map((c) => ({
    at: c.at,
    purpose: c.purpose,
    provider: c.provider,
    model: c.model,
    status: c.status,
    locale: c.locale,
  }));
  return calls.length ? { json: { 'ai/calls.json': calls } } : {};
}

async function forgetCalls(
  ctx: Ctx,
  subject: SubjectDeletion | AccountDeletion,
): Promise<PrivacyDeletion> {
  const { ids, anonymousId: anon, pattern } = forgetOf(subject);
  const refs = ids.map((id) => personRef(ctx.app, id));
  await ctx.em.execute(
    `update ai_calls set input = null, output = null, steps = null, error = null,
       person_ref = case when person_ref = any(array[?]::text[]) then ? else person_ref end,
       refs = regexp_replace(refs::text, ?, ?, 'g')::jsonb
     where person_ref = any(array[?]::text[]) or refs::text ~ ?`,
    [refs, anon, pattern, anon, refs, pattern],
  );
  return {};
}

async function expirePayloads(ctx: Ctx, days: RetentionDays): Promise<void> {
  await ctx.em.execute(
    `update ai_calls set input = null, output = null, steps = null, error = null
     where at < now() - ? * interval '1 day'
       and (input is not null or output is not null or steps is not null or error is not null)`,
    [days.aiPayloads],
  );
}

export const aiPrivacy: Contribution[] = [
  onExportAccount.add(exportCalls),
  onDeleteSubject.add(forgetCalls),
  onDeleteAccount.add(forgetCalls),
  onRetention.add(expirePayloads),
];
