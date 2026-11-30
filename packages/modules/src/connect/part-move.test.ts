import { uuidv7 } from '@buffcore/db';
import { type AuditEntry, defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { onPartMoved } from '../identity/index.ts';
import { identityModule } from '../identity/manifest.ts';
import { acceptPart, offerPart } from '../identity/part-offers.ts';
import {
  type MoveFixture,
  moveFixture,
  moveModule,
  moving,
} from '../identity/test/move-fixture.ts';
import { MachineKeyEntity } from './entities.ts';
import { authenticateKey } from './key-auth.ts';
import {
  createMachineKey,
  listMachineKeys,
  MACHINE_KEY_HEADER,
  requireMachinePart,
  revokeMachineKey,
} from './machine-keys.ts';
import { connectModule } from './manifest.ts';

describe('moving a part ends its previous machine credentials', () => {
  let t: TestApp;
  let f: MoveFixture;
  let failAfterNested = false;
  let createConcurrentKey = false;
  let concurrentSecret = '';
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule(),
        audit,
        moveModule,
        connectModule({ machineKeys: true }),
        defineModule({
          key: 'nested-move-observer',
          description: 'Synthetic nested transaction before a later move failure',
          contributes: [
            onPartMoved.add(async (ctx) => {
              if (createConcurrentKey) {
                const late = await createMachineKey(await f.ctx(), {
                  part: f.part,
                  name: 'Concurrent machine',
                  expiresInDays: 1,
                });
                concurrentSecret = late.secret;
              }
              if (!failAfterNested) return;
              await ctx.em.transactional(async () => {});
              throw new Error('nested hook failed');
            }),
          ],
        }),
      ],
      product: { features: ['machine-keys'] },
    });
  });
  beforeEach(async () => {
    failAfterNested = false;
    createConcurrentKey = false;
    concurrentSecret = '';
    f = await moveFixture(t);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  const makeKey = async (part = f.part) =>
    createMachineKey(await f.ctx(), { part, name: 'Synthetic machine', expiresInDays: 1 });
  const signIn = (secret: string) =>
    authenticateKey({ headers: { [MACHINE_KEY_HEADER]: secret } }, t.app, { machineKeys: true });
  const move = async () => {
    await offerPart(await f.ctx(), f.accountId, f.part, f.offerInput());
    await acceptPart(await f.ctx(f.guest), f.offerToken(), f.homeId);
  };

  it('never revokes an intake key whose stored part overlaps the moved part', async () => {
    const old = await makeKey();
    const em = t.app.orm.em.fork();
    const intake = em.create(MachineKeyEntity, {
      name: 'Intake',
      prefix: 'sk_mc_sample',
      keyHash: uuidv7(),
      extension: 'alpha',
      accountId: f.accountId,
      partType: f.part.type,
      partId: f.part.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    await em.flush();
    await move();
    const fresh = t.app.orm.em.fork();
    expect(await fresh.findOneOrFail(MachineKeyEntity, { id: intake.id })).toMatchObject({
      revokedAt: null,
    });
    expect(await fresh.findOneOrFail(MachineKeyEntity, { id: old.key.id })).toMatchObject({
      revokedAt: expect.any(Date),
    });
  });

  it('refuses a still-live old-account key that missed the move revocation, and permits a new-account key', async () => {
    // The observer creates it through a separate connection after the revocation query,
    // while the uncommitted part still resolves to the old account on that connection.
    createConcurrentKey = true;
    await move();
    expect(concurrentSecret).toMatch(/^sk_mc_/);
    const stale = await signIn(concurrentSecret);
    expect(stale).toMatchObject({ kind: 'machine', accountId: f.accountId });
    await expect(
      Promise.resolve().then(() => requireMachinePart(t.app.ctx({ actor: stale }), f.part)),
    ).rejects.toMatchObject({ code: 'forbidden' });
    const next = await createMachineKey(await f.ctx(f.guest), {
      part: f.part,
      name: 'New machine',
      expiresInDays: 1,
    });
    await expect(
      Promise.resolve().then(async () =>
        requireMachinePart(t.app.ctx({ actor: await signIn(next.secret) }), f.part),
      ),
    ).resolves.toBeUndefined();
  });

  it('revokes the old key, lists none in the new account and preserves other parts’ keys', async () => {
    const old = await makeKey();
    const sibling = await makeKey(f.otherPart);
    expect(await signIn(old.secret)).toMatchObject({ kind: 'machine', accountId: f.accountId });
    expect(await listMachineKeys(await f.ctx(), f.part)).toHaveLength(1);
    await move();
    await expect(signIn(old.secret)).rejects.toMatchObject({ code: 'api_key_invalid' });
    expect(await listMachineKeys(await f.ctx(f.guest), f.part)).toEqual([]);
    expect(await signIn(sibling.secret)).toMatchObject({ accountId: f.accountId });
    const previous = await t.app.orm.em.fork().findOneOrFail(MachineKeyEntity, { id: old.key.id });
    expect(previous).toMatchObject({ accountId: f.accountId, revokedAt: expect.any(Date) });
    const next = await createMachineKey(await f.ctx(f.guest), {
      part: f.part,
      name: 'New machine',
      expiresInDays: 1,
    });
    expect(await signIn(next.secret)).toMatchObject({ accountId: f.homeId });
    expect((await listMachineKeys(await f.ctx(f.guest), f.part)).map((k) => k.id)).toEqual([
      next.key.id,
    ]);
  });

  it('rolls revocation back when a later move hook fails', async () => {
    const old = await makeKey();
    moving.failAfter = true;
    await expect(move()).rejects.toThrow('notification failed');
    expect(await signIn(old.secret)).toMatchObject({ accountId: f.accountId });
    expect(await listMachineKeys(await f.ctx(), f.part)).toHaveLength(1);
    expect(
      await t.app.orm.em.fork().findOneOrFail(MachineKeyEntity, { id: old.key.id }),
    ).toMatchObject({ revokedAt: null });
  });

  it.each(['later', 'nested'])(
    'writes no revocation audits after a %s hook failure and audits a successful retry once',
    async (hook) => {
      const keys = [await makeKey(), await makeKey()];
      await offerPart(await f.ctx(), f.accountId, f.part, f.offerInput());
      const accept = async () => acceptPart(await f.ctx(f.guest), f.offerToken(), f.homeId);
      const revocations = () =>
        t.app.orm.em.fork().find(AuditLog, {
          action: 'connect.revoke_machine_key',
          objectId: { $in: keys.map(({ key }) => key.id) },
        });
      moving.failAfter = hook === 'later';
      failAfterNested = hook === 'nested';
      await expect(accept()).rejects.toThrow(
        hook === 'later' ? 'notification failed' : 'nested hook failed',
      );
      expect(await revocations()).toEqual([]);
      for (const { secret } of keys)
        expect(await signIn(secret)).toMatchObject({ accountId: f.accountId });
      moving.failAfter = false;
      failAfterNested = false;
      await accept();
      expect(await revocations()).toHaveLength(keys.length);
      for (const { secret } of keys)
        await expect(signIn(secret)).rejects.toMatchObject({ code: 'api_key_invalid' });
    },
  );

  it('uses the audit hook when a composition replaces the core audit module', async () => {
    const entries: AuditEntry[] = [];
    const bare = await createTestApp({
      modules: [
        identityModule(),
        moveModule,
        connectModule({ machineKeys: true }),
        defineModule({
          key: 'audit-observer',
          description: 'Synthetic audit sink without the core audit table',
          hooks: {
            'server.audit': async (_ctx, entry) => {
              entries.push(entry);
            },
          },
        }),
      ],
      product: { features: ['machine-keys'] },
    });
    try {
      const b = await moveFixture(bare);
      const { key } = await createMachineKey(await b.ctx(), {
        part: b.part,
        name: 'Synthetic machine',
        expiresInDays: 1,
      });
      await offerPart(await b.ctx(), b.accountId, b.part, b.offerInput());
      await acceptPart(await b.ctx(b.guest), b.offerToken(), b.homeId);
      expect(entries.filter((entry) => entry.action === 'connect.revoke_machine_key')).toEqual([
        expect.objectContaining({
          objectId: key.id,
          detail: expect.objectContaining({
            accountId: b.accountId,
            part: b.part,
            reason: 'part_moved',
            toAccountId: b.homeId,
          }),
        }),
      ]);
      expect(
        await bare.app.orm.em.fork().findOneOrFail(MachineKeyEntity, { id: key.id }),
      ).toMatchObject({ accountId: b.accountId, revokedAt: expect.any(Date) });
    } finally {
      await closeAuth(bare.app);
      await bare.close();
    }
  });

  it('audits each newly revoked key in its old account, naming the move without credentials', async () => {
    const first = await makeKey();
    const second = await makeKey();
    const gone = await makeKey();
    const sibling = await makeKey(f.otherPart);
    await revokeMachineKey(await f.ctx(), f.part, gone.key.id);
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(MachineKeyEntity, { id: second.key.id }, { expiresAt: new Date(0) });
    await move();
    const rows = await em.find(AuditLog, {
      action: 'connect.revoke_machine_key',
      objectId: { $in: [first.key.id, second.key.id, gone.key.id, sibling.key.id] },
    });
    expect(rows).toHaveLength(3);
    for (const key of [first, second]) {
      const revoked = rows.filter((row) => row.objectId === key.key.id);
      expect(revoked).toHaveLength(1);
      expect(revoked[0]).toMatchObject({
        actorKind: 'member',
        actorId: f.guest,
        objectType: 'machine_key',
        result: 'ok',
        detail: {
          accountId: f.accountId,
          part: f.part,
          reason: 'part_moved',
          fromAccountId: f.accountId,
          toAccountId: f.homeId,
        },
      });
    }
    expect(rows.filter((row) => row.objectId === gone.key.id)).toHaveLength(1);
    expect(rows.some((row) => row.objectId === sibling.key.id)).toBe(false);
    const stored = JSON.stringify(rows);
    for (const key of [first, second, gone, sibling]) {
      expect(stored).not.toContain(key.secret);
      expect(stored).not.toContain(key.key.prefix);
    }
    expect(stored).not.toContain(f.offerToken());
  });
});
