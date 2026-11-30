// A product's seed prepares a household for profile mode through public entries (development and
// staging): the account's PIN (`seedPin`, devices) and a consent (`seedConsent`, consent), written
// as a member's own change and give write them, saying they came from a seed. Made-up people only.
import { defineProduct } from '@buffcore/config';
import { DEVICE_HEADER } from '@buffcore/contracts/devices';
import { type EntityManager, runSeeds, uuidv7 } from '@buffcore/db';
import type { App } from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { seedPublished } from '../content/index.ts';
import { ProfileGate } from '../devices/entities.ts';
import { pinMatches } from '../devices/gate.ts';
import { seedPin } from '../devices/index.ts';
import { closeAuth } from '../identity/auth.ts';
import { Account } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { Profile } from '../profiles/entities.ts';
import { PROFILES } from '../profiles/seeds.ts';
import type { ConsentConfig } from './config.ts';
import { Consent } from './entities.ts';
import { consentModule, type SeedConsent, seedConsent } from './index.ts';

const ACCOUNT = MINIMAL.account.id;
const OTHER_ACCOUNT = uuidv7();
const OTHER_PROFILE = uuidv7();
const { first } = PROFILES;
const PIN = '2468';
/** The legal texts' live versions, in English only. */
const TEXT = { parental: uuidv7(), terms: uuidv7() };

const consent: ConsentConfig = {
  kinds: {
    parental: {
      ...{ label: 'parental', about: 'profile', required: true },
      ...{ text: 'consent.parental', methods: ['test'] },
    },
    terms: { label: 'terms', about: 'account', text: 'terms', methods: ['test'] },
  },
  methods: {},
};
const product = defineProduct({
  name: 'test',
  buffcore: '0.7.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['profiles', 'devices', 'consent'],
});
const member = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [ACCOUNT] });

/** A legal text, live, as a product's seed publishes it. */
const legal = (em: EntityManager, key: string, versionId: string, n: number) =>
  seedPublished(em, {
    set: { id: uuidv7(), displayId: `CS-SEED0${n}`, kind: 'legal', title: key },
    by: MINIMAL.owner.id,
    at: new Date('2026-01-01T00:00:00Z'),
    items: [
      {
        ...{ id: uuidv7(), versionId, kind: 'legal', key, locale: 'en' },
        content: { title: key, body: 'The wording a person reads.' },
      },
    ],
  });

describe('seeds prepare a household for profile mode', () => {
  let t: TestApp;
  const em = () => t.app.orm.em.fork();
  /** As a seed runs: on one transaction. */
  const seed = (run: (em: EntityManager, app: App) => Promise<void>) =>
    em().transactional((tx) => run(tx, t.app));
  const parental: SeedConsent = {
    accountId: ACCOUNT,
    profileId: first.id,
    kind: 'parental',
    givenBy: MINIMAL.member.id,
  };
  const records = () => em().find(Consent, {}, { orderBy: { id: 'asc' } });

  beforeAll(async () => {
    t = await createTestApp({
      modules: buffcoreModules(product, {
        profiles: { displayPrefix: 'T', settings: z.object({}) },
        devices: {
          pairing: { digits: 6, minutes: 10 },
          gate: { digits: 4, tries: 3, waitSeconds: 30 },
        },
        consent,
      }),
      product,
    });
    await seed(async (tx, app) => {
      await runSeeds(tx, 'minimal', app.seedSets(), app);
      await legal(tx, 'consent.parental', TEXT.parental, 1);
      await legal(tx, 'terms', TEXT.terms, 2);
      tx.create(Account, { id: OTHER_ACCOUNT, displayId: 'T-OTHER1', kind: 'default' });
      tx.create(Profile, {
        ...{ id: OTHER_PROFILE, displayId: 'T-OTHER2', accountId: OTHER_ACCOUNT },
        ...{ displayName: 'Kai Other', locale: 'en', settings: {} },
      });
    });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('sets the PIN and records the consent, then the profile uses a device; nobody is emailed', async () => {
    await seed(async (tx, app) => {
      await seedPin(tx, app, ACCOUNT, PIN);
      await seedConsent(tx, app, parental);
      await seedConsent(tx, app, { accountId: ACCOUNT, kind: 'terms', givenBy: MINIMAL.member.id });
    });
    const gate = await em().findOneOrFail(ProfileGate, { accountId: ACCOUNT });
    expect(gate.pinHash).not.toContain(PIN);
    expect(await pinMatches(t.app, PIN, gate.pinHash)).toBe(true);
    const seeded = { method: 'seed', reference: 'seed', textLocale: 'en', withdrawnAt: null };
    expect(await records()).toMatchObject([
      { ...seeded, kind: 'parental', profileId: first.id, textVersionId: TEXT.parental },
      { ...seeded, kind: 'terms', profileId: null, textVersionId: TEXT.terms },
    ]);
    expect((await records())[0]).toMatchObject({ textVersionNo: 1, givenBy: MINIMAL.member.id });

    // Profile mode: a device for the profile, which picks it and opens the gate with the PIN.
    const made = await t.server.inject({
      method: 'POST',
      url: `/v1/accounts/${ACCOUNT}/devices`,
      headers: member,
      payload: { name: 'Kitchen tablet', profileIds: [first.id] },
    });
    expect(made.statusCode, made.body).toBe(200);
    const device = { [DEVICE_HEADER]: made.json().secret as string };
    const picker = await t.server.inject({ url: '/v1/device', headers: device });
    expect(picker.json().profiles.map((p: { id: string }) => p.id)).toEqual([first.id]);
    const opened = await t.server.inject({
      method: 'POST',
      url: '/v1/device/gate',
      headers: device,
      payload: { pin: PIN },
    });
    expect(opened.statusCode, opened.body).toBe(200);

    await drainJobs(t.app);
    expect(t.app.outbox).toEqual([]);
  });

  it('runs again: the record in force stays the one, and the PIN is set again with no lockout', async () => {
    const lock = `${t.app.keyPrefix}devices:gate:${ACCOUNT}`;
    await t.app.redis.set(lock, '3');
    await seed(async (tx, app) => {
      await seedConsent(tx, app, parental);
      await seedPin(tx, app, ACCOUNT, '1357');
    });
    expect(await em().count(Consent, { kind: 'parental' })).toBe(1);
    const gate = await em().findOneOrFail(ProfileGate, { accountId: ACCOUNT });
    expect(await pinMatches(t.app, '1357', gate.pinHash)).toBe(true);
    expect(await t.app.redis.exists(lock)).toBe(0);
  });

  it('refuses what a member’s give and change refuse, and a giver who isn’t a member', async () => {
    const tries: [Partial<SeedConsent>, object | RegExp][] = [
      [{ kind: 'photos' }, { code: 'consent_kind_unknown' }],
      [{ profileId: undefined }, { code: 'consent_profile_needed' }],
      [{ kind: 'terms' }, { code: 'consent_profile_unexpected' }],
      [{ profileId: OTHER_PROFILE }, { code: 'not_found' }],
      [{ locale: 'es' }, { code: 'consent_text_unavailable' }],
      [{ givenBy: uuidv7() }, /is not a member of the account/],
    ];
    for (const [change, refusal] of tries) {
      const input = { ...parental, ...change } as SeedConsent;
      const run = seed((tx, app) => seedConsent(tx, app, input));
      if (refusal instanceof RegExp) await expect(run).rejects.toThrow(refusal);
      else await expect(run).rejects.toMatchObject(refusal);
    }
    await expect(seed((tx, app) => seedPin(tx, app, ACCOUNT, '12345'))).rejects.toMatchObject({
      code: 'pin_invalid',
    });
    await expect(seed((tx, app) => seedPin(tx, app, uuidv7(), PIN))).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(await em().count(Consent, {})).toBe(2);
  });

  it('never writes in production', async () => {
    const production = { ...t.app, env: { ...t.app.env, APE_ENV: 'production' } } as App;
    const other = { ...parental, accountId: OTHER_ACCOUNT, profileId: OTHER_PROFILE };
    await expect(seedConsent(em(), production, other)).rejects.toThrow(/never run in production/);
    await expect(seedPin(em(), production, OTHER_ACCOUNT, PIN)).rejects.toThrow(
      /never run in production/,
    );
    expect(await em().count(Consent, { accountId: OTHER_ACCOUNT })).toBe(0);
    expect(await em().count(ProfileGate, { accountId: OTHER_ACCOUNT })).toBe(0);
  });

  it('keeps `seed` BuffCore’s: no product method or kind may name it', () => {
    const kind = { label: 'x', about: 'account', text: 'x', methods: ['seed'] } as const;
    expect(() =>
      consentModule({ kinds: {}, methods: { seed: async () => ({ ok: true, reference: 'r' }) } }),
    ).toThrow(/"seed" is BuffCore's/);
    expect(() => consentModule({ kinds: { x: kind }, methods: {} })).toThrow(
      /accepts "seed", which isn't in methods/,
    );
  });
});
