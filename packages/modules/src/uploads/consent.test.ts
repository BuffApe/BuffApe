import { uuidv7 } from '@buffcore/db';
import { actAs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Consent } from '../consent/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { Upload } from './entities.ts';
import { ACCOUNT, first, mia, type UploadsTest, uploadsApp } from './testing.ts';

const png = { 'content-type': 'image/png' };

describe('an upload about a profile, with consent on', () => {
  let u: UploadsTest;
  /** The product's required `parental` consent for the first profile, given with the test method. */
  const give = async () => {
    const em = u.t.app.orm.em.fork();
    em.create(Consent, {
      accountId: ACCOUNT,
      profileId: first.id,
      kind: 'parental',
      method: 'test',
      reference: 'test',
      textVersionId: uuidv7(),
      textVersionNo: 1,
      textLocale: 'en',
      givenBy: MINIMAL.member.id,
    });
    await em.flush();
  };

  beforeAll(async () => {
    u = await uploadsApp({ consent: true });
  });
  afterAll(async () => {
    await u?.close();
  });

  it('needs the profile’s required consents, as a device does, and goes once they are given', async () => {
    const aboutFirst = `?accountId=${ACCOUNT}&profileId=${first.id}`;
    // A profile actor is checked too, whoever let it in (here a header, not a device's grant).
    const asFirst = { ...actAs({ kind: 'profile', id: first.id, accountId: ACCOUNT }), ...png };
    for (const [headers, query] of [
      [{ ...mia, ...png }, aboutFirst],
      [asFirst, ''],
    ] as const) {
      const refused = await u.upload('photo', 'x', headers, query);
      expect(refused.statusCode).toBe(403);
      expect(refused.json()).toMatchObject({
        code: 'consent_required',
        details: { profileId: first.id, kinds: ['parental'] },
        message: 'This profile needs consent from the account first.',
      });
    }
    // The account's own upload is about no profile: it needs none.
    const own = await u.upload('photo', 'x', { ...mia, ...png }, `?accountId=${ACCOUNT}`);
    expect(own.statusCode).toBe(200);

    await give();
    expect((await u.upload('photo', 'x', { ...mia, ...png }, aboutFirst)).statusCode).toBe(200);
    expect((await u.upload('photo', 'x', asFirst)).statusCode).toBe(200);
    expect(await u.t.app.orm.em.fork().count(Upload, {})).toBe(3);
  });
});
