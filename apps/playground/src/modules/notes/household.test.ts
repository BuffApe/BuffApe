// `household` prepares the seeded account for profile mode through BuffCore's seed entries: the PIN,
// and the family consent for both profiles, so the member sets up a device for them at once.
import { runSeeds } from '@buffcore/db';
import { closeAuth, MINIMAL } from '@buffcore/modules/identity';
import { PROFILES } from '@buffcore/modules/profiles';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import product from '../../../buffcore.config.ts';
import { playgroundModules } from '../../app.ts';

const ACCOUNT = MINIMAL.account.id;
const member = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [ACCOUNT] });

describe('the household seed', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: playgroundModules(product), product });
    for (const scenario of ['minimal', 'household', 'household']) {
      await runSeeds(t.app.orm.em.fork(), scenario, t.app.seedSets(), t.app);
    }
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('sets the PIN and the family consent, running again as often as asked', async () => {
    const pin = await t.server.inject({ url: `/v1/accounts/${ACCOUNT}/pin`, headers: member });
    expect(pin.json()).toEqual({ set: true });
    const made = await t.server.inject({
      method: 'POST',
      url: `/v1/accounts/${ACCOUNT}/devices`,
      headers: member,
      payload: { name: 'Kitchen tablet', profileIds: [PROFILES.first.id, PROFILES.second.id] },
    });
    expect(made.statusCode, made.body).toBe(200);
    const consents = await t.server.inject({
      url: `/v1/accounts/${ACCOUNT}/consents`,
      headers: member,
    });
    const items = consents.json().items as { kind: string; method: string }[];
    expect(items).toHaveLength(2);
    expect(items.every((c) => c.kind === 'family' && c.method === 'seed')).toBe(true);
  });
});
