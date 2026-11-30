import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import { actAs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { Account, AccountMember } from '../identity/entities.ts';
import { accountUserIds } from '../identity/privacy.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { deleteAccount, exportFiles } from '../shared/test/privacy.ts';
import { pushModule } from './manifest.ts';
import {
  DEVICE,
  mia,
  olivia,
  providers,
  pushApp,
  servicesOn,
  tablet,
  tabletAsProfile,
} from './testing.ts';

const subscription = {
  endpoint: 'https://push.example.test/abc',
  keys: { p256dh: 'made-up-p256dh', auth: 'made-up-auth' },
};

interface Row {
  id: string;
  kind: string;
  value: string;
  recipient_kind: string;
  recipient_id: string;
  account_id: string | null;
}

describe('push tokens', () => {
  let t: TestApp;
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const rows = () => sql<Row>('select * from push_tokens order by created_at, id');
  const call = (method: 'GET' | 'POST' | 'DELETE', url: string, headers = {}, payload?: object) =>
    t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });

  beforeAll(async () => {
    t = await pushApp();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await sql('delete from push_tokens');
    await servicesOn(t);
  });

  it('registers a token for a member, an operator and a device in profile mode', async () => {
    expect(
      (await call('POST', '/v1/push/tokens', mia, { kind: 'fcm', token: ' a1 ' })).statusCode,
    ).toBe(200);
    // The console's browser subscription: a web token for an operator (v0.6 paging).
    const web = await call('POST', '/v1/push/tokens', olivia, { kind: 'web', subscription });
    expect(web.json()).toEqual({ id: expect.any(String) });
    await call('POST', '/v1/push/tokens', tablet, { kind: 'apns', token: 'i1' });
    await call('POST', '/v1/push/tokens', tabletAsProfile, { kind: 'apns', token: 'i2' });
    expect(
      (await rows()).map((r) => [r.kind, r.value, r.recipient_kind, r.recipient_id, r.account_id]),
    ).toEqual([
      ['fcm', 'a1', 'member', MINIMAL.member.id, null],
      ['web', JSON.stringify(subscription), 'operator', MINIMAL.owner.id, null],
      ['apns', 'i1', 'device', DEVICE, MINIMAL.account.id],
      ['apns', 'i2', 'device', DEVICE, MINIMAL.account.id],
    ]);
  });

  it('moves a token to whoever registers it last', async () => {
    const first = (await call('POST', '/v1/push/tokens', mia, { kind: 'fcm', token: 'a1' })).json();
    const again = (
      await call('POST', '/v1/push/tokens', tablet, { kind: 'fcm', token: 'a1' })
    ).json();
    expect(again).toEqual(first);
    expect((await rows()).map((r) => r.recipient_kind)).toEqual(['device']);
  });

  it('refuses a bad token, an anonymous caller and an agent', async () => {
    const insecure = { ...subscription, endpoint: 'http://push.example.test/abc' };
    expect(
      (await call('POST', '/v1/push/tokens', mia, { kind: 'web', subscription: insecure }))
        .statusCode,
    ).toBe(400);
    expect(
      (await call('POST', '/v1/push/tokens', mia, { kind: 'sms', token: 'x' })).statusCode,
    ).toBe(400);
    expect(
      (await call('POST', '/v1/push/tokens', mia, { kind: 'fcm', token: ' ' })).statusCode,
    ).toBe(400);
    expect(
      (await call('POST', '/v1/push/tokens', {}, { kind: 'fcm', token: 'a' })).statusCode,
    ).toBe(401);
    const agent = actAs({ kind: 'agent', id: uuidv7() });
    expect(
      (await call('POST', '/v1/push/tokens', agent, { kind: 'fcm', token: 'a' })).statusCode,
    ).toBe(403);
    expect(await rows()).toEqual([]);
  });

  it("removes the caller's own token only", async () => {
    const { id } = (
      await call('POST', '/v1/push/tokens', tablet, { kind: 'apns', token: 'i1' })
    ).json();
    expect((await call('DELETE', `/v1/push/tokens/${id}`, mia)).statusCode).toBe(404);
    expect((await call('DELETE', `/v1/push/tokens/${id}`, tabletAsProfile)).json()).toEqual({
      ok: true,
    });
    expect(await rows()).toEqual([]);
  });

  it('tells the app which kinds it can send, and web push’s key', async () => {
    const setup = async (headers = tablet) => (await call('GET', '/v1/push/setup', headers)).json();
    expect(await setup()).toEqual({
      kinds: ['fcm', 'apns', 'web'],
      firebase: null,
      webPushKey: null,
      fake: true,
    });
    await servicesOn(t, 'test-apns');
    expect(await setup(mia)).toEqual({
      kinds: ['apns'],
      firebase: null,
      webPushKey: null,
      fake: false,
    });
    await servicesOn(t, 'test-fcm', 'test-web');
    expect(await setup(olivia)).toEqual({
      kinds: ['fcm', 'web'],
      firebase: null,
      webPushKey: 'made-up-public-key',
      fake: false,
    });
    expect((await call('GET', '/v1/push/setup')).statusCode).toBe(401);
  });

  it('exports and deletes an account’s tokens, keeping a member’s who has another account', async () => {
    await call('POST', '/v1/push/tokens', mia, { kind: 'fcm', token: 'mia-android' });
    await call('POST', '/v1/push/tokens', tablet, { kind: 'apns', token: 'tablet-ios' });
    await call('POST', '/v1/push/tokens', olivia, { kind: 'web', subscription });
    const ctx = t.app.ctx();
    // Every module answers an export; push's part is its own file.
    const files = await exportFiles(t.app, MINIMAL.account.id);
    const listed = (files['push/tokens.json'] ?? []) as { kind: string }[];
    expect(listed.map((r) => r.kind)).toEqual(['fcm', 'apns']);
    expect(listed[0]).toMatchObject({
      recipientKind: 'member',
      createdAt: expect.stringMatching(/Z$/),
    });
    expect(JSON.stringify(files)).not.toMatch(/mia-android|tablet-ios/);

    // Mia also belongs to another account: deleting this one keeps their token.
    const em = t.app.orm.em.fork();
    const other = uuidv7();
    em.create(Account, { id: other, displayId: 'T-PUSH01', kind: 'default', defaultLocale: 'en' });
    em.create(AccountMember, {
      accountId: other,
      userId: MINIMAL.member.id,
      role: 'owner',
      isPrimary: false,
    });
    await em.flush();
    const remove = async (accountId: string) =>
      deleteAccount(ctx, {
        accountId,
        // As the privacy module does: who goes with the account is read before any hook runs.
        userIds: await accountUserIds(ctx, accountId),
        anonymousId: uuidv7(),
      });
    await remove(MINIMAL.account.id);
    expect((await rows()).map((r) => r.value)).toEqual([
      'mia-android',
      JSON.stringify(subscription),
    ]);

    // Their other account goes too: now they go with it, and so does their token.
    await remove(other);
    expect((await rows()).map((r) => r.recipient_kind)).toEqual(['operator']);
    const none = await exportFiles(t.app, MINIMAL.account.id);
    expect(none['push/tokens.json']).toBeUndefined();
  });

  it('allows one provider per kind, each a push service', () => {
    const [fcm] = providers;
    if (!fcm) throw new Error('no provider');
    expect(() => pushModule({ providers: [fcm, { ...fcm, key: 'other' }] })).toThrow(
      /Two push providers/,
    );
    const mail = { ...fcm, service: { ...fcm.service, channel: 'email' as const } };
    expect(() => pushModule({ providers: [mail] })).toThrow(/isn't a push service/);
  });

  it('migrates down and up again', async () => {
    const em = t.app.orm.em.fork();
    const sets = t.app.migrationSets();
    const tables = async () =>
      (await em.execute("select 1 from pg_tables where tablename = 'push_tokens'")).length;
    expect(await migrateDown(em, sets)).toBe('push/0001-init');
    expect(await tables()).toBe(0);
    expect(await migrateUp(em, sets)).toEqual(['push/0001-init']);
    expect(await tables()).toBe(1);
  });
});
