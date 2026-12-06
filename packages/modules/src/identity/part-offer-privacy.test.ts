import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import type { Ctx, PrivacyExport } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from './auth.ts';
import { identityModule } from './manifest.ts';
import { PartOffer } from './part-offer-entity.ts';
import { acceptPart, offerPart, revokePartOffer } from './part-offers.ts';
import { identityPrivacy } from './privacy.ts';
import { type MoveFixture, moveFixture, moveModule } from './test/move-fixture.ts';

describe('part offers: export, deletion, retention and migration', () => {
  let t: TestApp;
  let f: MoveFixture;
  beforeAll(async () => {
    t = await createTestApp({ modules: [identityModule(), moveModule] });
  });
  beforeEach(async () => {
    f = await moveFixture(t);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  const offer = async () => offerPart(await f.ctx(), f.accountId, f.part, f.offerInput());
  const hook = <T>(index: number) => {
    const value = identityPrivacy[index];
    if (!value || !('answer' in value)) throw new Error('Missing privacy hook');
    return value.answer as T;
  };
  const exportAccount = async (accountId: string) =>
    hook<(ctx: Ctx, input: { accountId: string }) => Promise<PrivacyExport>>(0)(await f.ctx(), {
      accountId,
    });
  const deleteAccount = async (accountId: string, userIds: string[] = []) =>
    hook<(ctx: Ctx, input: { accountId: string; userIds: string[] }) => Promise<unknown>>(1)(
      await f.ctx(),
      { accountId, userIds },
    );

  it('exports offers in both accounts after a move and never includes hashes or tokens', async () => {
    const sent = await offer();
    const token = f.offerToken();
    await acceptPart(await f.ctx(f.guest), token, f.homeId);
    for (const accountId of [f.accountId, f.homeId]) {
      const exported = await exportAccount(accountId);
      expect(exported.json?.['identity/part-offers.json']).toEqual([
        expect.objectContaining({ id: sent.id, toAccountId: f.homeId }),
      ]);
      expect(JSON.stringify(exported)).not.toMatch(/offerTokenHash|[a-f0-9]{64}/);
    }
    await deleteAccount(f.homeId);
    expect(await t.app.orm.em.fork().count(PartOffer, { id: sent.id })).toBe(0);
  });

  it('deletes an offer with its source account', async () => {
    const sent = await offer();
    await deleteAccount(f.accountId);
    expect(await t.app.orm.em.fork().count(PartOffer, { id: sent.id })).toBe(0);
  });

  it('deletes offers to a person whose own account is deleted, even in other accounts', async () => {
    const sent = await offer();
    await deleteAccount(f.homeId, [f.guest]);
    expect(await t.app.orm.em.fork().count(PartOffer, { id: sent.id })).toBe(0);
  });

  it('deletes offers by a person when privacy deletes that person', async () => {
    const sent = await offer();
    await deleteAccount(f.otherId, [f.owner]);
    expect(await t.app.orm.em.fork().count(PartOffer, { id: sent.id })).toBe(0);
  });

  it('retains pending and recent offers but deletes closed or expired ones after 30 days', async () => {
    const em = t.app.orm.em.fork();
    const before = new Date(Date.now() - 31 * 86_400_000);
    const recent = new Date(Date.now() - 29 * 86_400_000);
    const ids: string[] = [];
    for (const more of [
      { acceptedAt: before },
      { revokedAt: before },
      { expiresAt: before },
      { acceptedAt: recent },
      { revokedAt: recent },
      { expiresAt: recent },
      {},
    ]) {
      const row = em.create(PartOffer, {
        accountId: f.accountId,
        offeredBy: f.owner,
        partType: 'project',
        partId: f.part.id,
        offerEmail: f.email(),
        offerTokenHash: uuidv7(),
        expiresAt: new Date(Date.now() + 86_400_000),
        ...more,
      });
      ids.push(row.id);
    }
    await em.flush();
    await hook<(ctx: Ctx) => Promise<void>>(2)(await f.ctx());
    const remaining = await t.app.orm.em.fork().find(PartOffer, { accountId: f.accountId });
    expect(remaining.map((r) => r.id).sort()).toEqual(ids.slice(3).sort());
  });

  it('returns errors in Spanish and handles revoke through the API', async () => {
    const sent = await offer();
    const response = await f.call('POST', `/part-offers/${sent.id}/revoke`);
    expect(response.json()).toEqual({ ok: true });
    await expect(revokePartOffer(await f.ctx(), f.accountId, sent.id)).rejects.toMatchObject({
      code: 'part_offer_invalid',
    });
    const actor = await f.actor(f.guest);
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/part-offers/accept',
      payload: { token: f.offerToken(), toAccountId: f.homeId },
      headers: { 'x-test-actor': JSON.stringify(actor), 'accept-language': 'es' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe('Esta oferta ha caducado, se ha revocado o ya se ha aceptado.');
  });

  it('round-trips migration 0006 up, down and up with no entity drift', async () => {
    const only = await createTestApp({ modules: [identityModule()] });
    try {
      const em = only.app.orm.em.fork();
      const columns = () =>
        em.execute(
          'select column_name, data_type from information_schema.columns where table_name = ? order by column_name',
          ['part_offers'],
        );
      const before = await columns();
      expect(before).toHaveLength(12);
      // Migrations after the one under test come off first, and go back on after it.
      expect(await migrateDown(em, only.app.migrationSets())).toBe('identity/0009-sign-in-devices');
      expect(await migrateDown(em, only.app.migrationSets())).toBe(
        'identity/0008-seed-sign-in-method',
      );
      expect(await migrateDown(em, only.app.migrationSets())).toBe('identity/0007-invite-validity');
      expect(await migrateDown(em, only.app.migrationSets())).toBe('identity/0006-part-offers');
      expect(await columns()).toEqual([]);
      expect(await migrateUp(em, only.app.migrationSets())).toEqual([
        'identity/0006-part-offers',
        'identity/0007-invite-validity',
        'identity/0008-seed-sign-in-method',
        'identity/0009-sign-in-devices',
      ]);
      expect(await columns()).toEqual(before);
      expect(await only.app.orm.schema.getUpdateSchemaSQL({ wrap: false, dropTables: false })).toBe(
        '',
      );
    } finally {
      await closeAuth(only.app);
      await only.close();
    }
  });
});
