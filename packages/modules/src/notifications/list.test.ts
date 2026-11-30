import { defineProduct } from '@buffcore/config';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { Account, AccountMember, User } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { RETENTION_DEFAULTS } from '../privacy/config.ts';
import { deviceKindsModule, deviceOn, profileOn } from '../shared/test/kinds.ts';
import { deleteAccount, deleteProfile, exportFiles, retain } from '../shared/test/privacy.ts';
import { Notification, NotificationSettings } from './entities.ts';
import { listInApp, unreadCount } from './in-app.ts';
import { notificationKinds } from './kinds.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['in-app-notifications'],
});

/** Made-up people: Noa has an account of their own; a tablet of Mia's account with two profiles. */
const NOA = { user: uuidv7(), account: uuidv7() };
const DEVICE = uuidv7();
const ANA = uuidv7();
const BEN = uuidv7();

const testing = defineModule({
  key: 'testing',
  description: 'Test helpers: a kind with a label.',
  contributes: [
    notificationKinds.add({
      'test.note_ready': {
        label: 'test.note.label',
        to: ['member', 'operator', 'device'],
        channels: ['in-app'],
        text: () => ({ title: 'unused', body: 'unused' }),
      },
    } as never),
  ],
  catalog: {
    en: { 'test.note.label': 'Notes ready' },
    es: { 'test.note.label': 'Notas listas' },
  },
});

const mia = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] });
const noa = actAs({ kind: 'member', id: NOA.user, accountIds: [NOA.account] });
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'], locale: 'es' });
const support = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['support'] });
const tablet = actAs(deviceOn(DEVICE, MINIMAL.account.id, [ANA, BEN]));
const tabletAsAna = actAs(profileOn(DEVICE, MINIMAL.account.id, ANA));

type Input = Record<string, unknown>;

describe('the in-app list and the delivery log', () => {
  let t: TestApp;
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  type Headers = Record<string, string>;
  const get = (url: string, headers: Headers) => t.server.inject({ method: 'GET', url, headers });
  const post = (url: string, headers: Headers) => t.server.inject({ method: 'POST', url, headers });

  /** Write rows as `notify` would, oldest first; answers their IDs in that order. */
  async function rows(...inputs: Input[]): Promise<string[]> {
    const em = t.app.orm.em.fork();
    const ids: string[] = [];
    const start = Date.now() - inputs.length * 1000;
    for (const input of inputs) {
      const id = uuidv7();
      ids.push(id);
      em.create(Notification, {
        id,
        createdAt: new Date(start + ids.length * 1000),
        kind: 'test.note_ready',
        channel: 'in-app',
        recipientKind: 'member',
        recipientId: MINIMAL.member.id,
        accountId: MINIMAL.account.id,
        profileId: null,
        locale: 'en',
        status: 'sent',
        inAppTitle: `Title ${ids.length}`,
        inAppBody: 'Body',
        link: '/notes',
        ...input,
      } as never);
    }
    await em.flush();
    return ids;
  }
  const ids = (res: { json: () => { items: { id: string }[] } }) =>
    res.json().items.map((i) => i.id);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [...buffcoreModules(product), testing, deviceKindsModule],
      product,
    });
    const em = t.app.orm.em.fork();
    await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
    const now = new Date();
    em.create(User, {
      id: NOA.user,
      name: 'Noa Made-up',
      email: 'noa@example.test',
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    em.create(Account, { id: NOA.account, displayId: 'T-NOA001', kind: 'default' });
    em.create(AccountMember, {
      accountId: NOA.account,
      userId: NOA.user,
      role: 'owner',
      isPrimary: true,
    });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  beforeEach(async () => {
    await sql('delete from notifications');
    await sql('delete from notification_settings');
  });

  describe('the in-app list', () => {
    it('pages newest first, counts unread, and marks one or all read', async () => {
      const [a, b, c] = await rows({}, {}, {});
      const first = await get('/v1/notifications?limit=2', mia);
      expect(first.statusCode).toBe(200);
      expect(ids(first)).toEqual([c, b]);
      expect(first.json().items[0]).toMatchObject({
        kind: 'test.note_ready',
        title: 'Title 3',
        body: 'Body',
        link: '/notes',
        readAt: null,
      });
      const next = await get(`/v1/notifications?limit=2&cursor=${first.json().nextCursor}`, mia);
      expect(ids(next)).toEqual([a]);
      expect(next.json().nextCursor).toBeNull();

      expect((await get('/v1/notifications/unread-count', mia)).json()).toEqual({ count: 3 });
      expect((await post(`/v1/notifications/${b}/read`, mia)).statusCode).toBe(200);
      const readAt = (await get('/v1/notifications', mia)).json().items[1].readAt;
      expect(readAt).toEqual(expect.any(String));
      await post(`/v1/notifications/${b}/read`, mia);
      expect((await get('/v1/notifications', mia)).json().items[1].readAt).toBe(readAt);
      expect((await get('/v1/notifications/unread-count', mia)).json()).toEqual({ count: 2 });

      expect((await post('/v1/notifications/read-all', mia)).statusCode).toBe(200);
      expect((await get('/v1/notifications/unread-count', mia)).json()).toEqual({ count: 0 });
    });

    it("never shows or marks another person's rows, or a row on another channel", async () => {
      const [miaRow, , , email] = await rows(
        {},
        { recipientId: NOA.user, accountId: NOA.account },
        { recipientKind: 'operator', recipientId: MINIMAL.owner.id, accountId: null },
        { channel: 'email', status: 'queued', title: null, body: null },
      );
      expect(ids(await get('/v1/notifications', mia))).toEqual([miaRow]);
      expect((await get('/v1/notifications', noa)).json().items).toHaveLength(1);
      expect((await get('/v1/notifications', owner)).json().items).toHaveLength(1);
      expect((await post(`/v1/notifications/${miaRow}/read`, noa)).statusCode).toBe(404);
      expect((await post(`/v1/notifications/${email}/read`, mia)).statusCode).toBe(404);
      await post('/v1/notifications/read-all', noa);
      expect((await get('/v1/notifications/unread-count', mia)).json()).toEqual({ count: 1 });
    });

    it('gives a device the rows naming no profile, and a profile those and its own', async () => {
      const onDevice = { recipientKind: 'device', recipientId: DEVICE };
      const [forAll, forAna, forBen] = await rows(
        onDevice,
        { ...onDevice, profileId: ANA },
        { ...onDevice, profileId: BEN },
        {},
      );
      expect(ids(await get('/v1/notifications', tablet))).toEqual([forAll]);
      expect(ids(await get('/v1/notifications', tabletAsAna))).toEqual([forAna, forAll]);
      expect((await get('/v1/notifications/unread-count', tabletAsAna)).json()).toEqual({
        count: 2,
      });
      expect((await post(`/v1/notifications/${forBen}/read`, tabletAsAna)).statusCode).toBe(404);
      await post('/v1/notifications/read-all', tabletAsAna);
      expect((await get('/v1/notifications/unread-count', tablet)).json()).toEqual({ count: 0 });
      const [ben] = await sql<{ read_at: Date | null }>(
        'select read_at from notifications where id = ?',
        [forBen],
      );
      expect(ben?.read_at).toBeNull();
    });
  });

  describe('the delivery log', () => {
    const log = (headers: Headers, account = MINIMAL.account.id, q = '') =>
      get(`/v1/admin/accounts/${account}/notifications${q}`, headers);

    it("lists an account's rows on every channel, by name and label, for the Owner only", async () => {
      await t.app.orm.em.fork().upsert(NotificationSettings, {
        userId: MINIMAL.member.id,
        off: {},
        quietHours: { from: '00:00', to: '23:59', timeZone: 'UTC' },
        updatedAt: new Date(),
      });
      const blank = { title: null, body: null, link: null };
      const [inApp, email, held, noService, failed] = await rows(
        {},
        { ...blank, channel: 'email', status: 'delivered', locale: 'es' },
        { ...blank, channel: 'push', status: 'held' },
        { ...blank, channel: 'push', status: 'failed', reason: 'off:fcm; off:apns' },
        { ...blank, channel: 'email', status: 'failed', reason: 'quota_exceeded' },
        { recipientId: NOA.user, accountId: NOA.account },
        { recipientKind: 'device', recipientId: DEVICE },
      );
      const res = await log(owner);
      expect(res.statusCode).toBe(200);
      const items = res.json().items as Record<string, unknown>[];
      expect(items).toHaveLength(6);
      const byId = new Map(items.map((i) => [i.id, i]));
      expect(byId.get(inApp)).toMatchObject({
        kind: 'test.note_ready',
        label: 'Notas listas',
        channel: 'in-app',
        recipientKind: 'member',
        to: MINIMAL.member.name,
        status: 'sent',
        title: 'Title 1',
        heldUntil: null,
      });
      expect(byId.get(email)).toMatchObject({ status: 'delivered', locale: 'es', title: null });
      expect(byId.get(held)).toMatchObject({ status: 'held', heldUntil: expect.any(String) });
      expect(byId.get(noService)).toMatchObject({ status: 'no-service', reason: null });
      expect(byId.get(failed)).toMatchObject({ status: 'failed', reason: 'quota_exceeded' });
      // A device's name comes from the devices feature, which this product leaves off.
      expect(items[0]).toMatchObject({ recipientKind: 'device', to: null });

      expect((await log(support)).statusCode).toBe(403);
      expect((await log(mia)).statusCode).toBe(403);
      expect((await log(owner, NOA.account)).json().items).toHaveLength(1);
    });

    it('pages newest first', async () => {
      const [a, b, c] = await rows({}, {}, {});
      const first = await log(owner, MINIMAL.account.id, '?limit=2');
      expect(ids(first)).toEqual([c, b]);
      const next = await log(owner, MINIMAL.account.id, `?cursor=${first.json().nextCursor}`);
      expect(ids(next)).toEqual([a]);
    });
  });

  describe('privacy', () => {
    const ctx = () => t.app.ctx();
    const left = async () =>
      (await sql<{ id: string }>('select id from notifications order by id')).map((r) => r.id);

    it('removes rows past their retention period', async () => {
      const [, recent] = await rows({}, {});
      const days = RETENTION_DEFAULTS.notifications;
      await sql(`update notifications set created_at = now() - make_interval(days => ?)`, [
        days + 1,
      ]);
      await sql('update notifications set created_at = now() where id = ?', [recent]);
      await retain(t.app, RETENTION_DEFAULTS);
      expect(await left()).toEqual([recent]);
    });

    it("exports an account's messages and its members' settings, without data", async () => {
      await t.app.orm.em.fork().upsert(NotificationSettings, {
        userId: MINIMAL.member.id,
        off: { 'test.note_ready': ['push'] },
        quietHours: null,
        updatedAt: new Date(),
      });
      const [mine] = await rows(
        { data: { title: 'secret' } },
        {
          recipientId: NOA.user,
          accountId: NOA.account,
        },
      );
      // Every module answers an export; notifications' part is its own files.
      const json = (await exportFiles(t.app, MINIMAL.account.id)) as Record<
        string,
        Record<string, unknown>[]
      >;
      expect(json['notifications/messages.json']?.map((m) => m.id)).toEqual([mine]);
      expect(json['notifications/messages.json']?.[0]).not.toHaveProperty('data');
      expect(json['notifications/messages.json']?.[0]).toMatchObject({ title: 'Title 1' });
      expect(json['notifications/settings.json']).toEqual([
        { userId: MINIMAL.member.id, off: { 'test.note_ready': ['push'] }, quietHours: null },
      ]);
    });

    it('deletes the rows naming a profile, and an account with the people who go with it', async () => {
      const [ana, mine] = await rows(
        { recipientKind: 'device', recipientId: DEVICE, profileId: ANA },
        {},
        { recipientId: NOA.user, accountId: NOA.account },
        // Sent while another account was Noa's primary one: found by `userIds`.
        { recipientId: NOA.user, accountId: uuidv7() },
      );
      const anonymousId = uuidv7();
      await deleteProfile(ctx(), { profileId: ANA, accountId: MINIMAL.account.id, anonymousId });
      expect(await left()).not.toContain(ana);
      await t.app.orm.em.fork().upsert(NotificationSettings, {
        userId: NOA.user,
        off: {},
        quietHours: null,
        updatedAt: new Date(),
      });
      await deleteAccount(ctx(), { accountId: NOA.account, userIds: [NOA.user], anonymousId });
      expect(await left()).toEqual([mine]);
      expect(await sql('select * from notification_settings')).toEqual([]);
    });
  });
});

describe('the in-app list without its feature', () => {
  it('is not found', async () => {
    const ctx = {
      app: { product: { features: [] } },
      actor: { kind: 'member', id: MINIMAL.member.id },
    } as never;
    await expect(listInApp(ctx, { limit: 25 })).rejects.toMatchObject({ code: 'not_found' });
    await expect(unreadCount(ctx)).rejects.toMatchObject({ code: 'not_found' });
  });
});
