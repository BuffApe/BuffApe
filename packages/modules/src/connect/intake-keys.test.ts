import { createHash } from 'node:crypto';
import { route } from '@buffcore/contracts';
import { diffSql, migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import {
  type Actor,
  type Ctx,
  can,
  defineExtension,
  defineModule,
  handle,
  reachableRoutes,
  runAction,
} from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { Account } from '../identity/entities.ts';
import { setAccountDeleted } from '../identity/index.ts';
import { identityModule } from '../identity/manifest.ts';
import { createIntakeKey, listIntakeKeys, revokeIntakeKey } from './intake-keys.ts';
import { authenticateKey, keyIsLive } from './key-auth.ts';
import {
  createMachineKey,
  listMachineKeys,
  machineOf,
  requireMachinePart,
  revokeMachineKey,
} from './machine-keys.ts';
import { connectModule } from './manifest.ts';

const ACCOUNT = uuidv7();
const owner: Actor = { kind: 'operator', id: uuidv7(), roles: ['owner'] };
const extension = (key: string) =>
  defineExtension({
    key,
    description: 'A sample outside-app intake for testing scoped credentials.',
    requires: { buffcore: '>=0.8.0 <0.9.0' },
    reads: [],
    hosts: [],
    routes: ['intake', 'ordinary', 'public'].map((name) =>
      handle(
        route({
          method: 'GET',
          path: `/v1/ext/${key}/${name}`,
          name: `read_${name}`,
          response: z.unknown(),
          actors: ['machine'],
          ...(name === 'intake' ? { intake: true as const } : {}),
          ...(name === 'public' ? { access: 'public' as const } : {}),
          description: 'Read the current machine identity to test the intake credential boundary.',
          closedBecause: 'This route uses dedicated machine credentials.',
        }),
        async (_req, ctx) => machineOf(ctx),
      ),
    ),
  });
const headers = (secret: string) => ({ 'x-machine-key': secret });

describe('extension intake keys', () => {
  let t: TestApp;
  const ctx = (key = 'alpha'): Ctx => ({ ...t.app.ctx({ actor: owner }), extension: key });
  const make = (accountId?: string) =>
    createIntakeKey(ctx(), {
      extension: 'alpha',
      name: 'Outside app',
      expiresInDays: 30,
      ...(accountId ? { accountId } : {}),
    });
  const sql = (query: string, values: unknown[] = []) =>
    t.app.orm.em.fork().execute<Record<string, unknown>[]>(query, values);
  const get = (secret: string, path = '/v1/ext/alpha/intake') =>
    t.server.inject({ url: path, headers: headers(secret) });
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule(),
        audit,
        connectModule({ machineKeys: true }),
        extension('alpha'),
        extension('beta'),
        defineModule({
          key: 'counterfeit',
          description: 'A core module using an extension-like path.',
          routes: [
            handle(
              route({
                method: 'GET',
                path: '/v1/ext/alpha/counterfeit',
                name: 'read_intake',
                intake: true,
                actors: ['machine'],
                response: z.unknown(),
              }),
              async () => ({ reached: true }),
            ),
          ],
        }),
      ],
      product: {
        features: ['machine-keys'],
        extensions: {
          alpha: { package: '@test/alpha', reads: [], hosts: [] },
          beta: { package: '@test/beta', reads: [], hosts: [] },
        },
      },
    });
    const em = t.app.orm.em.fork();
    em.create(Account, { id: ACCOUNT, displayId: 'T-INTAKE', kind: 'default' });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t.close();
  });

  it('makes product-held and account-held keys, stored hashed and audited without the secret', async () => {
    for (const accountId of [undefined, ACCOUNT]) {
      const { key, secret } = await make(accountId);
      expect(key).toMatchObject({
        extension: 'alpha',
        accountId: accountId ?? null,
        status: 'active',
      });
      expect(secret).toMatch(/^sk_mc_[0-9a-f]{64}$/);
      const rows = await sql('select * from machine_keys where id = ?', [key.id]);
      expect(rows[0]).toMatchObject({
        extension: 'alpha',
        account_id: accountId ?? null,
        key_hash: createHash('sha256').update(secret).digest('hex'),
      });
      expect(JSON.stringify(rows)).not.toContain(secret.slice(12));
      const response = await get(secret);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        keyId: key.id,
        extension: 'alpha',
        accountId: accountId ?? null,
        part: { type: 'extension', id: 'alpha' },
      });
      const actor = await authenticateKey(
        { headers: headers(secret), method: 'GET', routeOptions: { url: '/v1/ext/alpha/intake' } },
        t.app,
        { machineKeys: true },
      );
      expect(actor).toMatchObject({ kind: 'machine', claims: { extension: 'alpha' } });
      expect(await keyIsLive(ctx(), actor as Actor, { machineKeys: true })).toBe(true);
      const audits = await sql('select * from audit_log where object_id = ?', [key.id]);
      expect(audits).toMatchObject([
        {
          action: 'connect.create_intake_key',
          detail: { extension: 'alpha', accountId: accountId ?? null },
        },
      ]);
      expect(JSON.stringify(audits)).not.toContain(secret.slice(12));
    }
  });

  it('refuses other extensions, non-intake routes and public routes with 403', async () => {
    const { secret } = await make();
    for (const path of [
      '/v1/ext/beta/intake',
      '/v1/ext/alpha/ordinary',
      '/v1/ext/alpha/public',
      '/v1/gateway/models',
    ]) {
      expect((await get(secret, path)).statusCode).toBe(403);
      await expect(
        authenticateKey(
          { headers: headers(secret), method: 'GET', routeOptions: { url: path } },
          t.app,
          { machineKeys: true },
        ),
      ).rejects.toMatchObject({ status: 403 });
    }
    await expect(
      authenticateKey(
        { headers: headers(secret), method: 'POST', routeOptions: { url: '/v1/ext/alpha/intake' } },
        t.app,
        { machineKeys: true },
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('retains intake scope through internal calls, including public reads', async () => {
    const { secret } = await make();
    const actor = await authenticateKey(
      { headers: headers(secret), method: 'GET', routeOptions: { url: '/v1/ext/alpha/intake' } },
      t.app,
      { machineKeys: true },
    );
    const request = t.app.ctx({ actor });
    expect(await runAction(request, 'alpha.read_intake')).toMatchObject({ extension: 'alpha' });
    for (const key of ['alpha.read_ordinary', 'alpha.read_public', 'beta.read_intake']) {
      await expect(runAction(request, key)).rejects.toMatchObject({ status: 403 });
    }
    await expect(
      requireMachinePart(request, { type: 'account', id: ACCOUNT }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('refuses plain part keys on intake routes and keeps their ordinary access', async () => {
    const { key, secret } = await createMachineKey(ctx(), {
      part: { type: 'account', id: ACCOUNT },
      name: 'Ordinary machine',
      expiresInDays: 1,
    });
    for (const path of ['/v1/ext/alpha/intake', '/v1/ext/beta/intake'])
      expect((await get(secret, path)).statusCode).toBe(403);
    expect((await get(secret, '/v1/ext/alpha/ordinary')).statusCode).toBe(200);
    await expect(revokeIntakeKey(ctx(), 'alpha', key.id)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('revokes immediately, preserves the first revoke, and audits exactly once', async () => {
    const { key, secret } = await make();
    const first = await revokeIntakeKey(ctx(), 'alpha', key.id);
    expect(first.status).toBe('revoked');
    expect(await revokeIntakeKey(ctx(), 'alpha', key.id)).toEqual(first);
    expect((await get(secret)).statusCode).toBe(401);
    expect(await keyIsLive(ctx(), { kind: 'machine', id: key.id }, { machineKeys: true })).toBe(
      false,
    );
    const rows = await sql('select action from audit_log where object_id = ? order by at, id', [
      key.id,
    ]);
    expect(rows.map((r) => r.action)).toEqual([
      'connect.create_intake_key',
      'connect.revoke_intake_key',
    ]);
  });

  it('refuses expired and unknown credentials', async () => {
    const { key, secret } = await make();
    await sql("update machine_keys set expires_at = now() - interval '1 second' where id = ?", [
      key.id,
    ]);
    expect((await get(secret)).statusCode).toBe(401);
    expect((await get(`sk_mc_${'0'.repeat(64)}`)).statusCode).toBe(401);
    expect(await keyIsLive(ctx(), { kind: 'machine', id: key.id }, { machineKeys: true })).toBe(
      false,
    );
  });

  it('keeps management inside the extension and prevents part-key management of intake keys', async () => {
    const { key } = await make(ACCOUNT);
    await expect(
      createIntakeKey(ctx('beta'), { extension: 'alpha', name: 'No', expiresInDays: 1 }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(revokeIntakeKey(ctx('beta'), 'alpha', key.id)).rejects.toMatchObject({
      status: 403,
    });
    await expect(revokeIntakeKey(ctx('beta'), 'beta', key.id)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(revokeIntakeKey(ctx(), 'alpha', 'invalid')).rejects.toMatchObject({
      code: 'not_found',
    });
    const part = { type: 'extension', id: 'alpha' };
    await expect(listMachineKeys(ctx(), part)).rejects.toMatchObject({ code: 'not_found' });
    await expect(revokeMachineKey(ctx(), part, key.id)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('allows only console Owners to create, revoke or list intake keys', async () => {
    const { key, secret } = await make();
    const intake = await authenticateKey(
      { headers: headers(secret), method: 'GET', routeOptions: { url: '/v1/ext/alpha/intake' } },
      t.app,
      { machineKeys: true },
    );
    const actors: (Actor | null)[] = [
      intake,
      { kind: 'client', id: uuidv7(), roles: ['owner'], via: 'api-key' },
      { kind: 'agent', id: uuidv7() },
      { kind: 'member', id: uuidv7(), accountIds: [ACCOUNT] },
      { ...owner, via: 'api-key' },
      { ...owner, via: 'mcp' },
      { ...owner, preview: {} },
      { ...owner, needsTwoFactor: true },
      { ...owner, roles: ['support'] },
      null,
    ];
    const before = (await sql('select count(*) as count from machine_keys'))[0]?.count;
    for (const actor of actors) {
      const denied = { ...ctx(), actor };
      await expect(
        createIntakeKey(denied, { extension: 'alpha', name: 'No', expiresInDays: 1 }),
      ).rejects.toMatchObject({ status: 403 });
      await expect(revokeIntakeKey(denied, 'alpha', key.id)).rejects.toMatchObject({ status: 403 });
      await expect(listIntakeKeys(denied, 'alpha')).rejects.toMatchObject({ status: 403 });
    }
    expect((await sql('select count(*) as count from machine_keys'))[0]?.count).toBe(before);
    expect((await get(secret)).statusCode).toBe(200);
    expect(await sql('select action from audit_log where object_id = ?', [key.id])).toHaveLength(1);
  });

  it('lists only its own intake keys, newest first, including expired and revoked keys without secrets', async () => {
    const expired = await make();
    const revoked = await make(ACCOUNT);
    await sql("update machine_keys set expires_at = now() - interval '1 second' where id = ?", [
      expired.key.id,
    ]);
    await revokeIntakeKey(ctx(), 'alpha', revoked.key.id);
    const beta = await createIntakeKey(ctx('beta'), {
      extension: 'beta',
      name: 'Other',
      expiresInDays: 1,
    });
    const listed = await listIntakeKeys(ctx(), 'alpha');
    expect(listed).toContainEqual(
      expect.objectContaining({ id: expired.key.id, status: 'expired' }),
    );
    expect(listed).toContainEqual(
      expect.objectContaining({ id: revoked.key.id, status: 'revoked', accountId: ACCOUNT }),
    );
    expect(listed.map((k) => k.id)).not.toContain(beta.key.id);
    expect(listed.map((k) => k.id)).toEqual(
      listed
        .map((k) => k.id)
        .sort()
        .reverse(),
    );
    for (const key of listed) {
      expect(key.extension).toBe('alpha');
      expect(key).not.toHaveProperty('secret');
      expect(key).not.toHaveProperty('keyHash');
    }
    expect(JSON.stringify(listed)).not.toContain(expired.secret);
    await expect(listIntakeKeys(ctx('beta'), 'alpha')).rejects.toMatchObject({ status: 403 });
  });

  it('refuses another module under its URL prefix over HTTP, internally and in discovery', async () => {
    const { secret } = await make();
    expect((await get(secret, '/v1/ext/alpha/counterfeit')).statusCode).toBe(403);
    const actor = await authenticateKey(
      { headers: headers(secret), method: 'GET', routeOptions: { url: '/v1/ext/alpha/intake' } },
      t.app,
      { machineKeys: true },
    );
    await expect(runAction(t.app.ctx({ actor }), 'counterfeit.read_intake')).rejects.toMatchObject({
      status: 403,
    });
    expect(reachableRoutes(t.app, actor as Actor).map((r) => r.key)).not.toContain(
      'counterfeit.read_intake',
    );
    // The question gets the pipeline's answer too.
    expect(await can(t.app.ctx({ actor }), 'counterfeit.read_intake')).toBe(false);
  });

  it('uses the composed intake map instead of scanning routes on machine requests', async () => {
    const { secret } = await make();
    const plain = await createMachineKey(ctx(), {
      part: { type: 'account', id: ACCOUNT },
      name: 'Part',
      expiresInDays: 1,
    });
    const scan = vi.spyOn(t.app.composition.routes, 'values').mockImplementation(() => {
      throw new Error('No route scans');
    });
    try {
      for (const [key, path] of [
        [secret, '/v1/ext/alpha/intake'],
        [plain.secret, '/v1/ext/alpha/ordinary'],
      ]) {
        await expect(
          authenticateKey(
            { headers: headers(key as string), method: 'GET', routeOptions: { url: path } },
            t.app,
            { machineKeys: true },
          ),
        ).resolves.toMatchObject({ kind: 'machine' });
      }
      expect(scan).not.toHaveBeenCalled();
    } finally {
      scan.mockRestore();
    }
  });

  it('refuses gateway machine credentials before route lookup or last-used writes', async () => {
    const intake = await make();
    const plain = await createMachineKey(ctx(), {
      part: { type: 'account', id: ACCOUNT },
      name: 'Part',
      expiresInDays: 1,
    });
    const lookup = vi.spyOn(t.app.composition.intakeRoutes, 'get');
    try {
      for (const [made, status] of [
        [intake, 403],
        [plain, 401],
      ] as const) {
        await expect(
          authenticateKey(
            {
              headers: headers(made.secret),
              method: 'GET',
              routeOptions: { url: '/v1/gateway/models' },
            },
            t.app,
            { machineKeys: true },
          ),
        ).rejects.toMatchObject({ status });
        expect(
          (await sql('select last_used_at from machine_keys where id = ?', [made.key.id]))[0]
            ?.last_used_at,
        ).toBeNull();
      }
      expect(lookup).not.toHaveBeenCalled();
    } finally {
      lookup.mockRestore();
    }
  });

  it('keeps account and extension filters on the list of a real part', async () => {
    const { key } = await make(ACCOUNT);
    await sql("update machine_keys set part_type = 'account', part_id = ? where id = ?", [
      ACCOUNT,
      key.id,
    ]);
    const listed = await listMachineKeys(ctx(), { type: 'account', id: ACCOUNT });
    expect(listed.map((k) => k.id)).not.toContain(key.id);
    expect(listed.every((k) => k.accountId === ACCOUNT)).toBe(true);
  });

  it('validates inputs and live accounts; deleted accounts stop only their own keys', async () => {
    const input = { extension: 'alpha', name: 'Key', expiresInDays: 1 };
    for (const bad of [
      { name: '' },
      { expiresInDays: 0 },
      { expiresInDays: 366 },
      { accountId: 'bad' },
    ]) {
      await expect(createIntakeKey(ctx(), { ...input, ...bad })).rejects.toMatchObject({
        code: 'validation_failed',
      });
    }
    await expect(createIntakeKey(ctx(), { ...input, accountId: uuidv7() })).rejects.toMatchObject({
      code: 'not_found',
    });
    const account = await make(ACCOUNT);
    const product = await make();
    await setAccountDeleted(t.app.orm.em.fork(), ACCOUNT, new Date());
    expect((await get(account.secret)).statusCode).toBe(401);
    expect((await get(product.secret)).statusCode).toBe(200);
    await expect(make(ACCOUNT)).rejects.toMatchObject({ code: 'not_found' });
    await setAccountDeleted(t.app.orm.em.fork(), ACCOUNT, null);
  });

  it('round-trips the migration without widening a scoped key on rollback', async () => {
    const product = await make();
    const account = await make(ACCOUNT);
    const plain = await createMachineKey(ctx(), {
      part: { type: 'account', id: ACCOUNT },
      name: 'Keep',
      expiresInDays: 1,
    });
    const em = t.app.orm.em.fork();
    expect((await diffSql(t.app.orm)).up).not.toMatch(
      /"(machine_keys|connect_webhook_deliveries)"/,
    );
    expect(await migrateDown(em, t.app.migrationSets())).toBe('connect/0005-intake-webhooks');
    expect(
      await sql('select id from machine_keys where id in (?, ?)', [product.key.id, account.key.id]),
    ).toEqual([]);
    expect(await sql('select id from machine_keys where id = ?', [plain.key.id])).toHaveLength(1);
    expect(await migrateUp(em, t.app.migrationSets())).toEqual(['connect/0005-intake-webhooks']);
    expect((await diffSql(t.app.orm)).up).not.toMatch(
      /"(machine_keys|connect_webhook_deliveries)"/,
    );
    expect((await make()).key.extension).toBe('alpha');
  });
});
