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
import { RtSession, SessionLog } from './entities.ts';

/**
 * The realtime feature's part of privacy requests (PRIVACY_SECURITY.md). An export lists the live
 * sessions of the account's members and subjects (a profile), with their session log. Deleting a person
 * deletes the log of every session they started or that was for them (the log is `content`); the
 * session rows stay with their times and outcome, their person and profile replaced by the
 * request's anonymous ID, so a deleted child's sessions no longer lead to the member who started
 * them. Logged messages older than the product's period (90 days by default) go.
 */

async function exportSessions(ctx: Ctx, people: AccountPeople) {
  const everyone = peopleOf(people);
  const sessions = await ctx.em.find(
    RtSession,
    { $or: [{ profileId: { $in: everyone } }, { userId: { $in: everyone } }] },
    { orderBy: { startedAt: 'asc' } },
  );
  if (sessions.length === 0) return {};
  const log = await ctx.em.find(
    SessionLog,
    { sessionId: { $in: sessions.map((s) => s.id) } },
    { orderBy: { sessionId: 'asc', seq: 'asc' } },
  );
  return {
    json: {
      'realtime/sessions.json': sessions.map((s) => ({
        id: s.id,
        profileId: s.profileId ?? null,
        startedAt: s.startedAt,
        endedAt: s.endedAt ?? null,
        outcome: s.outcome ?? null,
      })),
      'realtime/session-log.json': log.map((m) => ({
        sessionId: m.sessionId,
        seq: m.seq,
        sender: m.sender,
        at: m.at,
        message: m.payload,
      })),
    },
  };
}

async function forgetSessions(
  ctx: Ctx,
  subject: SubjectDeletion | AccountDeletion,
): Promise<PrivacyDeletion> {
  const { ids, anonymousId: anon } = forgetOf(subject);
  const theirs = 'profile_id = any(array[?]::uuid[]) or user_id = any(array[?]::uuid[])';
  await ctx.em.execute(
    `delete from session_log where session_id in (select id from rt_sessions where ${theirs})`,
    [ids, ids],
  );
  await ctx.em.execute(
    `update rt_sessions set user_id = ?,
       profile_id = case when profile_id is null then null else ?::uuid end
     where ${theirs}`,
    [anon, anon, ids, ids],
  );
  return {};
}

async function expireLog(ctx: Ctx, days: RetentionDays): Promise<void> {
  await ctx.em.nativeDelete(SessionLog, { at: { $lt: daysAgo(days.sessionLog) } });
}

export const realtimePrivacy: Contribution[] = [
  onExportAccount.add(exportSessions),
  onDeleteSubject.add(forgetSessions),
  onDeleteAccount.add(forgetSessions),
  onRetention.add(expireLog),
];
