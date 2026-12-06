// Privacy exports: asking (a recent sign-in, the member's and the Owner's doors), the ZIP of every
// module's part, and who may download it. Deletions and retention are in their own files.

import { uuidv7 } from '@buffcore/db';
import { actAs, drainJobs } from '@buffcore/server/testing';
import { createStorage } from '@buffcore/storage';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccountMember, AuthSession, User } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { exportKey } from './export.ts';
import { actors, addNote, OTHER, type PrivacyTest, setUp, signIn } from './test/setup.ts';

const account = MINIMAL.account.id;
const asks = `/v1/accounts/${account}/privacy/exports`;
const download = (id: string) => `/v1/privacy/requests/${id}/download`;
const adminDownload = (id: string) => `/v1/admin/privacy/requests/${id}/download`;
/** Invited to one part of the account only (no account role), signed in from their own place. */
const INVITED = { id: uuidv7(), email: 'ivy@example.test', ip: '203.0.113.9' };

describe('privacy: exports', () => {
  let p: PrivacyTest;
  let readyId = '';
  const inject = (method: 'GET' | 'POST', url: string, headers: Record<string, string>) =>
    p.t.server.inject({ method, url, headers });
  const auditRows = () =>
    p.t.app.orm.em
      .fork()
      .execute<{ action: string; object_id: string; result: string; actor_id: string }[]>(
        'select action, object_id, result, actor_id from audit_log order by id',
      );
  const setStatus = (id: string, set: string) =>
    p.t.app.orm.em.fork().execute(`update privacy_requests set ${set} where id = ?`, [id]);

  beforeAll(async () => {
    // A hold of the product's own, so the settings route is seen to read it.
    p = await setUp({ holdDays: 14 });
    const em = p.t.app.orm.em.fork();
    const now = new Date();
    em.create(User, {
      id: INVITED.id,
      name: 'Ivy Made-up',
      email: INVITED.email,
      emailVerified: true,
    });
    em.create(AccountMember, {
      accountId: account,
      userId: INVITED.id,
      role: '',
      rights: [{ gives: 'notes.delete_note', part: { type: 'note', id: uuidv7() } }],
    });
    em.create(AuthSession, {
      userId: INVITED.id,
      token: uuidv7(),
      ipAddress: INVITED.ip,
      createdAt: now,
      updatedAt: now,
      expiresAt: new Date(now.getTime() + 86_400_000),
    });
    await em.flush();
    await addNote(p, { accountId: account, body: 'Shopping list' });
    await addNote(p, {
      accountId: account,
      profileId: PROFILES.first.id,
      body: 'Ana’s drawing',
      file: 'a drawing',
    });
    await addNote(p, { accountId: OTHER.account.id, body: 'Not theirs' });
  });
  afterAll(async () => {
    await p?.close();
  });

  it('asks only for a member of the account who signed in within 10 minutes', async () => {
    const session = await signIn(p.t);
    // A member acting through a header has no sign-in behind it: never recent.
    const unsigned = await inject('POST', asks, actors.member);
    expect(unsigned.statusCode).toBe(403);
    expect(unsigned.json().code).toBe('sign_in_again');
    expect((await inject('POST', asks, actors.other)).json().code).toBe('forbidden');
    expect((await inject('POST', asks, actors.owner)).json().code).toBe('forbidden');
    expect((await inject('POST', asks, actors.device)).statusCode).toBe(403);
    expect((await inject('POST', asks, actors.profile)).statusCode).toBe(403);
    expect((await inject('POST', asks, {})).statusCode).toBe(401);

    await session.signedInMinutesAgo(11);
    expect((await inject('POST', asks, session.headers())).json().code).toBe('sign_in_again');
    await session.signedInMinutesAgo(9);
    const asked = await inject('POST', asks, session.headers());
    expect(asked.statusCode).toBe(200);
    expect(asked.json()).toMatchObject({
      type: 'export',
      accountId: account,
      profileId: null,
      status: 'waiting',
      askedBy: MINIMAL.member.id,
      askedByKind: 'member',
      holdUntil: null,
      expiresAt: null,
    });
    // Asking again while it is being made answers the same one.
    expect((await inject('POST', asks, session.headers())).json().id).toBe(asked.json().id);
    readyId = asked.json().id;
  });

  it('refuses a download while the export is being made', async () => {
    const res = await inject('GET', download(readyId), actors.member);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('export_not_ready');
  });

  it('zips every module’s files and tells the account’s members it is ready', async () => {
    await drainJobs(p.t.app);
    const listed = await inject('GET', `/v1/accounts/${account}/privacy/requests`, actors.member);
    const [row] = listed.json().items;
    expect(row).toMatchObject({ id: readyId, status: 'ready' });
    const days = (Date.parse(row.expiresAt) - Date.parse(row.endedAt)) / 86_400_000;
    expect(days).toBe(7);

    const res = await inject('GET', download(readyId), actors.member);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="test-export-\d{4}-\d{2}-\d{2}\.zip"$/,
    );
    expect(res.headers['cache-control']).toBe('no-store');
    const files = unzipSync(new Uint8Array(res.rawPayload));
    // Every module's part: the core's (identity, profiles), the product's notes, privacy's own.
    expect(Object.keys(files).sort()).toEqual([
      'identity/account.json',
      'identity/devices.json',
      'identity/invites.json',
      'identity/members.json',
      'identity/outside-identities.json',
      'identity/sign-ins.json',
      expect.stringMatching(/^notes\/files\/[\w-]+\.txt$/),
      'notes/notes.json',
      'privacy/requests.json',
      'profiles/profiles.json',
    ]);
    const notes = JSON.parse(strFromU8(files['notes/notes.json'] as Uint8Array));
    // Two notes made in the same millisecond may sort either way by ID: compare them as a set.
    expect(notes.map((n: { body: string }) => n.body).sort()).toEqual([
      'Ana’s drawing',
      'Shopping list',
    ]);
    const file = Object.entries(files).find(([path]) => path.startsWith('notes/files/'));
    expect(strFromU8(file?.[1] as Uint8Array)).toBe('a drawing');
    const requests = JSON.parse(strFromU8(files['privacy/requests.json'] as Uint8Array));
    expect(requests).toEqual([expect.objectContaining({ id: readyId, type: 'export' })]);

    const mail = p.t.app.outbox.filter((m) => m.template === 'emails.privacyExportReady');
    // Someone with single rights only is neither told nor exported with their sign-ins.
    expect(mail.map((m) => m.to)).toEqual([MINIMAL.member.email]);
    expect(strFromU8(files['identity/sign-ins.json'] as Uint8Array)).not.toContain(INVITED.ip);
    expect(mail[0]?.text).toContain(`${p.t.app.env.APE_APP_URL}/account/privacy`);
    expect(mail[0]?.text).toContain('7 days');
  });

  it('lets only the account’s Owners download it, and the console Owner as an audited read', async () => {
    const status = async (url: string, headers: Record<string, string>) =>
      (await inject('GET', url, headers)).statusCode;
    // Another household, the Owner at the member's door, a device, a profile, nobody: refused.
    expect(await status(download(readyId), actors.other)).toBe(404);
    expect(await status(download(readyId), actors.owner)).toBe(404);
    expect(await status(download(readyId), actors.device)).toBe(403);
    expect(await status(download(readyId), actors.profile)).toBe(403);
    const preview = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [], preview: {} });
    expect(await status(download(readyId), preview)).toBe(403);
    expect(await status(download(readyId), {})).toBe(401);
    expect(await status(download('not-an-id'), actors.member)).toBe(404);

    // The Owner's door: only the Owner, with two-step sign-in, and every try is audited.
    const before = (await auditRows()).length;
    expect(await status(adminDownload(readyId), actors.member)).toBe(403);
    expect(await status(adminDownload(readyId), actors.support)).toBe(403);
    const untrusted = actAs({
      kind: 'operator',
      id: MINIMAL.owner.id,
      roles: ['owner'],
      needsTwoFactor: true,
    });
    expect((await inject('GET', adminDownload(readyId), untrusted)).json().code).toBe(
      'two_factor_required',
    );
    const owner = await inject('GET', adminDownload(readyId), actors.owner);
    expect(owner.statusCode).toBe(200);
    const member = await inject('GET', download(readyId), actors.member);
    expect(Buffer.compare(owner.rawPayload, member.rawPayload)).toBe(0);
    const action = 'privacy.download_export';
    expect((await auditRows()).slice(before)).toEqual([
      { action, object_id: readyId, result: 'denied', actor_id: MINIMAL.member.id },
      { action, object_id: readyId, result: 'denied', actor_id: MINIMAL.owner.id },
      { action, object_id: readyId, result: 'denied', actor_id: MINIMAL.owner.id },
      { action, object_id: readyId, result: 'ok', actor_id: MINIMAL.owner.id },
    ]);
  });

  it('says an export expired once its days are over, and the daily job removes its file', async () => {
    await setStatus(readyId, `expires_at = now() - interval '1 second'`);
    const res = await inject('GET', download(readyId), actors.member);
    expect(res.statusCode).toBe(410);
    expect(res.json().code).toBe('export_expired');
    const storage = createStorage(p.t.app.env);
    expect(await storage.get(exportKey(readyId))).not.toBeNull();
    const { enqueue } = await import('@buffcore/server');
    await enqueue(p.t.app.ctx(), 'privacy.daily');
    await drainJobs(p.t.app);
    expect(await storage.get(exportKey(readyId))).toBeNull();
    const [row] = (
      await inject('GET', `/v1/accounts/${account}/privacy/requests`, actors.member)
    ).json().items;
    expect(row).toMatchObject({ id: readyId, status: 'expired' });
    expect((await inject('GET', adminDownload(readyId), actors.owner)).statusCode).toBe(410);
  });

  it('lets the Owner ask for any account’s export from People, as an audited write', async () => {
    const url = `/v1/admin/accounts/${OTHER.account.id}/privacy/exports`;
    expect((await inject('POST', url, actors.support)).statusCode).toBe(403);
    expect((await inject('POST', url, actors.member)).statusCode).toBe(403);
    const asked = await inject('POST', url, actors.owner);
    expect(asked.json()).toMatchObject({
      accountId: OTHER.account.id,
      askedByKind: 'operator',
      askedBy: MINIMAL.owner.id,
    });
    const missing = `/v1/admin/accounts/${PROFILES.first.id}/privacy/exports`;
    expect((await inject('POST', missing, actors.owner)).statusCode).toBe(404);
    const audited = (await auditRows()).filter((r) => r.action === 'privacy.request_export');
    expect(audited.map((r) => [r.object_id, r.result])).toEqual([
      [OTHER.account.id, 'denied'],
      [OTHER.account.id, 'denied'],
      [OTHER.account.id, 'ok'],
      [PROFILES.first.id, 'error'],
    ]);

    await drainJobs(p.t.app);
    // Their member gets the email in their language; only their own notes are in it.
    const mail = p.t.app.outbox.filter((m) => m.to === OTHER.user.email);
    expect(mail.map((m) => m.subject)).toEqual(['Tus datos de test están listos para descargar']);
    const res = await inject('GET', download(asked.json().id), actors.other);
    const notes = JSON.parse(
      strFromU8(unzipSync(new Uint8Array(res.rawPayload))['notes/notes.json'] as Uint8Array),
    );
    expect(notes.map((n: { body: string }) => n.body)).toEqual(['Not theirs']);
  });

  it('tells any signed-in person the product’s days: the hold and how long an export is kept', async () => {
    const days = { holdDays: 14, exportDays: 7 };
    expect((await inject('GET', '/v1/privacy/settings', actors.member)).json()).toEqual(days);
    expect((await inject('GET', '/v1/privacy/settings', actors.support)).json()).toEqual(days);
    expect((await inject('GET', '/v1/privacy/settings', {})).statusCode).toBe(401);
    expect((await inject('GET', '/v1/privacy/settings', actors.device)).statusCode).toBe(403);
  });

  it('lists an account’s requests newest first, to its members and the Owner only', async () => {
    const mine = `/v1/accounts/${account}/privacy/requests?limit=1`;
    expect((await inject('GET', mine, actors.other)).statusCode).toBe(403);
    expect((await inject('GET', mine, actors.device)).statusCode).toBe(403);
    const newer = (
      await inject('POST', `/v1/admin/accounts/${account}/privacy/exports`, actors.owner)
    ).json();
    const first = (await inject('GET', mine, actors.member)).json();
    expect(first.items.map((r: { id: string }) => r.id)).toEqual([newer.id]);
    expect(first.nextCursor).toBe(newer.id);
    const next = (await inject('GET', `${mine}&cursor=${newer.id}`, actors.member)).json();
    expect(next).toEqual({ items: [expect.objectContaining({ id: readyId })], nextCursor: null });
    const admin = `/v1/admin/accounts/${OTHER.account.id}/privacy/requests`;
    expect((await inject('GET', admin, actors.support)).statusCode).toBe(403);
    const theirs = (await inject('GET', admin, actors.owner)).json();
    expect(theirs.items.map((r: { status: string }) => r.status)).toEqual(['ready']);
  });
});
