// Admin › API keys: an Owner makes a key, sees it once, lists and revokes keys; a key never carries
// a role its maker lacks; creating and revoking are audited without the key. Made-up IDs only.
import { createHash } from 'node:crypto';
import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import { actAs, createTestApp, type TestApp, testRedisKeys } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { createKey } from './api-keys.ts';
import { connectModule } from './manifest.ts';
import {
  bearer,
  OWNER,
  owner,
  rules,
  SUPPORT,
  seedOperators,
  setOperator,
  shelf,
  support,
  withKey,
} from './test/shelf.ts';

const modules = [
  identityModule({ roles: ['support', 'content'] }),
  audit,
  connectModule(),
  shelf,
  rules,
];
const v06 = (features: string[]) => ({ buffcore: '0.6.0', features: features as never });

describe('API keys', () => {
  let t: TestApp;
  const create = (payload: Record<string, unknown>, headers: Record<string, string> = owner) =>
    t.server.inject({ method: 'POST', url: '/v1/admin/api-keys', payload, headers });
  const list = async () =>
    (await t.server.inject({ url: '/v1/admin/api-keys', headers: owner })).json().items as {
      id: string;
      status: string;
    }[];
  const revoke = (id: string, headers: Record<string, string> = owner) =>
    t.server.inject({ method: 'POST', url: `/v1/admin/api-keys/${id}/revoke`, headers });
  const make = async (payload: Record<string, unknown>) => {
    const res = await create(payload);
    expect(res.statusCode).toBe(200);
    return res.json() as { key: Record<string, unknown> & { id: string }; secret: string };
  };

  beforeAll(async () => {
    t = await createTestApp({ modules, product: v06(['ai', 'api-keys', 'ai-gateway']) });
    await seedOperators(t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('shows a key once and keeps only its hash', async () => {
    const res = await create(
      { kind: 'api', name: 'Nightly report', roles: ['support', 'support'] },
      { ...owner, 'idempotency-key': 'same-twice' },
    );
    expect(res.statusCode).toBe(200);
    const { key, secret } = res.json();
    expect(secret).toMatch(/^sk_api_[0-9a-f]{64}$/);
    expect(key).toMatchObject({
      kind: 'api',
      name: 'Nightly report',
      prefix: secret.slice(0, 13),
      operatorId: OWNER,
      roles: ['support'],
      status: 'active',
      lastUsedAt: null,
      revokedAt: null,
    });
    const [row] = await t.app.orm.em
      .fork()
      .execute('select * from api_keys where id = ?', [key.id]);
    expect(row?.key_hash).toBe(createHash('sha256').update(secret).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(secret.slice(13));
    expect(JSON.stringify(await list())).not.toContain(secret.slice(13));

    // The same Idempotency-Key makes a new key: an answer with a key is never kept to replay.
    const again = await create(
      { kind: 'api', name: 'Nightly report', roles: ['support'] },
      { ...owner, 'idempotency-key': 'same-twice' },
    );
    expect(again.headers['idempotent-replay']).toBeUndefined();
    expect(again.json().secret).not.toBe(secret);
    for (const name of await testRedisKeys(t.app.redis, `${t.app.keyPrefix}*`)) {
      expect((await t.app.redis.get(name)) ?? '').not.toContain(secret.slice(13));
    }
  });

  it('expires in 90 days unless told otherwise, and in a year at most', async () => {
    const days = (iso: unknown) => (new Date(String(iso)).getTime() - Date.now()) / 86_400_000;
    const { key } = await make({ kind: 'api', name: 'Default', roles: ['content'] });
    expect(days(key.expiresAt)).toBeCloseTo(90, 1);
    const year = await make({ kind: 'api', name: 'Long', roles: ['content'], expiresInDays: 365 });
    expect(days(year.key.expiresAt)).toBeCloseTo(365, 1);
    const longer = await create({
      kind: 'api',
      name: 'Too long',
      roles: ['content'],
      expiresInDays: 366,
    });
    expect(longer.statusCode).toBe(400);
  });

  it('refuses a role that doesn’t exist, an API key without roles, and a gateway key with them ignored', async () => {
    const unknown = await create({ kind: 'api', name: 'Wizard', roles: ['support', 'wizard'] });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({
      code: 'validation_failed',
      details: { unknownRoles: ['wizard'], roles: ['owner', 'support', 'content'] },
    });
    expect((await create({ kind: 'api', name: 'None', roles: [] })).statusCode).toBe(400);
    expect((await create({ kind: 'nope', name: 'Odd' })).statusCode).toBe(400);
    const gateway = await make({ kind: 'gateway', name: 'Chat app', roles: ['owner'] });
    expect(gateway.secret).toMatch(/^sk_gw_[0-9a-f]{64}$/);
    expect(gateway.key).toMatchObject({
      kind: 'gateway',
      roles: [],
      prefix: gateway.secret.slice(0, 12),
    });
  });

  it('refuses roles beyond its maker’s, at creation', async () => {
    const ctx = t.app.ctx({ actor: { kind: 'operator', id: SUPPORT, roles: ['support'] } });
    const api = (roles: string[]) =>
      createKey(ctx, { kind: 'api', name: 'Mine', roles, expiresInDays: 30 });
    await expect(api(['support', 'content'])).rejects.toMatchObject({
      code: 'forbidden',
      details: { beyond: ['content'] },
    });
    await expect(api(['owner'])).rejects.toMatchObject({ details: { beyond: ['owner'] } });
    await expect(
      createKey(ctx, { kind: 'gateway', name: 'Mine', expiresInDays: 30 }),
    ).rejects.toMatchObject({ code: 'forbidden', details: { needs: ['owner'] } });
    expect((await api(['support'])).key.roles).toEqual(['support']);
    // Only an operator makes keys, and through HTTP only an Owner.
    const system = createKey(t.app.ctx(), {
      kind: 'api',
      name: 'X',
      roles: ['support'],
      expiresInDays: 1,
    });
    await expect(system).rejects.toMatchObject({ code: 'forbidden' });
    const bySupport = await create({ kind: 'api', name: 'Mine', roles: ['support'] }, support);
    expect(bySupport.json()).toMatchObject({ code: 'forbidden', details: { needs: ['owner'] } });
    const twoStep = actAs({ kind: 'operator', id: OWNER, roles: ['owner'], needsTwoFactor: true });
    expect(
      (await create({ kind: 'api', name: 'X', roles: ['support'] }, twoStep)).json().code,
    ).toBe('two_factor_required');
  });

  it('is never made, listed or revoked through a key: credentials stay in the console', async () => {
    const { key, secret } = await make({ kind: 'api', name: 'Strong', roles: ['owner'] });
    for (const res of [
      await t.server.inject({ url: '/v1/admin/api-keys', headers: withKey(secret) }),
      await create({ kind: 'api', name: 'Child', roles: ['owner'] }, withKey(secret)),
      await revoke(key.id, withKey(secret)),
    ]) {
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
    }
  });

  it('lists keys newest first, with whether each works now', async () => {
    const live = await make({ kind: 'api', name: 'Live', roles: ['support'] });
    const gone = await make({ kind: 'api', name: 'Gone', roles: ['support'] });
    await revoke(gone.key.id);
    const old = await make({ kind: 'api', name: 'Old', roles: ['support'] });
    await t.app.orm.em
      .fork()
      .execute("update api_keys set expires_at = now() - interval '1 day' where id = ?", [
        old.key.id,
      ]);
    const theirs = (
      await createKey(t.app.ctx({ actor: { kind: 'operator', id: SUPPORT, roles: ['support'] } }), {
        kind: 'api',
        name: 'Support’s',
        roles: ['support'],
        expiresInDays: 30,
      })
    ).key;
    const newest = (await list()).slice(0, 4);
    expect(newest.map((k) => [k.id, k.status])).toEqual([
      [theirs.id, 'active'],
      [old.key.id, 'expired'],
      [gone.key.id, 'revoked'],
      [live.key.id, 'active'],
    ]);
    // A key works only while its operator is active and holds one of its roles.
    const theirStatus = async () => (await list()).find((k) => k.id === theirs.id)?.status;
    await setOperator(t.app, SUPPORT, { status: 'disabled' });
    expect(await theirStatus()).toBe('inactive');
    await setOperator(t.app, SUPPORT, { status: 'active', roles: ['content'] });
    expect(await theirStatus()).toBe('inactive');
    await setOperator(t.app, SUPPORT, { roles: ['support'] });
    expect(await theirStatus()).toBe('active');
  });

  it('revokes at once; a second revoke keeps the first time; an unknown key is not found', async () => {
    const { key, secret } = await make({ kind: 'api', name: 'Short-lived', roles: ['support'] });
    expect(
      (
        await t.server.inject({
          url: '/v1/admin/books',
          headers: { ...withKey(secret), 'x-account-id': uuidv7() },
        })
      ).statusCode,
    ).toBe(200);
    const first = await revoke(key.id);
    expect(first.json()).toMatchObject({ id: key.id, status: 'revoked' });
    expect(
      (await t.server.inject({ url: '/v1/admin/books', headers: withKey(secret) })).statusCode,
    ).toBe(401);
    const second = await revoke(key.id);
    expect(second.json().revokedAt).toBe(first.json().revokedAt);
    expect((await revoke(uuidv7())).statusCode).toBe(404);
  });

  it('audits making and revoking, by the Owner, without the key', async () => {
    const { key, secret } = await make({ kind: 'api', name: 'Audited', roles: ['support'] });
    await revoke(key.id);
    const rows = await t.app.orm.em
      .fork()
      .execute<{ action: string; actor_id: string; result: string; object_id: string | null }[]>(
        "select * from audit_log where action like 'connect.%_key' order by at",
      );
    expect(rows.map((r) => r.action)).toContain('connect.create_key');
    expect(rows.find((r) => r.object_id === key.id)).toMatchObject({
      action: 'connect.revoke_key',
      actor_id: OWNER,
      result: 'ok',
    });
    expect(rows.filter((r) => r.result === 'ok').every((r) => r.actor_id === OWNER)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(secret.slice(7));
  });

  it('round-trips its migrations', async () => {
    const em = t.app.orm.em.fork();
    const tables = async () =>
      (
        await em.execute<{ name: string }[]>(
          `select table_name as name from information_schema.tables
           where table_name = 'api_keys' or table_name like 'oauth%' order by table_name`,
        )
      ).map((r) => r.name);
    const all = await tables();
    expect(all).toHaveLength(8);
    // Member keys' and machine keys' own tables, which their tests check.
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0005-intake-webhooks');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0004-member-keys');
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0003-machine-keys');
    expect(await tables()).toEqual(all);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0002-oauth');
    expect(await tables()).toEqual(['api_keys']);
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0001-init');
    expect(await tables()).toEqual([]);
    expect(await migrateUp(em, t.app.migrationSets())).toEqual([
      'connect/0001-init',
      'connect/0002-oauth',
      'connect/0003-machine-keys',
      'connect/0004-member-keys',
      'connect/0005-intake-webhooks',
    ]);
    expect(await tables()).toEqual(all);
  });
});

describe('API keys with only mcp-server on', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules, product: v06(['mcp-server']) });
    await seedOperators(t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('serves no keys, and takes none', async () => {
    const created = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/api-keys',
      payload: { kind: 'api', name: 'X', roles: ['support'] },
      headers: owner,
    });
    expect(created.statusCode).toBe(404);
    expect((await t.server.inject({ url: '/v1/admin/api-keys', headers: owner })).statusCode).toBe(
      404,
    );
    const revoked = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/api-keys/${uuidv7()}/revoke`,
      headers: owner,
    });
    expect(revoked.statusCode).toBe(404);
    // Keys made while api-keys was on stop working when it is off.
    const ctx = t.app.ctx({ actor: { kind: 'operator', id: OWNER, roles: ['owner'] } });
    await expect(
      createKey(ctx, { kind: 'api', name: 'X', roles: ['support'], expiresInDays: 1 }),
    ).rejects.toMatchObject({ code: 'not_found' });
    const res = await t.server.inject({ url: '/v1/books/open', headers: withKey('sk_api_0') });
    expect(res.json()).toMatchObject({ code: 'api_key_invalid' });
    // Nor does the gateway take a key without ai-gateway.
    const gateway = await t.server.inject({
      url: '/v1/gateway/models',
      headers: bearer('sk_gw_0'),
    });
    expect(gateway.json()).toMatchObject({ code: 'api_key_invalid' });
  });
});

describe('gateway keys without ai-gateway', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules, product: v06(['api-keys']) });
    await seedOperators(t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('can’t be made', async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/api-keys',
      payload: { kind: 'gateway', name: 'Chat app' },
      headers: owner,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'not_found', details: { feature: 'ai-gateway' } });
  });
});
