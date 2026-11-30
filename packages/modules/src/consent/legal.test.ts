import { defineProduct } from '@buffcore/config';
import { migrateDown, migrateUp, runSeeds, uuidv7 } from '@buffcore/db';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { contentKind } from '../content/index.ts';
import { closeAuth } from '../identity/auth.ts';
import { accountUserIds } from '../identity/privacy.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { deleteAccount, deleteProfile, exportFiles } from '../shared/test/privacy.ts';
import { type ConsentConfig, consentConfig } from './config.ts';
import { consentModule } from './manifest.ts';

/** Legal texts, the configuration's checks, privacy and the migration. */
const consent: ConsentConfig = {
  kinds: {
    parental: {
      label: 'Parental',
      about: 'profile',
      required: true,
      text: 'consent.parental',
      methods: ['test'],
    },
    terms: { label: 'Terms', about: 'account', text: 'terms', methods: ['test'] },
  },
  methods: {},
};
const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['profiles', 'consent'],
});

type Headers = Record<string, string>;
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const mia = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] });

describe('the consent configuration', () => {
  const check = (config: ConsentConfig) => () => consentModule(config);
  const parental = consent.kinds.parental as NonNullable<ConsentConfig['kinds'][string]>;

  it('keeps the test method for BuffCore', () => {
    const test = async () => ({ ok: true as const, reference: 'mine' });
    expect(check({ kinds: {}, methods: { test } })).toThrow(
      'The consent method "test" is BuffCore',
    );
  });

  it('refuses a kind that accepts no method, or one that is not configured', () => {
    expect(check({ kinds: { parental: { ...parental, methods: [] } }, methods: {} })).toThrow(
      'Consent kind "parental" accepts no method',
    );
    expect(
      check({ kinds: { parental: { ...parental, methods: ['card_check'] } }, methods: {} }),
    ).toThrow('Consent kind "parental" accepts "card_check", which isn\'t in methods');
  });

  it('needs profiles only when a kind is about a profile', () => {
    expect(consentModule(consent).requires?.modules).toEqual(['profiles']);
    const terms = { terms: consent.kinds.terms } as ConsentConfig['kinds'];
    expect(consentModule({ kinds: terms, methods: {} }).requires).toBeUndefined();
  });
});

describe('legal texts', () => {
  let t: TestApp;
  const call = (method: 'GET' | 'POST', url: string, headers: Headers = {}, payload?: object) =>
    t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const admin = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const res = await call(method, `/v1/admin/content${url}`, owner, payload);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const legal = async (key: string, locale: string, title: string, live = true) => {
    const item = await admin('POST', '/items', {
      kind: 'legal',
      key,
      locale,
      content: { title, body: `${title}: the wording.` },
    });
    if (!live) return;
    const set = await admin('POST', '/sets', { kind: 'legal', title: 'Legal texts' });
    await admin('POST', `/sets/${set.id}/versions`, { versionId: item.draftVersionId });
    await admin('POST', `/sets/${set.id}/submit`);
    await admin('POST', `/sets/${set.id}/publish`);
  };
  const read = (key: string, query = '', headers: Headers = {}) =>
    call('GET', `/v1/legal/${key}${query}`, headers);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        ...buffcoreModules(product, {
          profiles: { displayPrefix: 'T', settings: z.object({}) },
          consent,
        }),
      ],
      product,
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    await legal('consent.parental', 'en', 'Parental consent');
    await legal('consent.parental', 'es', 'Consentimiento parental');
    await legal('consent.parental', 'de', 'Elterliche Zustimmung', false);
    await legal('terms', 'es', 'Condiciones de uso');
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('are a content kind consent declares, translated by people only', () => {
    expect(contentKind(t.app, 'legal')?.humanTranslationOnly).toBe(true);
    expect(t.app.composition.contributions).toContainEqual({
      from: 'consent',
      to: 'content.kinds',
      keys: ['legal'],
    });
    expect(consentConfig(t.app)).toBe(consent);
  });

  it('need a title and a body', async () => {
    const res = await call('POST', '/v1/admin/content/items', owner, {
      kind: 'legal',
      key: 'privacy',
      locale: 'en',
      content: { title: 'Privacy notice' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().details.issues[0].path).toBe('body/content/body');
  });

  it('read publicly in the asked language, with every language that has a live version', async () => {
    const res = await read('consent.parental', '?locale=es');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      key: 'consent.parental',
      locale: 'es',
      versionNo: 1,
      title: 'Consentimiento parental',
      body: 'Consentimiento parental: the wording.',
      locales: ['en', 'es'],
    });
  });

  it('fall back to the nearest language, the reader’s by default', async () => {
    expect((await read('consent.parental', '?locale=es-US')).json().locale).toBe('es');
    expect((await read('consent.parental', '?locale=de')).json().locale).toBe('en');
    expect((await read('consent.parental', '', { 'accept-language': 'es' })).json().locale).toBe(
      'es',
    );
    expect((await read('consent.parental', '', mia)).json().locale).toBe('en');
    // Only Spanish is live: any language reads it, and says so.
    const terms = (await read('terms', '?locale=en')).json();
    expect(terms).toMatchObject({ locale: 'es', locales: ['es'] });
  });

  it('answer 404 for a text with no live version, and refuse a malformed key', async () => {
    await legal('drafty', 'en', 'Not yet', false);
    expect((await read('drafty')).statusCode).toBe(404);
    expect((await read('nothing')).statusCode).toBe(404);
    expect((await read('Bad%20Key')).statusCode).toBe(400);
  });

  describe('privacy', () => {
    const give = (body: object) =>
      call('POST', `/v1/accounts/${MINIMAL.account.id}/consents`, mia, body);
    const kinds = async () =>
      (
        await t.app.orm.em
          .fork()
          .execute<{ kind: string; profile_id: string | null }[]>(
            'select kind, profile_id from consents order by id',
          )
      ).map((r) => `${r.kind}:${r.profile_id ?? 'account'}`);

    beforeAll(async () => {
      const text = { locale: 'en', versionNo: 1 };
      for (const profileId of [PROFILES.first.id, PROFILES.second.id]) {
        const res = await give({ kind: 'parental', profileId, method: 'test', text });
        expect(res.statusCode, res.body).toBe(200);
      }
      const terms = { kind: 'terms', method: 'test', text: { locale: 'es', versionNo: 1 } };
      expect((await give(terms)).statusCode).toBe(200);
    });

    it("exports an account's records", async () => {
      // Every module answers an export; consent's part is its own file.
      const files = await exportFiles(t.app, MINIMAL.account.id);
      const records = (files['consent/consents.json'] ?? []) as { kind: string }[];
      expect(records.map((r) => r.kind)).toEqual(['parental', 'parental', 'terms']);
      const none = await exportFiles(t.app, uuidv7());
      expect(none['consent/consents.json']).toEqual([]);
    });

    it("deletes a profile's records with it, then the account's with the account", async () => {
      const ctx = t.app.ctx();
      const anonymousId = uuidv7();
      const accountId = MINIMAL.account.id;
      const profileId = PROFILES.first.id;
      // Profiles' own hook point, which consent answers, reached through privacy's.
      await deleteProfile(ctx, { profileId, accountId, anonymousId });
      expect(await kinds()).toEqual([`parental:${PROFILES.second.id}`, 'terms:account']);
      await deleteAccount(ctx, {
        accountId,
        userIds: await accountUserIds(ctx, accountId),
        profileIds: [PROFILES.second.id],
        anonymousId,
      });
      expect(await kinds()).toEqual([]);
    });
  });

  it('round-trips its migration', async () => {
    const em = t.app.orm.em.fork();
    const tables = async () =>
      (
        await em.execute<{ n: number }[]>(
          "select count(*)::int as n from pg_tables where tablename = 'consents'",
        )
      )[0]?.n;
    const sets = t.app.migrationSets();
    // The consent migration is the composition's last: down reverts it, up applies it again.
    expect(await migrateDown(em, sets)).toBe('consent/0001-init');
    expect(await tables()).toBe(0);
    expect(await migrateUp(em, sets)).toEqual(['consent/0001-init']);
    expect(await tables()).toBe(1);
  });
});
