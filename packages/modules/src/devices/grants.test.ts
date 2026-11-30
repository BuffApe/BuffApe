import { createHash } from 'node:crypto';
import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import type { TestApp } from '@buffcore/server/testing';
import { testRedisKeys } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { accountUserIds } from '../identity/privacy.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { deviceRecipient } from '../notifications/index.ts';
import { onDeleteProfile } from '../profiles/index.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { deleteAccount, exportFiles } from '../shared/test/privacy.ts';
import { actAs } from '../testing.ts';
import { grantKey, hashSecret } from './grants.ts';
import {
  device,
  devicesApp,
  OTHER,
  otherMember,
  owner,
  setPin,
  signInMember,
  unconsented,
} from './testing.ts';

const ACCOUNT = MINIMAL.account.id;
const { first, second } = PROFILES;

describe('device grants', () => {
  let t: TestApp;
  let mia: { cookie: string };

  const call = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    headers = {},
    payload?: object,
  ) => t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  /** The member turns their own device into profile mode: the grant's secret and the device. */
  const grant = async (profileIds = [first.id, second.id], name = 'Kitchen tablet') => {
    const res = await call('POST', `/v1/accounts/${ACCOUNT}/devices`, mia, { name, profileIds });
    expect(res.statusCode).toBe(200);
    return res.json() as { secret: string; device: { id: string; profileIds: string[] } };
  };
  const whoami = (headers: Record<string, string>) => call('GET', '/v1/test/whoami', headers);
  /** Where the authenticate hook caches a grant. */
  const cacheKey = (secret: string) => grantKey(t.app, hashSecret(secret));

  beforeAll(async () => {
    t = await devicesApp({
      pairing: { digits: 6, minutes: 10 },
      gate: { digits: 4, tries: 3, waitSeconds: 30 },
    });
    mia = { cookie: await signInMember(t) };
    await setPin(t, mia.cookie, '2468'); // profile mode needs one first (gate.test.ts)
  });
  afterAll(async () => t?.close());
  beforeEach(() => unconsented.clear());

  it('turns the member’s own device into profile mode, with no code', async () => {
    const { secret, device: made } = await grant();
    expect(secret).toMatch(/^[\w-]{40,}$/);
    expect(made).toMatchObject({ accountId: ACCOUNT, name: 'Kitchen tablet', lastSeenAt: null });
    expect(made.profileIds).toEqual([first.id, second.id]);

    const me = await call('GET', '/v1/device', device(secret));
    expect(me.json()).toEqual({
      device: { id: made.id, accountId: ACCOUNT, name: 'Kitchen tablet' },
      profiles: [
        { id: first.id, displayName: first.name, locale: 'en' },
        { id: second.id, displayName: second.name, locale: 'en' },
      ],
    });
    // A member is no device; nor is anyone without a grant.
    expect((await call('GET', '/v1/device', mia)).statusCode).toBe(403);
    expect((await call('GET', '/v1/device')).statusCode).toBe(401);
  });

  it('tells notifications a device’s account, and the language of a profile it may act as', async () => {
    const { device: made } = await grant([first.id]);
    const recipient = (deviceId: string, profileId: string | null) =>
      deviceRecipient.call(t.app, t.app.ctx(), { deviceId, profileId });
    expect(await recipient(made.id, first.id)).toEqual({ accountId: ACCOUNT, profileLocale: 'en' });
    // A profile the device can't act as, or none named: the account's language decides.
    expect(await recipient(made.id, second.id)).toEqual({
      accountId: ACCOUNT,
      profileLocale: null,
    });
    expect(await recipient(made.id, null)).toEqual({ accountId: ACCOUNT, profileLocale: null });
    expect(await recipient('01928c6e-0000-7000-8000-0000000000ff', null)).toBeNull();
  });

  it('acts as the device, then as a profile its grant names: never with member accounts', async () => {
    const { secret, device: made } = await grant();
    const claims = { deviceId: made.id, accountId: ACCOUNT };
    // The device acts for no account: its own is in the claims, which only devices reads.
    expect((await whoami(device(secret))).json()).toEqual({
      kind: 'device',
      id: made.id,
      claims: { ...claims, profileIds: [first.id, second.id] },
    });
    expect((await whoami(device(secret, first.id))).json()).toEqual({
      kind: 'profile',
      id: first.id,
      accountId: ACCOUNT,
      locale: 'en',
      claims,
    });
  });

  it('is never a member nor an operator: an operator route refuses it, even one naming it', async () => {
    const { secret } = await grant();
    for (const headers of [device(secret), device(secret, first.id)]) {
      expect((await call('GET', '/v1/admin/test/whoami', headers)).statusCode).toBe(403);
      for (const url of [
        `/v1/accounts/${ACCOUNT}/privacy/requests`,
        `/v1/admin/accounts/${ACCOUNT}/privacy/requests`,
        `/v1/admin/profiles?accountId=${ACCOUNT}`,
      ]) {
        expect((await call('GET', url, headers)).statusCode).toBe(403);
      }
      const asked = await call('POST', `/v1/accounts/${ACCOUNT}/privacy/deletions`, headers, {});
      expect(asked.statusCode).toBe(403);
    }
    // The Owner passes the operator route the device can't.
    expect((await call('GET', '/v1/admin/test/whoami', owner)).json()).toEqual({
      kind: 'operator',
    });
  });

  it('acts only as its own profiles', async () => {
    const { secret } = await grant([first.id]);
    for (const other of [second.id, OTHER.profile, PROFILES.test.id, 'not-an-id']) {
      const res = await whoami(device(secret, other));
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('profile_not_on_device');
    }
  });

  it('reaches only routes that name its kinds: a member route answers it 403', async () => {
    const { secret } = await grant();
    for (const headers of [device(secret), device(secret, first.id)]) {
      for (const url of [
        '/v1/me',
        `/v1/accounts/${ACCOUNT}/profiles`,
        `/v1/accounts/${ACCOUNT}/devices`,
      ]) {
        const res = await call('GET', url, headers);
        expect(res.statusCode).toBe(403);
        expect(res.json().code).toBe('forbidden');
      }
      const write = await call('POST', `/v1/accounts/${ACCOUNT}/devices`, headers, {
        name: 'Another',
        profileIds: [first.id],
      });
      expect(write.statusCode).toBe(403);
      expect((await call('GET', `/v1/admin/accounts/${ACCOUNT}/devices`, headers)).statusCode).toBe(
        403,
      );
    }
  });

  it('wins over the member’s session cookie, which a device in profile mode may still hold', async () => {
    const { secret } = await grant();
    expect((await call('GET', '/v1/me', mia)).statusCode).toBe(200);
    const both = { ...mia, ...device(secret, first.id) };
    expect((await call('GET', '/v1/me', both)).statusCode).toBe(403);
    expect((await whoami(both)).json().kind).toBe('profile');
    // An unknown grant never falls back to the cookie's member.
    const stale = await call('GET', '/v1/me', { ...mia, ...device('no-such-grant') });
    expect(stale.statusCode).toBe(401);
    expect(stale.json().code).toBe('device_unknown');
  });

  it('refuses another account, its profiles, a test profile and an unknown one', async () => {
    const other = await call('POST', `/v1/accounts/${OTHER.account}/devices`, mia, {
      name: 'Theirs',
      profileIds: [OTHER.profile],
    });
    expect(other.statusCode).toBe(403);
    for (const id of [OTHER.profile, PROFILES.test.id]) {
      const res = await call('POST', `/v1/accounts/${ACCOUNT}/devices`, mia, {
        name: 'Mixed',
        profileIds: [first.id, id],
      });
      expect(res.statusCode).toBe(404);
      expect(res.json().details).toEqual({ profileIds: [id] });
    }
  });

  it('can’t grant, add or pick a profile missing a required consent', async () => {
    unconsented.add(second.id);
    const refused = await call('POST', `/v1/accounts/${ACCOUNT}/devices`, mia, {
      name: 'Tablet',
      profileIds: [first.id, second.id],
    });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({
      code: 'consent_required',
      details: { profileId: second.id, kinds: ['parental'] },
    });

    const { secret, device: made } = await grant([first.id]);
    const add = await call('PATCH', `/v1/devices/${made.id}`, mia, {
      profileIds: [first.id, second.id],
    });
    expect(add.json().code).toBe('consent_required');

    // Granted while consented, then withdrawn: the profile can't be picked and leaves the picker.
    unconsented.clear();
    await call('PATCH', `/v1/devices/${made.id}`, mia, { profileIds: [first.id, second.id] });
    unconsented.add(second.id);
    const picked = await whoami(device(secret, second.id));
    expect(picked.statusCode).toBe(403);
    expect(picked.json().code).toBe('consent_required');
    const picker = (await call('GET', '/v1/device', device(secret))).json();
    expect(picker.profiles.map((p: { id: string }) => p.id)).toEqual([first.id]);
  });

  it('fails a removed device’s next request, even with its grant cached', async () => {
    const { secret, device: made } = await grant();
    expect((await whoami(device(secret, first.id))).statusCode).toBe(200);
    const stale = await t.app.redis.get(cacheKey(secret));
    expect(stale).toBeTruthy();
    expect((await call('DELETE', `/v1/devices/${made.id}`, otherMember)).statusCode).toBe(404);
    expect((await call('DELETE', `/v1/devices/${made.id}`, mia)).json()).toEqual({ ok: true });
    expect(await t.app.redis.get(cacheKey(secret))).toBeNull();
    const refused = async () => {
      for (const headers of [device(secret), device(secret, first.id)]) {
        const res = await whoami(headers);
        expect(res.statusCode).toBe(401);
        expect(res.json().code).toBe('device_unknown');
      }
    };
    await refused();
    // A request racing the removal could cache the grant again: the database still refuses it.
    await t.app.redis.set(cacheKey(secret), stale ?? '');
    await refused();
  });

  it('renames a device and changes its profiles, which its next request sees', async () => {
    const { secret, device: made } = await grant();
    expect((await whoami(device(secret, second.id))).statusCode).toBe(200); // cached now
    expect(
      (await call('PATCH', `/v1/devices/${made.id}`, otherMember, { name: 'X' })).statusCode,
    ).toBe(404);
    const changed = await call('PATCH', `/v1/devices/${made.id}`, mia, {
      name: 'Hall tablet',
      profileIds: [first.id, first.id],
    });
    expect(changed.json()).toMatchObject({ name: 'Hall tablet', profileIds: [first.id] });
    expect(await t.app.redis.get(cacheKey(secret))).toBeNull();
    expect((await whoami(device(secret, second.id))).json().code).toBe('profile_not_on_device');
    expect((await whoami(device(secret, first.id))).statusCode).toBe(200);
    // Even from a stale cache entry that still names the profile, the database refuses it.
    const stale = { deviceId: made.id, accountId: ACCOUNT, profileIds: [first.id, second.id] };
    await t.app.redis.set(cacheKey(secret), JSON.stringify(stale));
    expect((await whoami(device(secret, second.id))).json().code).toBe('profile_not_on_device');
  });

  it('lists an account’s devices for its members and the Owner, who can remove one (audited)', async () => {
    const { secret, device: made } = await grant([first.id], 'Listed');
    const mine = (await call('GET', `/v1/accounts/${ACCOUNT}/devices`, mia)).json();
    expect(mine.items.map((d: { id: string }) => d.id)).toContain(made.id);
    expect((await call('GET', `/v1/accounts/${ACCOUNT}/devices`, otherMember)).statusCode).toBe(
      403,
    );

    const admin = `/v1/admin/accounts/${ACCOUNT}/devices`;
    const support = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['support'] });
    expect((await call('GET', admin, support)).statusCode).toBe(403);
    expect((await call('DELETE', `/v1/admin/devices/${made.id}`, mia)).statusCode).toBe(403);
    const listed = (await call('GET', admin, owner)).json();
    // Who set it up, so People names them.
    expect(listed.items.find((d: { id: string }) => d.id === made.id)).toMatchObject({
      name: 'Listed',
      createdBy: MINIMAL.member.id,
    });

    expect((await call('DELETE', `/v1/admin/devices/${made.id}`, owner)).json()).toEqual({
      ok: true,
    });
    expect((await whoami(device(secret))).statusCode).toBe(401);
    const rows = await t.app.orm.em
      .fork()
      .execute(
        'select actor_kind, action, object_type, result from audit_log where object_id = ? order by at',
        [made.id],
      );
    const action = 'devices.remove_device';
    expect(rows).toEqual([
      { actor_kind: 'member', action, object_type: 'device', result: 'denied' },
      { actor_kind: 'operator', action, object_type: 'device', result: 'ok' },
    ]);
    expect((await call('DELETE', `/v1/admin/devices/${made.id}`, owner)).statusCode).toBe(404);
  });

  it('keeps the grant’s secret only hashed: in the database, and nowhere in Redis', async () => {
    const { secret, device: made } = await grant();
    await whoami(device(secret, first.id));
    const [row] = await t.app.orm.em
      .fork()
      .execute<{ secret_hash: string }[]>('select secret_hash from devices where id = ?', [
        made.id,
      ]);
    expect(row?.secret_hash).toBe(createHash('sha256').update(secret).digest('hex'));
    const keys = await testRedisKeys(t.app.redis, `${t.app.keyPrefix}*`);
    expect(keys.some((k) => k.includes(secret))).toBe(false);
    const values = await Promise.all(keys.map((k) => t.app.redis.get(k).catch(() => '')));
    expect(values.some((v) => v?.includes(secret))).toBe(false);
  });

  it('marks a device seen when its grant is read, at most once a cache period', async () => {
    const { secret, device: made } = await grant();
    await whoami(device(secret));
    const seen = (await call('GET', `/v1/accounts/${ACCOUNT}/devices`, mia))
      .json()
      .items.find((d: { id: string }) => d.id === made.id);
    expect(Date.now() - Date.parse(seen.lastSeenAt)).toBeLessThan(60_000);
  });

  it('stops a device at once when its profile or its account is being deleted', async () => {
    const em = t.app.orm.em.fork();
    const { secret } = await grant();
    await em.execute('update profiles set deleted_at = now() where id = ?', [second.id]);
    try {
      expect((await whoami(device(secret, second.id))).json().code).toBe('profile_not_on_device');
      const picker = (await call('GET', '/v1/device', device(secret))).json();
      expect(picker.profiles.map((p: { id: string }) => p.id)).toEqual([first.id]);
    } finally {
      await em.execute('update profiles set deleted_at = null where id = ?', [second.id]);
    }
    await em.execute('update accounts set deleted_at = now() where id = ?', [ACCOUNT]);
    try {
      for (const headers of [device(secret), device(secret, first.id)])
        expect((await whoami(headers)).json().code).toBe('device_unknown');
      // Nor can it get a new device while it is being deleted.
      const another = await call('POST', `/v1/accounts/${ACCOUNT}/devices`, mia, {
        name: 'Another',
        profileIds: [first.id],
      });
      expect(another.statusCode).toBe(404);
    } finally {
      await em.execute('update accounts set deleted_at = null where id = ?', [ACCOUNT]);
    }
  });

  it('lets the device headers through CORS from the app', async () => {
    const res = await t.server.inject({
      method: 'OPTIONS',
      url: '/v1/device',
      headers: {
        origin: t.app.env.APE_APP_URL,
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'x-ape-device,x-ape-profile',
      },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(t.app.env.APE_APP_URL);
    expect(String(res.headers['access-control-allow-headers'])).toBe('x-ape-device,x-ape-profile');
  });

  it('exports an account’s devices without secrets, and takes part in deletions', async () => {
    const { secret, device: made } = await grant([first.id, second.id], 'Exported');
    const ctx = t.app.ctx();
    // Every module answers an export; devices' part is its own file.
    const exported = await exportFiles(t.app, ACCOUNT);
    const files = exported['devices/devices.json'] as { id: string }[];
    expect(files.find((d) => d.id === made.id)).toMatchObject({ name: 'Exported' });
    expect(JSON.stringify(files)).not.toMatch(/secret/i);
    const other = await exportFiles(t.app, OTHER.account);
    expect(other['devices/devices.json']).toBeUndefined();

    await whoami(device(secret, second.id)); // cached now
    const anonymousId = uuidv7();
    await onDeleteProfile.call(t.app, ctx, {
      profileId: second.id,
      accountId: ACCOUNT,
      anonymousId,
    });
    expect((await whoami(device(secret, second.id))).json().code).toBe('profile_not_on_device');
    expect((await whoami(device(secret, first.id))).statusCode).toBe(200);
    // A test profile has no account: every module answers that nothing is left to remove.
    const answers = await onDeleteProfile.call(t.app, ctx, {
      profileId: PROFILES.test.id,
      accountId: null,
      anonymousId,
    });
    for (const answer of answers) expect(answer).toEqual({});

    await deleteAccount(ctx, {
      accountId: ACCOUNT,
      userIds: await accountUserIds(ctx, ACCOUNT),
      deviceIds: [made.id],
      anonymousId,
    });
    expect((await whoami(device(secret))).json().code).toBe('device_unknown');
    // The account went with its members (identity's part), and its devices with it.
    const left = await t.app.orm.em
      .fork()
      .execute('select id from devices where account_id = ?', [ACCOUNT]);
    expect(left).toEqual([]);
  });

  it('migrates down and up again', async () => {
    const em = t.app.orm.em.fork();
    const tables = async () =>
      (
        await em.execute<{ tablename: string }[]>(
          "select tablename from pg_tables where tablename in ('devices', 'profile_gates') order by 1",
        )
      ).map((r) => r.tablename);
    const sets = t.app.migrationSets();
    expect(await migrateDown(em, sets)).toBe('devices/0002-profile-gates');
    expect(await tables()).toEqual(['devices']);
    expect(await migrateDown(em, sets)).toBe('devices/0001-init');
    expect(await tables()).toEqual([]);
    expect(await migrateUp(em, sets)).toEqual(['devices/0001-init', 'devices/0002-profile-gates']);
    expect(await tables()).toEqual(['devices', 'profile_gates']);
  });
});
