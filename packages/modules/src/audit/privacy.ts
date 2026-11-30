import type { Contribution, Ctx, PrivacyDeletion, RetentionDays } from '@buffcore/server';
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
import { AuditLog } from './entities.ts';

/**
 * The audit log's part of privacy requests (PRIVACY_SECURITY.md). An export lists what the
 * account's members and its subjects (a profile on a device) did themselves; rows written by
 * staff and machines stay out of it (an operator's work on a safety flag must never reach a
 * family). Audit rows stay after a deletion: a deleted ID as the actor, the object or inside the
 * detail becomes the request's anonymous ID, while the operator who acted stays named. Rows older
 * than the product's period (7 years by default) go.
 */

/** Kinds whose rows are staff's or machines' work, never part of an account's export. */
const NOT_THEIRS = ['operator', 'client', 'agent', 'system'];

async function exportAudit(ctx: Ctx, people: AccountPeople) {
  const rows = await ctx.em.find(
    AuditLog,
    { actorId: { $in: peopleOf(people) }, actorKind: { $nin: NOT_THEIRS } },
    { orderBy: { at: 'asc' } },
  );
  const audit = rows.map((r) => ({
    at: r.at,
    actorKind: r.actorKind,
    actorId: r.actorId,
    action: r.action,
    objectType: r.objectType ?? null,
    objectId: r.objectId ?? null,
    result: r.result,
  }));
  return audit.length ? { json: { 'audit/audit.json': audit } } : {};
}

async function forgetAudit(
  ctx: Ctx,
  subject: SubjectDeletion | AccountDeletion,
): Promise<PrivacyDeletion> {
  const { ids, anonymousId: anon, pattern } = forgetOf(subject);
  await ctx.em.execute(
    `update audit_log set
       actor_id = case when actor_id = any(array[?]::text[]) then ? else actor_id end,
       object_id = case when object_id = any(array[?]::text[]) then ? else object_id end,
       detail = regexp_replace(detail::text, ?, ?, 'g')::jsonb
     where actor_id = any(array[?]::text[]) or object_id = any(array[?]::text[])`,
    [ids, anon, ids, anon, pattern, anon, ids, ids],
  );
  return {};
}

async function expireAudit(ctx: Ctx, days: RetentionDays): Promise<void> {
  await ctx.em.nativeDelete(AuditLog, { at: { $lt: daysAgo(days.audit) } });
}

export const auditPrivacy: Contribution[] = [
  onExportAccount.add(exportAudit),
  onDeleteSubject.add(forgetAudit),
  onDeleteAccount.add(forgetAudit),
  onRetention.add(expireAudit),
];
