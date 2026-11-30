import { defineProduct } from '@buffcore/config';
import { ok, route, zId } from '@buffcore/contracts';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { type Actor, defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { closeAuth } from '../identity/auth.ts';
import { Account, AccountMember } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { Profile } from '../profiles/entities.ts';
import { PROFILES } from '../profiles/seeds.ts';
import { deviceKindsModule, deviceOn, profileOn } from '../shared/test/kinds.ts';
import { requireConsent } from './check.ts';
import type { ConsentConfig } from './config.ts';
import { Consent } from './entities.ts';
import { consentMissing, onConsentWithdrawn } from './points.ts';

/** A family product: parental consent per child (required), terms per account, photos per child. */
const verified: unknown[] = [];
const gate: { waiting: (() => void)[] } = { waiting: [] };
const consent: ConsentConfig = {
  kinds: {
    parental: {
      label: 'test.consent.parental',
      about: 'profile',
      required: true,
      text: 'consent.parental',
      methods: ['card_check', 'test'],
    },
    terms: {
      label: 'test.consent.terms',
      about: 'account',
      required: true,
      text: 'terms',
      methods: ['test'],
    },
    photos: {
      label: 'test.consent.photos',
      about: 'profile',
      text: 'consent.photos',
      methods: ['test'],
    },
  },
  methods: {
    // A made-up card check: a good proof verifies; `gate` holds two calls until both arrive.
    card_check: async (_ctx, input) => {
      verified.push(input);
      if (input.proof === 'gate') {
        await new Promise<void>((resolve) => {
          gate.waiting.push(resolve);
          if (gate.waiting.length === 2) for (const go of gate.waiting) go();
        });
      }
      return input.proof === 'declined'
        ? { ok: false, reason: 'card_declined' }
        : { ok: true, reference: `chk_${verified.length}` };
    },
  },
};

const product = defineProduct({
  name: 'test',
  buffcore: '0.5.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['profiles', 'consent'],
});

const OTHER_ACCOUNT = uuidv7();
const OTHER_PROFILE = uuidv7();
const GONE_PROFILE = uuidv7();
const DEVICE = uuidv7();

/** Test-only: act as anyone through a header; product routes that need consent; hook watchers. */
const withdrawals: unknown[] = [];
const reported: string[] = [];
const hookFails = { next: false };
const practice = route({
  method: 'GET',
  path: '/v1/test/practice',
  response: ok,
  actors: ['device', 'profile'],
  name: 'check_practice',
});
const termsCheck = route({
  method: 'GET',
  path: '/v1/test/accounts/:accountId/terms',
  params: z.object({ accountId: zId }),
  response: ok,
  name: 'check_terms',
});
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  routes: [
    handle(practice, async (_req, ctx) => {
      await requireConsent(ctx, 'parental');
      return { ok: true };
    }),
    handle(termsCheck, async ({ params }, ctx) => {
      await requireConsent(ctx, 'terms', { accountId: params.accountId });
      return { ok: true };
    }),
  ],
  catalog: {
    en: {
      'test.consent.parental': 'Parental consent',
      'test.consent.terms': 'Terms',
      'test.consent.photos': 'Photos',
    },
    es: {
      'test.consent.parental': 'Consentimiento parental',
      'test.consent.terms': 'Condiciones',
      'test.consent.photos': 'Fotos',
    },
  },
  contributes: [
    onConsentWithdrawn.add(async (ctx, withdrawn) => {
      // The product reads the record through ctx.em: it is already withdrawn there.
      const row = await ctx.em.findOne(Consent, { id: withdrawn.id });
      withdrawals.push({ ...withdrawn, seenWithdrawn: Boolean(row?.withdrawnAt) });
      if (hookFails.next) throw new Error('the product could not start the deletion');
    }),
  ],
  hooks: {
    'server.onError': async (_error, report) => {
      reported.push(report.where ?? '');
    },
  },
});

type Headers = Record<string, string>;
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });
const miaActor: Actor = {
  kind: 'member',
  id: MINIMAL.member.id,
  accountIds: [MINIMAL.account.id],
  locale: 'en',
};
const mia = actAs(miaActor);
const stranger = actAs({ kind: 'member', id: uuidv7(), accountIds: [OTHER_ACCOUNT] });
const child = (profileId: string) => actAs(profileOn(DEVICE, MINIMAL.account.id, profileId));
const device = actAs(deviceOn(DEVICE, MINIMAL.account.id, [PROFILES.first.id]));

const mine = `/v1/accounts/${MINIMAL.account.id}/consents`;

describe('consent', () => {
  let t: TestApp;
  type Method = 'GET' | 'POST' | 'PUT';
  const call = (method: Method, url: string, headers: Headers = {}, payload?: object) =>
    t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const admin = async (method: Method, url: string, payload?: object) => {
    const res = await call(method, `/v1/admin/content${url}`, owner, payload);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  /** Publish drafts through a set, as an Owner does. */
  const publish = async (versionId: string) => {
    const set = await admin('POST', '/sets', { kind: 'legal', title: 'Legal texts' });
    await admin('POST', `/sets/${set.id}/versions`, { versionId });
    await admin('POST', `/sets/${set.id}/submit`);
    await admin('POST', `/sets/${set.id}/publish`);
  };
  const legal = async (key: string, locale: string, title: string, live = true) => {
    const item = await admin('POST', '/items', {
      kind: 'legal',
      key,
      locale,
      content: { title, body: `${title}.\n\nThe wording a person reads.` },
    });
    if (live) await publish(item.draftVersionId);
    return item as { id: string; draftVersionId: string };
  };
  const give = (headers: Headers, body: object, accountId = MINIMAL.account.id) =>
    call('POST', `/v1/accounts/${accountId}/consents`, headers, body);
  const parental = (profileId: string, extra: object = {}) => ({
    kind: 'parental',
    profileId,
    method: 'test',
    text: { locale: 'en', versionNo: 1 },
    ...extra,
  });
  const rows = () =>
    t.app.orm.em.fork().execute<Record<string, unknown>[]>('select * from consents order by id');
  const missing = (profileId: string, accountId: string | null = MINIMAL.account.id) =>
    consentMissing.call(t.app, t.app.ctx(), { profileId, accountId });

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        ...buffcoreModules(product, {
          profiles: { displayPrefix: 'T', settings: z.object({}) },
          consent,
        }),
        testing,
        // The device and profile kinds, which its route admits.
        deviceKindsModule,
      ],
      product,
    });
    const em = t.app.orm.em.fork();
    await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
    em.create(Account, { id: OTHER_ACCOUNT, displayId: 'T-OTHER1', kind: 'default' });
    const profile = { locale: 'en', settings: {} };
    em.create(Profile, {
      ...profile,
      id: OTHER_PROFILE,
      displayId: 'T-OTHER2',
      accountId: OTHER_ACCOUNT,
      displayName: 'Kai Other',
    });
    em.create(Profile, {
      ...profile,
      id: GONE_PROFILE,
      displayId: 'T-GONE01',
      accountId: MINIMAL.account.id,
      displayName: 'Gone Example',
      deletedAt: new Date(),
    });
    await em.flush();
    await legal('consent.parental', 'en', 'Parental consent');
    await legal('consent.parental', 'es', 'Consentimiento parental');
    await legal('consent.parental', 'de', 'Elterliche Zustimmung', false);
    await legal('terms', 'en', 'Terms of use');
    const photos = await legal('consent.photos', 'en', 'Photos');
    const v2 = await admin('PUT', `/items/${photos.id}/draft`, {
      content: { title: 'Photos', body: 'The second wording.' },
    });
    await publish(v2.id);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('records a consent against the live text in the language read, and emails the receipt in it', async () => {
    const res = await give(
      mia,
      parental(PROFILES.first.id, { text: { locale: 'es', versionNo: 1 } }),
    );
    expect(res.statusCode, res.body).toBe(200);
    const record = res.json();
    const [esItem] = await t.app.orm.em
      .fork()
      .execute<{ live_version_id: string }[]>(
        "select live_version_id from content_items where kind = 'legal' and key = 'consent.parental' and locale = 'es'",
      );
    expect(record).toMatchObject({
      accountId: MINIMAL.account.id,
      profileId: PROFILES.first.id,
      kind: 'parental',
      method: 'test',
      reference: 'test',
      text: { versionId: esItem?.live_version_id, versionNo: 1, locale: 'es' },
      givenBy: MINIMAL.member.id,
      withdrawnAt: null,
      withdrawnBy: null,
    });
    expect(Date.now() - Date.parse(record.givenAt)).toBeLessThan(60_000);

    // The member reads English everywhere else; the receipt is in the language the text was read in.
    await drainJobs(t.app);
    const receipt = t.app.outbox.findLast((m) => m.template === 'emails.consentReceipt');
    expect(receipt?.to).toBe(MINIMAL.member.email);
    expect(receipt?.subject).toBe('Tu comprobante de consentimiento de test');
    expect(receipt?.html).toContain('lang="es"');
    expect(receipt?.text).toContain('Consentimiento parental');
    expect(receipt?.text).toContain(`Para: ${PROFILES.first.name}`);
    expect(receipt?.text).toContain('Leíste la versión 1 del texto, en español.');
  });

  it('emails an English receipt for a text read in English, about the account alone', async () => {
    const res = await give(mia, {
      kind: 'terms',
      method: 'test',
      text: { locale: 'en', versionNo: 1 },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().profileId).toBeNull();
    await drainJobs(t.app);
    const receipt = t.app.outbox.findLast((m) => m.template === 'emails.consentReceipt');
    expect(receipt?.subject).toBe('Your consent receipt from test');
    expect(receipt?.text).toContain('Terms of use');
    expect(receipt?.text).toContain('UTC');
    expect(receipt?.text).not.toContain('For:');
  });

  describe('refuses', () => {
    const refused = async (
      res: { statusCode: number; json(): { code: string } },
      status: number,
      code: string,
    ) => {
      expect(res.statusCode).toBe(status);
      expect(res.json().code).toBe(code);
    };

    it('anyone but a member of the account', async () => {
      const body = parental(PROFILES.second.id);
      await refused(await give({}, body), 401, 'unauthenticated');
      await refused(await give(stranger, body), 403, 'forbidden');
      await refused(await give(owner, body), 403, 'forbidden');
      await refused(await give(child(PROFILES.second.id), body), 403, 'forbidden');
      await refused(await give(device, body), 403, 'forbidden');
    });

    it('a kind the product has not configured, and the wrong subject for the kind', async () => {
      await refused(
        await give(mia, parental(PROFILES.second.id, { kind: 'toString' })),
        400,
        'consent_kind_unknown',
      );
      const { profileId: _none, ...noProfile } = parental(PROFILES.second.id);
      await refused(await give(mia, noProfile), 400, 'consent_profile_needed');
      await refused(
        await give(mia, {
          kind: 'terms',
          profileId: PROFILES.second.id,
          method: 'test',
          text: { locale: 'en', versionNo: 1 },
        }),
        400,
        'consent_profile_unexpected',
      );
    });

    it('a profile that is not one of the account’s live profiles', async () => {
      for (const profileId of [OTHER_PROFILE, GONE_PROFILE, PROFILES.test.id, uuidv7()]) {
        await refused(await give(mia, parental(profileId)), 404, 'not_found');
      }
    });

    it('a method the kind does not accept', async () => {
      await refused(
        await give(mia, parental(PROFILES.second.id, { method: 'sms' })),
        400,
        'consent_method_refused',
      );
      const terms = { kind: 'terms', method: 'card_check', text: { locale: 'en', versionNo: 1 } };
      await refused(await give(mia, terms), 400, 'consent_method_refused');
      const photos = {
        kind: 'photos',
        profileId: PROFILES.second.id,
        method: 'card_check',
        text: { locale: 'en', versionNo: 2 },
      };
      await refused(await give(mia, photos), 400, 'consent_method_refused');
    });

    it('a language without a live version of the text', async () => {
      for (const locale of ['de', 'fr', 'es-US']) {
        const body = parental(PROFILES.second.id, { text: { locale, versionNo: 1 } });
        await refused(await give(mia, body), 409, 'consent_text_unavailable');
      }
    });

    it('a version that is not the live one', async () => {
      const photos = (versionNo: number) => ({
        kind: 'photos',
        profileId: PROFILES.second.id,
        method: 'test',
        text: { locale: 'en', versionNo },
      });
      await refused(await give(mia, photos(1)), 409, 'consent_text_changed');
      await refused(await give(mia, photos(3)), 409, 'consent_text_changed');
      expect((await give(mia, photos(2))).statusCode).toBe(200);
    });

    it('a second consent of a kind while one is in force', async () => {
      await refused(await give(mia, parental(PROFILES.first.id)), 409, 'consent_given');
    });

    it('a method that does not verify, and checks everything before the method runs', async () => {
      const before = verified.length;
      const declined = await give(
        mia,
        parental(PROFILES.second.id, { method: 'card_check', proof: 'declined' }),
      );
      await refused(declined, 400, 'consent_not_verified');
      expect(declined.json().details).toEqual({ reason: 'card_declined' });
      expect(verified.length).toBe(before + 1);
      const stale = parental(PROFILES.second.id, {
        method: 'card_check',
        text: { locale: 'en', versionNo: 9 },
      });
      await refused(await give(mia, stale), 409, 'consent_text_changed');
      await refused(
        await give(mia, parental(PROFILES.first.id, { method: 'card_check' })),
        409,
        'consent_given',
      );
      expect(verified.length).toBe(before + 1);
    });

    it('the test method in production', async () => {
      const env = t.app.env;
      t.app.env = { ...env, APE_ENV: 'production' };
      try {
        await refused(await give(mia, parental(PROFILES.second.id)), 400, 'consent_method_refused');
      } finally {
        t.app.env = env;
      }
    });

    it('a body without the text read', async () => {
      const { text: _text, ...body } = parental(PROFILES.second.id);
      await refused(await give(mia, body), 400, 'validation_failed');
    });

    it('nothing of the refused gives was written', async () => {
      const written = (await rows()).map((r) => `${r.kind}:${r.profile_id ?? 'account'}`);
      expect(written).toEqual([
        `parental:${PROFILES.first.id}`,
        'terms:account',
        `photos:${PROFILES.second.id}`,
      ]);
    });
  });

  it('keeps the method’s reference and never its proof', async () => {
    const res = await give(
      mia,
      parental(PROFILES.second.id, { method: 'card_check', proof: '4242-made-up' }),
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().reference).toMatch(/^chk_\d+$/);
    expect(verified.at(-1)).toEqual({
      accountId: MINIMAL.account.id,
      profileId: PROFILES.second.id,
      kind: 'parental',
      proof: '4242-made-up',
    });
    expect(JSON.stringify(await rows())).not.toContain('4242');
  });

  it('lets one of two gives at once through', async () => {
    const body = (n: number) => ({
      kind: 'parental',
      profileId: n === 1 ? PROFILES.first.id : PROFILES.second.id,
      method: 'card_check',
      proof: 'gate',
      text: { locale: 'en', versionNo: 1 },
    });
    // Both are in force: withdraw them, then give twice for the same profile at once.
    for (const r of (await call('GET', mine, mia)).json().items) {
      if (r.kind === 'parental') await call('POST', `/v1/consents/${r.id}/withdraw`, mia);
    }
    const [a, b] = await Promise.all([give(mia, body(1)), give(mia, body(1))]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect([a, b].find((r) => r.statusCode === 409)?.json().code).toBe('consent_given');
    expect((await give(mia, parental(PROFILES.second.id))).statusCode).toBe(200);
  });

  describe('lists', () => {
    it('an account’s records for its members, newest first, a page at a time', async () => {
      const first = await call('GET', `${mine}?limit=2`, mia);
      expect(first.statusCode).toBe(200);
      const all = (await call('GET', `${mine}?limit=100`, mia)).json().items as { id: string }[];
      expect(first.json().items).toEqual(all.slice(0, 2));
      expect(all.map((r) => r.id)).toEqual(
        all
          .map((r) => r.id)
          .sort()
          .reverse(),
      );
      // Who gave them, by name: the account's own members.
      expect(first.json().names).toEqual({ [MINIMAL.member.id]: MINIMAL.member.name });
      const next = await call('GET', `${mine}?limit=2&cursor=${first.json().nextCursor}`, mia);
      expect(next.json().items[0]).toEqual(all[2]);
      expect((await call('GET', mine, stranger)).statusCode).toBe(403);
      expect((await call('GET', mine, child(PROFILES.first.id))).statusCode).toBe(403);
    });

    it('an account’s records for the Owner only', async () => {
      const url = `/v1/admin/accounts/${MINIMAL.account.id}/consents`;
      const res = await call('GET', url, owner);
      expect(res.statusCode).toBe(200);
      expect(res.json().items).toEqual((await call('GET', mine, mia)).json().items);
      expect((await call('GET', url, support)).statusCode).toBe(403);
      expect((await call('GET', url, mia)).statusCode).toBe(403);
    });

    it('the product’s kinds for anyone signed in, named in their language', async () => {
      const res = await call('GET', '/v1/consent/kinds', mia);
      expect(res.json().kinds).toEqual([
        {
          key: 'parental',
          label: 'Parental consent',
          about: 'profile',
          required: true,
          text: 'consent.parental',
          methods: ['card_check', 'test'],
        },
        {
          key: 'terms',
          label: 'Terms',
          about: 'account',
          required: true,
          text: 'terms',
          methods: ['test'],
        },
        {
          key: 'photos',
          label: 'Photos',
          about: 'profile',
          required: false,
          text: 'consent.photos',
          methods: ['test'],
        },
      ]);
      const inSpanish = await call(
        'GET',
        '/v1/consent/kinds',
        actAs({ ...miaActor, locale: 'es' }),
      );
      expect(inSpanish.json().kinds.map((k: { label: string }) => k.label)).toEqual([
        'Consentimiento parental',
        'Condiciones',
        'Fotos',
      ]);
      expect((await call('GET', '/v1/consent/kinds')).statusCode).toBe(401);
    });
  });

  describe('withdrawal and requireConsent', () => {
    const inForce = async (kind: string, profileId: string | null) =>
      (
        (await call('GET', `${mine}?limit=100`, mia)).json().items as Record<string, unknown>[]
      ).find((r) => r.kind === kind && r.profileId === profileId && r.withdrawnAt === null) as
        | { id: string }
        | undefined;

    it('lets a profile through only while its required consent is in force', async () => {
      expect((await call('GET', '/v1/test/practice', child(PROFILES.second.id))).statusCode).toBe(
        200,
      );
      const record = await inForce('parental', PROFILES.second.id);
      const res = await call('POST', `/v1/consents/${record?.id}/withdraw`, mia);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ id: record?.id, withdrawnBy: MINIMAL.member.id });
      expect(Date.now() - Date.parse(res.json().withdrawnAt)).toBeLessThan(60_000);
      expect(withdrawals.at(-1)).toEqual({
        id: record?.id,
        kind: 'parental',
        accountId: MINIMAL.account.id,
        profileId: PROFILES.second.id,
        seenWithdrawn: true,
      });
      const after = await call('GET', '/v1/test/practice', child(PROFILES.second.id));
      expect(after.statusCode).toBe(403);
      expect(after.json()).toMatchObject({
        code: 'consent_required',
        details: { kind: 'parental' },
      });
      expect(await missing(PROFILES.second.id)).toEqual(['parental']);
    });

    it('refuses a second withdrawal, and anyone outside the account', async () => {
      const [withdrawn] = (await rows()).filter((r) => r.withdrawn_at !== null);
      const again = await call('POST', `/v1/consents/${withdrawn?.id}/withdraw`, mia);
      expect(again.statusCode).toBe(409);
      expect(again.json().code).toBe('consent_withdrawn');
      const record = await inForce('terms', null);
      for (const headers of [stranger, owner]) {
        expect(
          (await call('POST', `/v1/consents/${record?.id}/withdraw`, headers)).statusCode,
        ).toBe(404);
      }
      expect(
        (await call('POST', `/v1/consents/${record?.id}/withdraw`, child(PROFILES.first.id)))
          .statusCode,
      ).toBe(403);
      expect((await call('POST', `/v1/consents/${uuidv7()}/withdraw`, mia)).statusCode).toBe(404);
    });

    it('withdraws a consent in the member’s own account while another account is selected', async () => {
      const em = t.app.orm.em.fork();
      const accountId = uuidv7();
      em.create(Account, { id: accountId, displayId: `T-${accountId}`, kind: 'default' });
      for (const [userId, role] of [
        [MINIMAL.owner.id, 'owner'],
        [MINIMAL.member.id, 'viewer'],
      ] as const) {
        em.create(AccountMember, { accountId, userId, role });
      }
      await em.flush();
      const headers = actAs({ ...miaActor, accountIds: [MINIMAL.account.id, accountId] });
      const given = await give(
        headers,
        { kind: 'terms', method: 'test', text: { locale: 'en', versionNo: 1 } },
        accountId,
      );
      expect(given.statusCode, given.body).toBe(200);
      const res = await call('POST', `/v1/consents/${given.json().id}/withdraw`, {
        ...headers,
        'x-account-id': accountId,
      });
      expect(res.statusCode, res.body).toBe(200);
      const ownId = uuidv7();
      em.create(Account, { id: ownId, displayId: `T-${ownId}`, kind: 'default' });
      em.create(AccountMember, { accountId: ownId, userId: MINIMAL.member.id, role: 'owner' });
      await em.flush();
      const wide = actAs({ ...miaActor, accountIds: [MINIMAL.account.id, accountId, ownId] });
      const own = await give(
        wide,
        { kind: 'terms', method: 'test', text: { locale: 'en', versionNo: 1 } },
        ownId,
      );
      expect(own.statusCode, own.body).toBe(200);
      const other = await call('POST', `/v1/consents/${own.json().id}/withdraw`, {
        ...wide,
        'x-account-id': accountId,
      });
      expect(other.statusCode, other.body).toBe(200);
    });

    it('keeps a withdrawal when the product’s hook fails, and reports the failure', async () => {
      const termsUrl = `/v1/test/accounts/${MINIMAL.account.id}/terms`;
      expect((await call('GET', termsUrl, mia)).statusCode).toBe(200);
      const record = await inForce('terms', null);
      hookFails.next = true;
      try {
        const res = await call('POST', `/v1/consents/${record?.id}/withdraw`, mia);
        expect(res.statusCode, res.body).toBe(200);
      } finally {
        hookFails.next = false;
      }
      expect(reported).toContain('consent.onWithdrawn');
      expect(await inForce('terms', null)).toBeUndefined();
      const after = await call('GET', termsUrl, mia);
      expect(after.json()).toMatchObject({ code: 'consent_required', details: { kind: 'terms' } });
    });

    it('lets consent be given again after a withdrawal', async () => {
      const res = await give(mia, {
        kind: 'terms',
        method: 'test',
        text: { locale: 'en', versionNo: 1 },
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(await missing(PROFILES.first.id)).toEqual([]);
    });
  });

  describe('consent.missing', () => {
    it('names the required kinds a profile lacks, the account’s and its own', async () => {
      expect(await missing(PROFILES.first.id)).toEqual([]);
      expect(await missing(PROFILES.second.id)).toEqual(['parental']);
      expect(await missing(OTHER_PROFILE, OTHER_ACCOUNT)).toEqual(['parental', 'terms']);
    });

    it('asks nothing of a test profile, and everything of a profile without an account that isn’t one', async () => {
      expect(await missing(PROFILES.test.id, null)).toEqual([]);
      expect(await missing(PROFILES.second.id, null)).toEqual(['parental', 'terms']);
    });
  });

  describe('requireConsent', () => {
    const ctx = () => t.app.ctx();

    it('passes a test profile, and refuses a profile without an account that isn’t one', async () => {
      await expect(
        requireConsent(ctx(), 'parental', { accountId: null, profileId: PROFILES.test.id }),
      ).resolves.toBeUndefined();
      await expect(
        requireConsent(ctx(), 'parental', { accountId: null, profileId: PROFILES.first.id }),
      ).rejects.toMatchObject({ code: 'consent_required' });
      await expect(requireConsent(ctx(), 'terms', { accountId: null })).rejects.toMatchObject({
        code: 'consent_required',
      });
    });

    it('is a programming error for an unknown kind, a missing profile or no target', async () => {
      await expect(
        requireConsent(ctx(), 'nope', { accountId: MINIMAL.account.id }),
      ).rejects.toThrow('No consent kind "nope"');
      await expect(
        requireConsent(ctx(), 'parental', { accountId: MINIMAL.account.id }),
      ).rejects.toThrow('name the profile');
      await expect(requireConsent(ctx(), 'parental')).rejects.toThrow('unless a profile is acting');
    });

    it('reads a consent about the account for any of its profiles', async () => {
      const actor: Actor = {
        kind: 'profile',
        id: PROFILES.second.id,
        accountId: MINIMAL.account.id,
      };
      await expect(
        requireConsent(t.app.ctx({ actor }), 'terms', {
          accountId: MINIMAL.account.id,
          profileId: PROFILES.second.id,
        }),
      ).resolves.toBeUndefined();
    });
  });
});
