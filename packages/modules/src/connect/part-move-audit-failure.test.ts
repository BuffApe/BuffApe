import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { PartOffer } from '../identity/part-offer-entity.ts';
import { acceptPart, offerPart } from '../identity/part-offers.ts';
import {
  type MoveFixture,
  MovePart,
  moveFixture,
  moveModule,
} from '../identity/test/move-fixture.ts';
import { MachineKeyEntity } from './entities.ts';
import { createMachineKey } from './machine-keys.ts';
import { connectModule } from './manifest.ts';

describe('a committed move survives an unavailable key audit sink', () => {
  let t: TestApp;
  let f: MoveFixture;
  let failReporting = false;
  let attempts: string[] = [];
  let reports: unknown[] = [];
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule(),
        audit,
        moveModule,
        connectModule({ machineKeys: true }),
        defineModule({
          key: 'failing-key-audit',
          description: 'Synthetic key audit and error reporting failures',
          hooks: {
            'server.audit': async (_ctx, entry) => {
              if (entry.action !== 'connect.revoke_machine_key') return;
              attempts.push(entry.objectId ?? '');
              throw new Error('Synthetic audit sink failure');
            },
            'server.onError': async (error) => {
              reports.push(error);
              if (failReporting) throw new Error('Synthetic error reporting failure');
            },
          },
        }),
      ],
      product: { features: ['machine-keys'] },
    });
  });
  beforeEach(async () => {
    f = await moveFixture(t);
    attempts = [];
    reports = [];
    failReporting = false;
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it.each([false, true])(
    'resolves, tries every key and audits both accounts when reporting fails: %s',
    async (down) => {
      failReporting = down;
      const make = async () =>
        createMachineKey(await f.ctx(), {
          part: f.part,
          name: 'Synthetic machine',
          expiresInDays: 1,
        });
      const keys = [await make(), await make()];
      const offer = await offerPart(await f.ctx(), f.accountId, f.part, f.offerInput());
      await expect(
        acceptPart(await f.ctx(f.guest), f.offerToken(), f.homeId),
      ).resolves.toBeUndefined();
      expect(attempts.sort()).toEqual(keys.map(({ key }) => key.id).sort());
      expect(reports.map(String)).toEqual(keys.map(() => 'Error: Synthetic audit sink failure'));
      const em = t.app.orm.em.fork();
      expect(await em.findOneOrFail(MovePart, { id: f.part.id })).toMatchObject({
        accountId: f.homeId,
      });
      expect(await em.findOneOrFail(PartOffer, { id: offer.id })).toMatchObject({
        acceptedAt: expect.any(Date),
      });
      for (const { key } of keys)
        expect(await em.findOneOrFail(MachineKeyEntity, { id: key.id })).toMatchObject({
          revokedAt: expect.any(Date),
        });
      const rows = await em.find(AuditLog, {
        action: 'identity.accept_part',
        objectId: { $in: [f.accountId, f.homeId] },
      });
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row.objectId).sort()).toEqual([f.accountId, f.homeId].sort());
      await expect(
        acceptPart(await f.ctx(f.guest), f.offerToken(), f.homeId),
      ).rejects.toMatchObject({ code: 'part_offer_invalid' });
    },
  );
});
