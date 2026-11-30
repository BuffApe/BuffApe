import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import { identityModule } from './manifest.ts';
import { PartOffer } from './part-offer-entity.ts';
import { listPartOffers, offerPart, revokePartOffer } from './part-offers.ts';
import { type MoveFixture, moveFixture, moveModule } from './test/move-fixture.ts';
import { mailService, testMail } from './testing.ts';

describe('part offer email delivery follows the committed offer', () => {
  let t: TestApp;
  let f: MoveFixture;
  beforeAll(async () => {
    t = await createTestApp({ modules: [identityModule(), audit, moveModule, testMail] });
  });
  beforeEach(async () => {
    f = await moveFixture(t);
    mailService.down = false;
    mailService.release();
    mailService.errors = [];
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it.each(['function', 'route'])(
    'reports a failed service through the %s and keeps the offer revocable',
    async (door) => {
      mailService.down = true;
      const response = door === 'route' ? await f.call('POST', f.offerPath, f.offerInput()) : null;
      if (response) expect(response.statusCode).toBe(200);
      const offer = response
        ? response.json()
        : await offerPart(await f.ctx(), f.accountId, f.part, f.offerInput());
      expect(offer).toMatchObject({ accountId: f.accountId, emailSent: false });
      expect(mailService.errors.map(String)).toEqual(['Error: The email service is down']);
      const em = t.app.orm.em.fork();
      expect(await em.findOneOrFail(PartOffer, { id: offer.id })).toMatchObject({
        acceptedAt: null,
        revokedAt: null,
      });
      expect(
        await em.count(AuditLog, { action: 'identity.offer_part', objectId: f.accountId }),
      ).toBe(1);
      expect(await listPartOffers(await f.ctx(), f.accountId)).toEqual([
        expect.objectContaining({ id: offer.id }),
      ]);
      await expect(
        offerPart(await f.ctx(), f.accountId, f.part, f.offerInput()),
      ).rejects.toMatchObject({ code: 'part_offer_open' });
      await revokePartOffer(await f.ctx(), f.accountId, offer.id);
      expect(await em.findOneOrFail(PartOffer, { id: offer.id }, { refresh: true })).toMatchObject({
        revokedAt: expect.any(Date),
      });
    },
  );

  it('returns successful delivery in the HTTP response without putting delivery state in the listing', async () => {
    const response = await f.call('POST', f.offerPath, f.offerInput());
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ emailSent: true });
    expect(mailService.errors).toEqual([]);
    expect(await listPartOffers(await f.ctx(), f.accountId)).toEqual([
      expect.not.objectContaining({ emailSent: expect.anything() }),
    ]);
  });
});
