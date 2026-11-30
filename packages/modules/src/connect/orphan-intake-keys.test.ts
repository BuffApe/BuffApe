import { uuidv7 } from '@buffcore/db';
import { type Actor, type Ctx, defineExtension } from '@buffcore/server';
import { anotherInstance, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { Account } from '../identity/entities.ts';
import { identityModule } from '../identity/manifest.ts';
import { createIntakeKey, revokeIntakeKey } from './intake-keys.ts';
import { createMachineKey } from './machine-keys.ts';
import { connectModule } from './manifest.ts';
import { listOrphanIntakeKeys, revokeOrphanIntakeKeys } from './orphan-intake-keys.ts';

const owner: Actor = { kind: 'operator', id: uuidv7(), roles: ['owner'] };
const accountId = uuidv7();
const extension = (key: string) =>
  defineExtension({ key, description: 'Intake maintenance test.', reads: [], hosts: [] });

describe('release intake maintenance', () => {
  let t: TestApp;
  let removed: TestApp;
  const ctx = (key = 'alpha'): Ctx => ({ ...t.app.ctx({ actor: owner }), extension: key });
  const make = (key = 'alpha', account?: string) =>
    createIntakeKey(ctx(key), {
      extension: key,
      name: 'Sensitive key name',
      expiresInDays: 1,
      ...(account ? { accountId: account } : {}),
    });
  const sql = (query: string, values: unknown[] = []) =>
    t.app.orm.em.fork().execute<Record<string, unknown>[]>(query, values);
  const expire = (id: string) =>
    sql("update machine_keys set expires_at = now() - interval '1 second' where id = ?", [id]);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule(),
        audit,
        connectModule({ machineKeys: true }),
        ...['alpha', 'alphax', 'beta', 'gamma'].map(extension),
      ],
      product: {
        features: ['machine-keys'],
        extensions: {
          alpha: { package: '@test/alpha', reads: [], hosts: [] },
          alphax: { package: '@test/alphax', reads: [], hosts: [] },
          beta: { package: '@test/beta', reads: [], hosts: [] },
          gamma: { package: '@test/gamma', reads: [], hosts: [] },
        },
      },
    });
    const em = t.app.orm.em.fork();
    em.create(Account, { id: accountId, displayId: 'T-ORPHAN', kind: 'default' });
    await em.flush();
    removed = await anotherInstance(
      t,
      t.app.modules.filter((m) => !['alpha', 'alphax', 'gamma'].includes(m.key)),
    );
  });
  beforeEach(() => sql('delete from machine_keys'));
  afterAll(async () => {
    for (const instance of [removed, t]) {
      if (!instance) continue;
      await closeAuth(instance.app);
      await instance.close();
    }
  });

  it('lists only removed extensions with unrevoked counts, without credential material or writes', async () => {
    const keys = [await make(), await make('alpha', accountId), await make('gamma')];
    await make('beta');
    const expired = await make();
    await expire(expired.key.id);
    const revoked = await make();
    await revokeIntakeKey(ctx(), 'alpha', revoked.key.id);
    await createMachineKey(ctx(), {
      part: { type: 'account', id: accountId },
      name: 'Plain machine',
      expiresInDays: 1,
    });
    const before = await sql('select * from machine_keys order by id');
    const rows = await listOrphanIntakeKeys(removed.app.ctx());
    expect(rows).toEqual([
      { extension: 'alpha', count: 3 },
      { extension: 'gamma', count: 1 },
    ]);
    const text = JSON.stringify(rows);
    for (const made of keys) {
      expect(text).not.toContain(made.key.id);
      expect(text).not.toContain(made.key.prefix);
      expect(text).not.toContain(made.secret);
    }
    expect(text).not.toContain('Sensitive key name');
    expect(text).not.toMatch(/hash|accountId|expires/);
    expect(await sql('select * from machine_keys order by id')).toEqual(before);
  });

  it('is empty when no orphan has unrevoked keys, including when connect is absent', async () => {
    await make('beta');
    const revoked = await make();
    await revokeIntakeKey(ctx(), 'alpha', revoked.key.id);
    expect(await listOrphanIntakeKeys(removed.app.ctx())).toEqual([]);
    const request = removed.app.ctx();
    const absent = { ...request, app: { ...request.app, modules: [] } };
    expect(await listOrphanIntakeKeys(absent)).toEqual([]);
    await expect(revokeOrphanIntakeKeys(absent, 'alpha')).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('counts expired, unrevoked keys consistently with the revoke result', async () => {
    await make();
    const expired = await make();
    await expire(expired.key.id);
    const [warning] = await listOrphanIntakeKeys(removed.app.ctx());
    expect(warning).toEqual({ extension: 'alpha', count: 2 });
    expect(await revokeOrphanIntakeKeys(removed.app.ctx(), 'alpha')).toBe(warning?.count);
    expect(await listOrphanIntakeKeys(removed.app.ctx())).toEqual([]);
  });

  it('leaves alphax keys and audit rows untouched when revoking alpha', async () => {
    await make();
    const other = await make('alphax');
    const before = await sql('select * from machine_keys where id = ?', [other.key.id]);
    expect(await revokeOrphanIntakeKeys(removed.app.ctx(), 'alpha')).toBe(1);
    expect(await sql('select * from machine_keys where id = ?', [other.key.id])).toEqual(before);
    expect(
      await sql("select * from audit_log where object_id = ? and action like 'connect.revoke%'", [
        other.key.id,
      ]),
    ).toEqual([]);
    expect(await listOrphanIntakeKeys(removed.app.ctx())).toEqual([
      { extension: 'alphax', count: 1 },
    ]);
  });

  it('revokes only the named extension, including expired keys, each once as the system', async () => {
    const expired = await make();
    const keys = [await make(), await make('alpha', accountId), expired];
    await expire(expired.key.id);
    const prior = await make();
    await revokeIntakeKey(ctx(), 'alpha', prior.key.id);
    const other = await make('gamma');
    const composed = await make('beta');
    const plain = await createMachineKey(ctx(), {
      part: { type: 'account', id: accountId },
      name: 'Plain',
      expiresInDays: 1,
    });
    const untouched = [prior.key.id, other.key.id, composed.key.id, plain.key.id];
    const before = await sql(
      'select * from machine_keys where id in (?, ?, ?, ?) order by id',
      untouched,
    );
    expect(await revokeOrphanIntakeKeys(removed.app.ctx(), 'alpha')).toBe(3);
    expect(await revokeOrphanIntakeKeys(removed.app.ctx(), 'alpha')).toBe(0);
    expect(
      await sql('select * from machine_keys where id in (?, ?, ?, ?) order by id', untouched),
    ).toEqual(before);
    for (const made of keys) {
      expect(
        (await sql('select revoked_at from machine_keys where id = ?', [made.key.id]))[0]
          ?.revoked_at,
      ).toBeTruthy();
      const rows = await sql('select * from audit_log where object_id = ? and action = ?', [
        made.key.id,
        'connect.revoke_intake_key',
      ]);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actor_kind: 'system',
        actor_id: 'system',
        detail: { extension: 'alpha', accountId: made.key.accountId },
      });
      expect(JSON.stringify(rows)).not.toContain(made.secret);
    }
    for (const id of [other.key.id, composed.key.id, plain.key.id]) {
      expect(
        await sql("select * from audit_log where object_id = ? and action like 'connect.revoke%'", [
          id,
        ]),
      ).toEqual([]);
    }
    expect(
      await sql(
        "select * from audit_log where object_id = ? and action = 'connect.revoke_intake_key'",
        [prior.key.id],
      ),
    ).toHaveLength(1);
  });

  it('refuses composed extensions and unknown or malformed names without writes', async () => {
    await make('beta');
    const before = await sql('select * from machine_keys');
    await expect(revokeOrphanIntakeKeys(removed.app.ctx(), 'beta')).rejects.toMatchObject({
      code: 'conflict',
    });
    for (const key of ['unknown', "alpha'; select 1", '@test/alpha']) {
      await expect(revokeOrphanIntakeKeys(removed.app.ctx(), key)).rejects.toMatchObject({
        code: 'not_found',
      });
    }
    expect(await sql('select * from machine_keys')).toEqual(before);
  });

  it('has no operator, member, machine or extension-context maintenance door', async () => {
    await make();
    const actors: (Actor | null)[] = [
      owner,
      { kind: 'member', id: uuidv7() },
      { kind: 'machine', id: uuidv7(), intakeOf: 'alpha' },
      null,
    ];
    const requests = actors.map((actor) => removed.app.ctx({ actor }));
    requests.push({ ...removed.app.ctx(), extension: 'beta' });
    for (const request of requests) {
      await expect(listOrphanIntakeKeys(request)).rejects.toMatchObject({ code: 'forbidden' });
      await expect(revokeOrphanIntakeKeys(request, 'alpha')).rejects.toMatchObject({
        code: 'forbidden',
      });
    }
    expect(await listOrphanIntakeKeys(removed.app.ctx())).toEqual([
      { extension: 'alpha', count: 1 },
    ]);
  });

  it('cleans up with machine-keys switched off in the release', async () => {
    await make();
    const request = removed.app.ctx();
    const off = {
      ...request,
      app: { ...request.app, product: { ...request.app.product, features: [] } },
    };
    expect(await listOrphanIntakeKeys(off)).toEqual([{ extension: 'alpha', count: 1 }]);
    expect(await revokeOrphanIntakeKeys(off, 'alpha')).toBe(1);
  });
});
