import { uuidv7 } from '@buffcore/db';
import { type Actor, type Ctx, defineExtension } from '@buffcore/server';
import { anotherInstance, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { Account } from '../identity/entities.ts';
import { identityModule } from '../identity/manifest.ts';
import { createIntakeKey, listIntakeKeys, revokeIntakeKey } from './intake-keys.ts';
import { keyIsLive } from './key-auth.ts';
import { createMachineKey, listMachineKeys } from './machine-keys.ts';
import { connectModule } from './manifest.ts';
import { revokeExtensionIntakeKeys } from './remove-intake-keys.ts';

const owner: Actor = { kind: 'operator', id: uuidv7(), roles: ['owner'] };
const accountId = uuidv7();
const extension = (key: string) =>
  defineExtension({ key, description: 'Removal test extension.', reads: [], hosts: [] });

describe('extension removal intake-key cleanup', () => {
  let t: TestApp;
  const ctx = (key = 'alpha'): Ctx => ({ ...t.app.ctx({ actor: owner }), extension: key });
  const make = (key = 'alpha', account?: string) =>
    createIntakeKey(ctx(key), {
      extension: key,
      name: 'Intake',
      expiresInDays: 1,
      ...(account ? { accountId: account } : {}),
    });
  const sql = (query: string, values: unknown[] = []) =>
    t.app.orm.em.fork().execute<Record<string, unknown>[]>(query, values);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule(),
        audit,
        connectModule({ machineKeys: true }),
        extension('alpha'),
        extension('beta'),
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
    em.create(Account, { id: accountId, displayId: 'T-REMOVE', kind: 'default' });
    await em.flush();
  });
  afterAll(async () => {
    if (!t) return;
    await closeAuth(t.app);
    await t.close();
  });

  it('revokes every product-held, account-held and expired intake key, each audited once', async () => {
    const product = await make();
    const account = await make('alpha', accountId);
    const expired = await make();
    const prior = await make();
    await sql("update machine_keys set expires_at = now() - interval '1 second' where id = ?", [
      expired.key.id,
    ]);
    const firstRevoke = await revokeIntakeKey(ctx(), 'alpha', prior.key.id);
    // Removal is a development lifecycle operation, without a console actor or extension context.
    await revokeExtensionIntakeKeys(t.app.ctx(), 'alpha');
    await revokeExtensionIntakeKeys(t.app.ctx(), 'alpha');
    const listed = await listIntakeKeys(ctx(), 'alpha');
    expect(listed).toHaveLength(4);
    expect(listed.every((key) => key.status === 'revoked')).toBe(true);
    expect(listed.find((key) => key.id === prior.key.id)?.revokedAt).toBe(firstRevoke.revokedAt);
    for (const made of [product, account, expired, prior]) {
      expect(
        await keyIsLive(ctx(), { kind: 'machine', id: made.key.id }, { machineKeys: true }),
      ).toBe(false);
      const rows = await sql('select * from audit_log where object_id = ? and action = ?', [
        made.key.id,
        'connect.revoke_intake_key',
      ]);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        detail: { extension: 'alpha', accountId: made.key.accountId },
      });
      expect(JSON.stringify(rows)).not.toContain(made.secret);
    }
  });

  it('leaves another extension and plain part-machine keys live and unaudited', async () => {
    await make();
    const other = await make('beta');
    const part = { type: 'account', id: accountId };
    const plain = await createMachineKey(ctx(), { part, name: 'Part machine', expiresInDays: 1 });
    await revokeExtensionIntakeKeys(t.app.ctx(), 'alpha');
    expect(await listIntakeKeys(ctx('beta'), 'beta')).toMatchObject([
      { id: other.key.id, status: 'active' },
    ]);
    expect(await listMachineKeys(ctx(), part)).toMatchObject([
      { id: plain.key.id, status: 'active' },
    ]);
    for (const keyId of [other.key.id, plain.key.id]) {
      expect(
        await sql("select * from audit_log where object_id = ? and action like 'connect.revoke%'", [
          keyId,
        ]),
      ).toHaveLength(0);
      expect(await keyIsLive(ctx(), { kind: 'machine', id: keyId }, { machineKeys: true })).toBe(
        true,
      );
    }
  });

  it('keeps old keys revoked after the extension is removed and re-added', async () => {
    const made = await make();
    await revokeExtensionIntakeKeys(t.app.ctx(), 'alpha');
    const removed = await anotherInstance(
      t,
      t.app.modules.filter((module) => module.key !== 'alpha'),
    );
    try {
      expect(removed.app.composition.extensions.has('alpha')).toBe(false);
      expect(
        await keyIsLive(
          removed.app.ctx(),
          { kind: 'machine', id: made.key.id },
          { machineKeys: true },
        ),
      ).toBe(false);
    } finally {
      await closeAuth(removed.app);
      await removed.close();
    }
    const readded = await anotherInstance(t, t.app.modules);
    try {
      const request = { ...readded.app.ctx({ actor: owner }), extension: 'alpha' };
      expect(
        (await listIntakeKeys(request, 'alpha')).every((key) => key.status === 'revoked'),
      ).toBe(true);
      expect(
        await keyIsLive(request, { kind: 'machine', id: made.key.id }, { machineKeys: true }),
      ).toBe(false);
    } finally {
      await closeAuth(readded.app);
      await readded.close();
    }
    expect((await make()).key.status).toBe('active');
  });

  it('cleans up with the feature off and does nothing without connect', async () => {
    const made = await make();
    const request = t.app.ctx();
    await revokeExtensionIntakeKeys(
      { ...request, app: { ...t.app, product: { ...t.app.product, features: [] } } },
      'alpha',
    );
    expect(
      (await listIntakeKeys(ctx(), 'alpha')).find((key) => key.id === made.key.id)?.status,
    ).toBe('revoked');
    await expect(
      revokeExtensionIntakeKeys({ ...request, app: { ...t.app, modules: [] } }, 'alpha'),
    ).resolves.toBeUndefined();
    await expect(revokeExtensionIntakeKeys(request, 'absent')).resolves.toBeUndefined();
  });
});
