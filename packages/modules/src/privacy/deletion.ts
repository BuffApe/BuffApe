import { randomUUID } from 'node:crypto';
import { privacyDeletionDone } from '@buffcore/emails';
import type { Ctx, PrivacyDeletion } from '@buffcore/server';
import { createStorage } from '@buffcore/storage';
import { PrivacyRequest } from './entities.ts';
import { type Audience, audienceOf, tell } from './mail.ts';
import { deletionPeople, subjectName } from './people.ts';
import { onDeleteAccount, onDeleteSubject } from './points.ts';

/** What a deletion leaves for after its transaction commits. */
interface Deleted {
  storageKeys: string[];
  /** The members to tell, read before anything was deleted. */
  audience: Audience;
  profileName: string | null;
}

/**
 * The deletion job, once the hold is over. Everything happens in one database transaction, so a
 * failing hook deletes nothing: the request is marked failed, the failure reaches Operations ›
 * Errors, and the daily job tries again. After the commit, stored files go and the members are
 * told, at the addresses read before deleting. Its transaction is its own, not the job's, so it
 * commits before anything leaves the database; a second run finds the request done.
 */
export async function runDeletion(payload: unknown, job: Ctx): Promise<void> {
  const ctx: Ctx = { ...job, em: job.em.fork() };
  const { requestId } = payload as { requestId: string };
  let deleted: Deleted | null;
  try {
    deleted = await ctx.em.transactional((tx) => deleteRows({ ...ctx, em: tx }, requestId));
  } catch (error) {
    await ctx.em.nativeUpdate(
      PrivacyRequest,
      { id: requestId, status: { $in: ['waiting', 'failed'] } },
      { status: 'failed', endedAt: new Date() },
    );
    throw error;
  }
  if (deleted) await afterCommit(ctx, deleted);
}

/**
 * Inside the transaction: lock the request (a cancel, or a second run, waits and then finds it
 * ended), read who to tell and who goes, mark it done under one new anonymous ID, then let every
 * module delete its rows and re-key what stays (events, AI cost, audit and error rows) to that ID.
 * The request itself is re-keyed first, so it says a deletion ran without saying whose; a member
 * who asked for an account's deletion is replaced too.
 */
async function deleteRows(ctx: Ctx, requestId: string): Promise<Deleted | null> {
  const now = new Date();
  const [row] = await ctx.em.execute<
    {
      account_id: string;
      subject_type: string | null;
      subject_id: string | null;
      asked_by_kind: string;
    }[]
  >(
    `select account_id, subject_type, subject_id, asked_by_kind from privacy_requests
      where id = ? and type = 'deletion' and status in ('waiting', 'failed') and hold_until <= ?
      for update`,
    [requestId, now],
  );
  if (!row) return null;
  const { account_id: accountId, subject_type: type, subject_id: id } = row;
  const subject = type && id ? { type, id } : null;
  const audience = await audienceOf(ctx.em, ctx.app, accountId);
  const profileName = await subjectName(ctx, subject);
  const anonymousId = randomUUID();
  const done = { status: 'done' as const, endedAt: now };
  const rekeyed = subject
    ? { subjectId: anonymousId }
    : {
        accountId: anonymousId,
        ...(row.asked_by_kind === 'member' ? { askedBy: anonymousId } : {}),
      };
  await ctx.em.nativeUpdate(PrivacyRequest, { id: requestId }, { ...done, ...rekeyed });
  // Who goes with an account is read before any hook runs, since identity's and the subjects'
  // owners' hooks delete those rows and the others re-key by them.
  const answers: (PrivacyDeletion | undefined)[] = subject
    ? await onDeleteSubject.call(ctx.app, ctx, { ...subject, accountId, anonymousId })
    : await onDeleteAccount.call(ctx.app, ctx, {
        ...(await deletionPeople(ctx, accountId)),
        anonymousId,
      });
  return { storageKeys: answers.flatMap((a) => a?.storageKeys ?? []), audience, profileName };
}

/**
 * After the commit: remove the modules' stored files, then tell the members. Each is tried; a
 * file that can't be removed is logged by its key (IDs, not content) and the first failure is
 * thrown after, so it reaches Operations › Errors.
 */
async function afterCommit(ctx: Ctx, deleted: Deleted): Promise<void> {
  const failures: unknown[] = [];
  const keys = [...new Set(deleted.storageKeys)];
  const storage = keys.length ? createStorage(ctx.app.env) : null;
  for (const key of keys) {
    await storage?.remove(key).catch((error: unknown) => {
      ctx.log.error({ storageKey: key }, 'a deleted file could not be removed from storage');
      failures.push(error);
    });
  }
  const props = { profileName: deleted.profileName };
  await tell(ctx.app, privacyDeletionDone, props, deleted.audience.recipients).catch(
    (error: unknown) => failures.push(error),
  );
  if (failures.length) throw failures[0];
}
