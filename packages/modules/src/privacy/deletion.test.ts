// Privacy deletions: asking stops use at once, cancelling during the hold leaves everything, the
// job never runs early, and after the hold a failing hook deletes nothing; then everything goes in
// one transaction, re-keyed to one anonymous ID per request, and the members read before are told.
import { enqueue } from '@buffcore/server';
import { drainJobs, queuedJobs } from '@buffcore/server/testing';
import { createStorage } from '@buffcore/storage';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MINIMAL } from '../identity/seeds.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { exportKey } from './export.ts';
import {
  actors,
  addNote,
  calls,
  flaky,
  OTHER,
  type PrivacyTest,
  setUp,
  signIn,
} from './test/setup.ts';

const account = MINIMAL.account.id;

describe('privacy: deletions', () => {
  let p: PrivacyTest;
  const inject = (
    method: 'GET' | 'POST',
    url: string,
    headers: Record<string, string>,
    payload?: object,
  ) => p.t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const db = <T>(sql: string, params: unknown[] = []) =>
    p.t.app.orm.em.fork().execute<T[]>(sql, params);
  /** The row's `deleted_at` (a timestamp, or null); the row must exist. */
  const deletedAt = async (table: 'accounts' | 'profiles', id: string) => {
    const [row] = await db<{ deleted_at: string | null }>(
      `select deleted_at from ${table} where id = ?`,
      [id],
    );
    if (!row) throw new Error(`No ${table} row ${id}`);
    return row.deleted_at;
  };
  const request = async (id: string) =>
    (
      await db<{
        status: string;
        account_id: string;
        subject_type: string | null;
        subject_id: string | null;
        asked_by: string;
      }>(
        'select status, account_id, subject_type, subject_id, asked_by from privacy_requests where id = ?',
        [id],
      )
    )[0];
  const notes = async () =>
    (await db<{ body: string }>('select body from test_notes order by body')).map((n) => n.body);
  /** End a request's hold now, and run its deletion job; rejects with the job's failure. */
  const runAfterHold = async (requestId: string) => {
    await db(`update privacy_requests set hold_until = now() - interval '1 second' where id = ?`, [
      requestId,
    ]);
    await enqueue(p.t.app.ctx(), 'privacy.delete', { requestId });
    await drainJobs(p.t.app);
  };
  const exists = async (key: string | null) =>
    (await createStorage(p.t.app.env).get(key ?? '')) !== null;

  beforeAll(async () => {
    p = await setUp({ holdDays: 7 });
  });
  afterAll(async () => {
    await p?.close();
  });
  beforeEach(() => {
    calls.length = 0;
    flaky.delete = false;
  });

  it('asks only with a recent sign-in; the account stops being used at once and its members hear when', async () => {
    const url = `/v1/accounts/${account}/privacy/deletions`;
    expect((await inject('POST', url, actors.member, {})).json().code).toBe('sign_in_again');
    expect((await inject('POST', url, actors.other, {})).json().code).toBe('forbidden');
    const session = await signIn(p.t);
    const asked = await inject('POST', url, session.headers(), {});
    expect(asked.statusCode).toBe(200);
    const row = asked.json();
    expect(row).toMatchObject({
      type: 'deletion',
      accountId: account,
      profileId: null,
      status: 'waiting',
    });
    expect(Date.parse(row.holdUntil) - Date.parse(row.askedAt)).toBe(7 * 86_400_000);
    expect(await deletedAt('accounts', account)).not.toBeNull();
    // Asking again during the hold answers the same request; the hold doesn't restart.
    expect((await inject('POST', url, session.headers(), {})).json()).toEqual(row);

    // Its job waits for the hold; the email goes now.
    const [job] = await queuedJobs(p.t.app, 'privacy.delete');
    expect(job?.key).toBe(row.id);
    const wait = (job?.runAt.getTime() ?? 0) - Date.parse(row.askedAt);
    expect(Math.abs(wait - 7 * 86_400_000)).toBeLessThan(5_000);
    await drainJobs(p.t.app);
    const [mail] = p.t.app.outbox.filter((m) => m.template === 'emails.privacyDeletionAsked');
    expect(mail?.to).toBe(MINIMAL.member.email);
    expect(mail?.subject).toBe('Your test account will be deleted');
    expect(mail?.text).toContain(`${p.t.app.env.APE_APP_URL}/account/privacy`);
  });

  it('leaves everything when cancelled during the hold, and never runs early', async () => {
    const [waiting] = await db<{ id: string }>(
      `select id from privacy_requests where status = 'waiting'`,
    );
    const id = waiting?.id ?? '';
    await addNote(p, { accountId: account, body: 'Kept note' });
    // A job that runs before the hold is over does nothing.
    await enqueue(p.t.app.ctx(), 'privacy.delete', { requestId: id });
    await drainJobs(p.t.app);
    expect(calls).toEqual([]);
    expect((await request(id))?.status).toBe('waiting');

    const cancel = (headers: Record<string, string>) =>
      inject('POST', `/v1/privacy/requests/${id}/cancel`, headers);
    expect((await cancel(actors.other)).statusCode).toBe(404);
    expect((await cancel(actors.owner)).statusCode).toBe(404);
    expect((await cancel(actors.device)).statusCode).toBe(403);
    const cancelled = await cancel(actors.member);
    expect(cancelled.json()).toMatchObject({
      id,
      status: 'cancelled',
      endedAt: expect.any(String),
    });
    expect(await deletedAt('accounts', account)).toBeNull();
    expect((await cancel(actors.member)).json().code).toBe('not_cancellable');

    // Its job, once the hold is over, finds it cancelled: nothing goes.
    await runAfterHold(id);
    expect(calls).toEqual([]);
    expect(await notes()).toEqual(['Kept note']);
    expect((await request(id))?.status).toBe('cancelled');
  });

  it('can’t be cancelled once its hold is over, nor can an export', async () => {
    const asked = (
      await inject(
        'POST',
        `/v1/admin/accounts/${OTHER.account.id}/privacy/deletions`,
        actors.owner,
        {},
      )
    ).json();
    await db(`update privacy_requests set hold_until = now() - interval '1 second' where id = ?`, [
      asked.id,
    ]);
    const late = await inject(
      'POST',
      `/v1/admin/privacy/requests/${asked.id}/cancel`,
      actors.owner,
    );
    expect(late.statusCode).toBe(409);
    expect(late.json().code).toBe('not_cancellable');
    const exported = (
      await inject('POST', `/v1/admin/accounts/${account}/privacy/exports`, actors.owner)
    ).json();
    expect(
      (await inject('POST', `/v1/privacy/requests/${exported.id}/cancel`, actors.member)).json()
        .code,
    ).toBe('not_cancellable');
    const missing = await inject(
      'POST',
      `/v1/admin/privacy/requests/${PROFILES.first.id}/cancel`,
      actors.owner,
    );
    expect(missing.statusCode).toBe(404);
    // Put the other household's deletion back in its hold, and the export aside, for the next tests.
    await db(`update privacy_requests set hold_until = now() + interval '1 day' where id = ?`, [
      asked.id,
    ]);
    await drainJobs(p.t.app);
  });

  it('deletes nothing when a hook fails after the hold, then all of it in one go when tried again', async () => {
    const drawing = await addNote(p, {
      accountId: account,
      profileId: PROFILES.first.id,
      body: 'Drawing',
      file: 'png',
    });
    const [ready] = await db<{ id: string }>(
      `select id from privacy_requests where type = 'export' and status = 'ready'`,
    );
    const session = await signIn(p.t);
    const asked = (
      await inject('POST', `/v1/accounts/${account}/privacy/deletions`, session.headers(), {})
    ).json();

    flaky.delete = true;
    await expect(runAfterHold(asked.id)).rejects.toThrow('The flaky module failed to delete');
    // notes' hook ran in the transaction, and was rolled back with everything else.
    expect(calls.map((c) => c.hook)).toEqual(['notes.onDeleteAccount', 'flaky.onDeleteAccount']);
    expect(await notes()).toEqual(['Drawing', 'Kept note']);
    expect(await exists(drawing.fileKey)).toBe(true);
    expect(await exists(exportKey(ready?.id ?? ''))).toBe(true);
    expect(await request(asked.id)).toMatchObject({ status: 'failed', account_id: account });
    expect(await deletedAt('accounts', account)).not.toBeNull();
    expect(p.t.app.outbox.some((m) => m.template === 'emails.privacyDeletionDone')).toBe(false);

    // The daily job tries it again; this time every module deletes, in one transaction.
    flaky.delete = false;
    calls.length = 0;
    await enqueue(p.t.app.ctx(), 'privacy.daily');
    await drainJobs(p.t.app);
    expect(await notes()).toEqual([]);
    expect(await exists(drawing.fileKey)).toBe(false);
    expect(await exists(exportKey(ready?.id ?? ''))).toBe(false);
    const [notesCall, flakyCall] = calls.filter((c) => c.hook.endsWith('onDeleteAccount'));
    const anonymousId = (notesCall?.args as { anonymousId?: string } | undefined)?.anonymousId;
    // Who goes, read before any hook ran: the member (in no other account) and their address,
    // and both profiles (the subjects profiles adds).
    const both = expect.arrayContaining([PROFILES.first.id, PROFILES.second.id]);
    expect(notesCall?.args).toEqual({
      accountId: account,
      userIds: [MINIMAL.member.id],
      emails: [MINIMAL.member.email],
      subjects: { profile: both },
      anonymousId,
    });
    const args = notesCall?.args as { subjects?: { profile?: string[] } } | undefined;
    expect(args?.subjects?.profile).toHaveLength(2);
    expect(flakyCall?.args).toEqual(notesCall?.args);
    expect([account, MINIMAL.member.id]).not.toContain(anonymousId);
    // The request says a deletion ran, without saying whose; the account's other requests went.
    expect(await request(asked.id)).toEqual({
      status: 'done',
      account_id: anonymousId,
      subject_type: null,
      subject_id: null,
      asked_by: anonymousId,
    });
    expect(await db(`select id from privacy_requests where account_id = ?`, [account])).toEqual([]);
    // The members were read before deleting: identity's hook removed them, and they are still told.
    expect(await db('select 1 from account_members where account_id = ?', [account])).toEqual([]);
    const done = p.t.app.outbox.filter((m) => m.template === 'emails.privacyDeletionDone');
    expect(done.map((m) => [m.to, m.subject])).toEqual([
      [MINIMAL.member.email, 'Your test account was deleted'],
    ]);
    // The other household is untouched.
    expect(await deletedAt('accounts', OTHER.account.id)).not.toBeNull();
  });

  it('deletes one profile under its own anonymous ID and keeps the rest of the account', async () => {
    const url = `/v1/admin/accounts/${OTHER.account.id}/privacy/deletions`;
    // A profile of another account, a test profile or an unknown one: not found.
    for (const profileId of [PROFILES.second.id, PROFILES.test.id, OTHER.user.id]) {
      expect((await inject('POST', url, actors.owner, { profileId })).statusCode).toBe(404);
    }
    const profileId = await addProfile();
    await addNote(p, { accountId: OTHER.account.id, profileId, body: 'Their child’s note' });
    await addNote(p, { accountId: OTHER.account.id, body: 'Their own note' });
    const asked = (await inject('POST', url, actors.owner, { profileId })).json();
    expect(asked).toMatchObject({ profileId, askedByKind: 'operator' });
    expect(await deletedAt('profiles', profileId)).not.toBeNull();
    await drainJobs(p.t.app);
    // Their member heard of the account's deletion (asked earlier) and now of the profile's.
    const askedMail = p.t.app.outbox.filter(
      (m) => m.to === OTHER.user.email && m.template === 'emails.privacyDeletionAsked',
    );
    expect(askedMail.map((m) => m.subject)).toEqual([
      'Tu cuenta de test se eliminará',
      'El perfil de Sam Other en test se eliminará',
    ]);

    await runAfterHold(asked.id);
    expect(await notes()).toEqual(['Their own note']);
    // notes answers profiles' `onDeleteProfile`, which profiles calls from privacy's
    // `onDeleteSubject`.
    const [call] = calls.filter((c) => c.hook === 'notes.onDeleteProfile');
    const anonymousId = (call?.args as { anonymousId?: string } | undefined)?.anonymousId;
    expect(call?.args).toEqual({ profileId, accountId: OTHER.account.id, anonymousId });
    expect(await request(asked.id)).toEqual({
      status: 'done',
      account_id: OTHER.account.id,
      subject_type: 'profile',
      subject_id: anonymousId,
      asked_by: MINIMAL.owner.id,
    });
    // One anonymous ID per request: not the account's deletion's.
    const accountDone = await db<{ account_id: string }>(
      `select account_id from privacy_requests where status = 'done' and subject_id is null`,
    );
    expect(accountDone.map((r) => r.account_id)).not.toContain(anonymousId);
    const [doneMail] = p.t.app.outbox.filter(
      (m) => m.to === OTHER.user.email && m.template === 'emails.privacyDeletionDone',
    );
    expect(doneMail?.subject).toBe('El perfil de Sam Other se eliminó de test');
  });

  /** A profile in the other household. */
  async function addProfile(): Promise<string> {
    const res = await inject('POST', `/v1/accounts/${OTHER.account.id}/profiles`, actors.other, {
      displayName: 'Sam Other',
    });
    return res.json().id;
  }
});
