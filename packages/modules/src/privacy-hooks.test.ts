// The core modules' privacy hooks (v0.5 S9), called as the privacy module calls them: an export
// per account, a deletion in one transaction across modules, and the daily retention.
import { uuidv7 } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ai from './ai/manifest.ts';
import { personRef } from './ai/privacy.ts';
import audit from './audit/manifest.ts';
import content from './content/manifest.ts';
import errors from './errors/manifest.ts';
import events from './events/manifest.ts';
import generation from './generation/manifest.ts';
import { closeAuth } from './identity/auth.ts';
import identity from './identity/manifest.ts';
import { accountUserIds } from './identity/privacy.ts';
import inbox from './inbox/manifest.ts';
import { type AccountDeletion, onDeleteAccount, onDeleteSubject } from './privacy/index.ts';
import privacy from './privacy/manifest.ts';
import { Profile } from './profiles/entities.ts';
import profiles from './profiles/manifest.ts';
import { accountProfileIds } from './profiles/privacy.ts';
import realtime from './realtime/manifest.ts';
import { type Family, seedFamily, snapshot } from './shared/test/family.ts';
import { exportFiles } from './shared/test/privacy.ts';

/** A product module whose part of one deletion fails: that request's anonymous ID. */
const FAILING = uuidv7();
const failing = defineModule({
  key: 'failing',
  description: 'A product module whose deletion fails for one request.',
  contributes: [
    onDeleteAccount.add(async (_ctx, { anonymousId }) => {
      if (anonymousId === FAILING) throw new Error('the product module failed');
      return {};
    }),
  ],
});

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({
    product: { buffcore: '0.5.0' },
    modules: [
      identity,
      audit,
      events,
      errors,
      inbox,
      content,
      profiles,
      realtime,
      ai,
      generation,
      // Privacy owns the hook points the others answer.
      privacy,
      failing,
    ],
  });
});
afterAll(async () => {
  await closeAuth(t.app);
  await t?.close();
});

const query = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  t.app.orm.em.fork().execute<R[]>(sql, params);
const byId = async (table: string, id: string | undefined) =>
  (await query(`select * from ${table} where id = ?`, [id]))[0];

const exportAccount = (accountId: string) => exportFiles(t.app, accountId);

/** What the privacy module passes for an account: read before the hooks delete anything. */
async function accountDeletion(f: Family, anonymousId = uuidv7()): Promise<AccountDeletion> {
  const ctx = t.app.ctx();
  const userIds = await accountUserIds(ctx, f.accountId);
  const subjects = { profile: await accountProfileIds(ctx, f.accountId), device: [f.deviceId] };
  return { accountId: f.accountId, userIds, subjects, anonymousId };
}

/** As the privacy module deletes: every module's hook, in one transaction. */
async function deleteAccount(subject: AccountDeletion) {
  const ctx = t.app.ctx();
  await ctx.em.transactional((em) => onDeleteAccount.call(t.app, { ...ctx, em }, subject));
}
/** A profile deleted alone: privacy's `onDeleteSubject`, which profiles passes to its own. */
async function deleteProfile(s: { profileId: string; accountId: string; anonymousId: string }) {
  const ctx = t.app.ctx();
  const subject = { type: 'profile', id: s.profileId, ...s };
  await ctx.em.transactional((em) => onDeleteSubject.call(t.app, { ...ctx, em }, subject));
}

describe.each([false, true])('an export (legacy test: %s)', (isTest) => {
  let f: Family;
  let files: Record<string, unknown>;
  const file = (path: string) => files[path] as Record<string, unknown>[];
  beforeAll(async () => {
    f = await seedFamily(t.app);
    await t.app.orm.em.fork().nativeUpdate(Profile, { id: f.childId }, { isTest });
    await seedFamily(t.app); // the account next door
    files = await exportAccount(f.accountId);
  });

  it('identity: the account, its members and their sign-ins, never a secret', () => {
    expect(files['identity/account.json']).toMatchObject({ id: f.accountId, kind: 'household' });
    expect(
      file('identity/members.json')
        .map((m) => m.name)
        .sort(),
    ).toEqual(['Mia Member', 'Sam Staff']);
    expect(file('identity/sign-ins.json')).toEqual([
      expect.objectContaining({ userId: f.memberId, ipAddress: '203.0.113.7' }),
    ]);
    const all = JSON.stringify(files);
    for (const secret of [f.token, 'not-a-real-hash', `secret-${f.memberId}`, 'made-up-codes'])
      expect(all).not.toContain(secret);
  });

  it('profiles: its profiles, with their settings', () => {
    const rows = file('profiles/profiles.json').map((p) => [p.displayName, p.settings]);
    expect(rows.sort()).toEqual([
      ['Ana', { grade: 4 }],
      ['Leo', { grade: 4 }],
    ]);
    expect(file('profiles/profiles.json').find((p) => p.id === f.childId)?.isTest).toBe(isTest);
  });

  it("events: its account's, members' and profiles' events, not the account next door's", () => {
    const rows = file('events/events.json');
    expect(rows).toHaveLength(5);
    const about = (e: Record<string, unknown>) =>
      (e.subject as { id?: string } | null)?.id === f.childId && e.actorKind === 'profile';
    expect(rows.find(about)).toMatchObject({
      subject: { type: 'profile', id: f.childId },
      props: { lesson: f.lessonId, buddy: f.childId, deviceId: f.deviceId },
    });
  });

  it('audit: what its members and profiles did themselves, not what staff did about them', () => {
    expect(file('audit/audit.json')).toEqual([
      expect.objectContaining({ actorId: f.memberId, action: 'devices.create_device' }),
    ]);
  });

  it('errors: the errors its members and profiles met', () => {
    expect(file('errors/errors.json')).toHaveLength(2);
  });

  it('ai: the calls about its members and profiles, without payloads', () => {
    const calls = file('ai/calls.json');
    expect(calls).toHaveLength(3);
    expect(calls[0]).toEqual(
      expect.objectContaining({ purpose: 'demo.coach', provider: 'anthropic', status: 'error' }),
    );
    expect(JSON.stringify(calls)).not.toContain('seven');
  });

  it('realtime: its sessions with their log', () => {
    expect(file('realtime/sessions.json')).toHaveLength(2);
    expect(file('realtime/session-log.json')).toHaveLength(3);
    expect(file('realtime/session-log.json')[0]).toMatchObject({
      sessionId: f.sessionId,
      seq: 1,
      message: { t: 'answer', text: 'seven' },
    });
  });

  it('inbox, content and generation export nothing; an unknown account exports nothing', async () => {
    const modules = Object.keys(files).map((path) => path.split('/')[0]);
    expect(new Set(modules)).toEqual(
      new Set(['identity', 'profiles', 'events', 'audit', 'errors', 'ai', 'realtime', 'privacy']),
    );
    // Privacy lists the account's requests, none here.
    expect(await exportAccount(uuidv7())).toEqual({ 'privacy/requests.json': [] });
  });
});

describe.each([false, true])('deleting a profile (legacy test: %s)', (isTest) => {
  let f: Family;
  let next: Family;
  let before: Awaited<ReturnType<typeof snapshot>>;
  let nextBefore: typeof before;
  const anon = uuidv7();
  beforeAll(async () => {
    f = await seedFamily(t.app);
    await t.app.orm.em.fork().nativeUpdate(Profile, { id: f.childId }, { isTest });
    next = await seedFamily(t.app);
    [before, nextBefore] = [await snapshot(t.app, f), await snapshot(t.app, next)];
    await deleteProfile({ profileId: f.childId, accountId: f.accountId, anonymousId: anon });
  });
  const ev = (name: string) => byId('events', f.rows.events?.[name]);

  it('profiles: its row goes; its sibling stays', async () => {
    expect(await byId('profiles', f.childId)).toBeUndefined();
    expect(await byId('profiles', f.siblingId)).toMatchObject({ display_name: 'Leo' });
  });

  it('events: its events keep no ID that leads to its family; IDs of things stay', async () => {
    expect(await ev('child')).toMatchObject({
      actor_id: anon,
      account_id: anon,
      subject_type: 'profile',
      subject_id: anon,
      session_id: f.sessionId,
      props: { lesson: f.lessonId, buddy: anon, deviceId: anon },
    });
    expect(await ev('about child')).toMatchObject({ actor_id: anon, account_id: anon });
    expect(await ev('member')).toMatchObject({ actor_id: f.memberId, account_id: f.accountId });
    expect(await ev('sibling')).toMatchObject({ actor_id: f.siblingId });
  });

  it('audit: its ID becomes the anonymous one; the operator who acted stays named', async () => {
    const row = await byId('audit_log', f.rows.audit_log?.['opened child']);
    expect(row).toMatchObject({ object_id: anon, detail: { profileId: anon } });
    expect(row?.actor_id).not.toBe(anon);
  });

  it('errors: its occurrences name the anonymous ID; the member’s stay', async () => {
    expect(await byId('error_events', f.rows.error_events?.child)).toMatchObject({
      actor_id: anon,
    });
    expect(await byId('error_events', f.rows.error_events?.member)).toMatchObject({
      actor_id: f.memberId,
    });
  });

  it('ai: the payloads of calls about it are cleared; the row and its cost stay', async () => {
    for (const name of ['child', 'refs child']) {
      expect(await byId('ai_calls', f.rows.ai_calls?.[name])).toMatchObject({
        input: null,
        output: null,
        steps: null,
        error: null,
        cost_micro_usd: '120',
      });
    }
    expect(await byId('ai_calls', f.rows.ai_calls?.child)).toMatchObject({
      person_ref: anon,
      refs: { session: f.sessionId },
    });
    expect(await byId('ai_calls', f.rows.ai_calls?.['refs child'])).toMatchObject({
      refs: { profile: anon },
    });
    expect(await byId('ai_calls', f.rows.ai_calls?.sibling)).toMatchObject({
      person_ref: personRef(t.app, f.siblingId),
      input: { said: 'seven' },
    });
  });

  it('realtime: its sessions lose their log, and their member and profile', async () => {
    expect(await byId('rt_sessions', f.sessionId)).toMatchObject({
      user_id: anon,
      profile_id: anon,
    });
    expect(await query('select * from session_log where session_id = ?', [f.sessionId])).toEqual(
      [],
    );
    expect(await byId('session_log', f.rows.session_log?.['sibling 1'])).toBeDefined();
  });

  it("inbox: items about it go; the account's stay", async () => {
    expect(await byId('inbox_items', f.rows.inbox_items?.child)).toBeUndefined();
    expect(await byId('inbox_items', f.rows.inbox_items?.account)).toBeDefined();
  });

  it('identity, content and generation keep their rows; the account next door is untouched', async () => {
    const after = await snapshot(t.app, f);
    for (const table of ['users', 'accounts', 'account_members', 'auth_sessions'])
      expect(after[table]).toEqual(before[table]);
    for (const table of ['content_versions', 'content_sets', 'generation_runs'])
      expect(after[table]).toEqual(before[table]);
    expect(await snapshot(t.app, next)).toEqual(nextBefore);
  });
});

describe.each([false, true])('deleting an account (legacy test: %s)', (isTest) => {
  let f: Family;
  let next: Family;
  let nextBefore: Awaited<ReturnType<typeof snapshot>>;
  let subject: AccountDeletion;
  beforeAll(async () => {
    f = await seedFamily(t.app);
    await t.app.orm.em.fork().nativeUpdate(Profile, { id: f.childId }, { isTest });
    next = await seedFamily(t.app);
    nextBefore = await snapshot(t.app, next);
    subject = await accountDeletion(f);
    await deleteAccount(subject);
  });
  const anon = () => subject.anonymousId;

  it('reads the member who goes with the account: not staff', () => {
    expect(subject.userIds).toEqual([f.memberId]);
    expect(subject.subjects.profile).toEqual(expect.arrayContaining([f.childId, f.siblingId]));
  });

  it('identity: the account, its memberships and its member go, signed out; staff stay', async () => {
    const after = await snapshot(t.app, f);
    for (const table of ['accounts', 'account_members', 'auth_sessions', 'auth_accounts'])
      expect(after[table]).toEqual([]);
    expect(after.auth_two_factors).toEqual([]);
    expect(after.users).toEqual([expect.objectContaining({ id: f.staffId })]);
    expect(after.operators).toHaveLength(1);
    expect(await t.app.redis.exists(`${t.app.keyPrefix}auth:${f.token}`)).toBe(0);
    expect(await t.app.redis.exists(`${t.app.keyPrefix}auth:active-sessions-${f.memberId}`)).toBe(
      0,
    );
  });

  it('profiles: all its profiles go', async () => {
    expect((await snapshot(t.app, f)).profiles).toEqual([]);
  });

  it('events: every event of the family stays, anonymous; staff stay named', async () => {
    const rows = (await snapshot(t.app, f)).events as Record<string, unknown>[];
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(row.account_id ?? anon()).toBe(anon());
    const staff = rows.find((r) => r.actor_kind === 'operator');
    expect(staff?.actor_id).toBe(f.staffId);
    expect(rows.filter((r) => r.actor_id === anon())).toHaveLength(4);
  });

  it('audit: the member, the profile and the account inside the detail become anonymous', async () => {
    expect(await byId('audit_log', f.rows.audit_log?.member)).toMatchObject({
      actor_id: anon(),
      object_id: anon(),
    });
    expect(await byId('audit_log', f.rows.audit_log?.['opened child'])).toMatchObject({
      detail: { accountId: anon(), profileId: anon() },
    });
  });

  it('errors: occurrences name the anonymous ID, in their tags too', async () => {
    for (const row of (await snapshot(t.app, f)).error_events as Record<string, unknown>[])
      expect(row).toMatchObject({ actor_id: anon(), tags: { accountId: anon() } });
  });

  it('ai: every call about its people loses its payloads and keeps its cost', async () => {
    const rows = (await snapshot(t.app, f)).ai_calls as Record<string, unknown>[];
    expect(rows).toHaveLength(4);
    for (const row of rows)
      expect(row).toMatchObject({ input: null, output: null, steps: null, cost_micro_usd: '120' });
    expect(rows.filter((r) => r.person_ref === anon())).toHaveLength(3);
  });

  it('realtime: every session loses its log; the rows stay, anonymous', async () => {
    const after = await snapshot(t.app, f);
    expect(after.session_log).toEqual([]);
    for (const row of after.rt_sessions as Record<string, unknown>[])
      expect(row).toMatchObject({ user_id: anon(), profile_id: anon() });
  });

  it('inbox: items about it go; an item its member resolved names the anonymous ID', async () => {
    const rows = (await snapshot(t.app, f)).inbox_items;
    expect(rows).toEqual([expect.objectContaining({ resolved_by: anon() })]);
  });

  it("content and generation: the content stays; the member's ID becomes anonymous", async () => {
    const after = await snapshot(t.app, f);
    expect(after.content_versions).toHaveLength(2);
    expect(after.content_versions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          created_by: anon(),
          updated_by: anon(),
          content: { text: 'Count on.' },
        }),
        expect.objectContaining({
          created_by: f.staffId,
          updated_by: anon(),
          content: { text: 'Saved on.' },
        }),
      ]),
    );
    expect(after.content_sets).toEqual([
      expect.objectContaining({ created_by: anon(), approved_by: f.staffId }),
    ]);
    expect(after.generation_runs).toEqual([expect.objectContaining({ started_by: anon() })]);
  });

  it('leaves the account next door untouched', async () => {
    expect(await snapshot(t.app, next)).toEqual(nextBefore);
  });
});

describe('a deletion', () => {
  it("that fails in any module's hook leaves every module's rows in place", async () => {
    const f = await seedFamily(t.app);
    const before = await snapshot(t.app, f);
    await expect(deleteAccount(await accountDeletion(f, FAILING))).rejects.toThrow(
      'the product module failed',
    );
    expect(await snapshot(t.app, f)).toEqual(before);
  });

  it("of an account deletes all its profiles, even one the request didn't list", async () => {
    const f = await seedFamily(t.app);
    const all = await accountDeletion(f);
    const one = { profile: [f.childId], device: all.subjects.device ?? [] };
    await deleteAccount({ ...all, subjects: one });
    expect((await snapshot(t.app, f)).profiles).toEqual([]);
  });

  it('refuses an ID that is not a UUID, so nothing else is read as one', async () => {
    const f = await seedFamily(t.app);
    const before = await snapshot(t.app, f);
    await expect(
      deleteProfile({ profileId: f.childId, accountId: f.accountId, anonymousId: 'anonymous' }),
    ).rejects.toThrow('not a UUID');
    expect(await snapshot(t.app, f)).toEqual(before);
  });
});
