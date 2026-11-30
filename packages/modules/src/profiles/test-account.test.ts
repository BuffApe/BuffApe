import { defineProduct } from '@buffcore/config';
import { uuidv7 } from '@buffcore/db';
import { enqueue } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { Account } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { runDeletion } from '../privacy/deletion.ts';
import { PrivacyRequest } from '../privacy/entities.ts';
import { deleteAccount, exportFiles } from '../shared/test/privacy.ts';
import { actAs, createProductTestApp, drainJobs, owner, type TestApp } from '../testing.ts';
import { Profile } from './entities.ts';
import { findProfiles, listProfiles } from './lookups.ts';
import { accountProfileIds } from './privacy.ts';
import { seedProfile } from './seed.ts';
import { PROFILES } from './seeds.ts';

const accountId = MINIMAL.account.id;
const legacyId = uuidv7();
const newId = uuidv7();
const settings = { grade: 3, state: 'synthetic' };
const seed = { accountId, displayName: 'Legacy test', locale: 'en', settings, isTest: true };
const product = defineProduct({
  name: 'test',
  buffcore: '0.8.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['profiles'],
});

describe('test profiles stay outside member accounts', () => {
  let t: TestApp;
  let member: { cookie: string };

  beforeAll(async () => {
    t = await createProductTestApp({
      product,
      modules: buffcoreModules(product, {
        profiles: {
          displayPrefix: 'T',
          settings: z.object({ grade: z.number().default(1), state: z.string().optional() }),
        },
      }),
    });
    const em = t.app.orm.em.fork();
    // Reproduce a row that an older seed could attach to a live account.
    em.create(Profile, { ...seed, id: legacyId, displayId: 'T-LEGACY' });
    await em.flush();
    const signedIn = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email: MINIMAL.member.email, password: MINIMAL.member.password },
      headers: { origin: t.app.env.APE_APP_URL },
    });
    expect(signedIn.statusCode).toBe(200);
    member = {
      cookie: [signedIn.headers['set-cookie'] ?? []]
        .flat()
        .map((cookie) => cookie.split(';')[0])
        .join('; '),
    };
  });
  afterAll(async () => t?.close());

  it.each([newId, legacyId])(
    'refuses an account-bound test seed, including an existing row: %s',
    async (id) => {
      const em = t.app.orm.em.fork();
      await expect(
        seedProfile(em, { ...seed, id, displayName: 'Changed', settings: { grade: 9 } }, t.app),
      ).rejects.toMatchObject({ code: 'forbidden' });
      await em.flush();
      expect(await em.fork().findOne(Profile, { id: newId })).toBeNull();
      expect(await em.fork().findOne(Profile, { id: legacyId })).toMatchObject({
        displayName: seed.displayName,
        settings,
      });
    },
  );

  it('seeds a test profile without an account', async () => {
    const em = t.app.orm.em.fork();
    const id = await seedProfile(em, { ...seed, accountId: null }, t.app);
    await em.flush();
    expect(await em.fork().findOne(Profile, { id })).toMatchObject({
      accountId: null,
      isTest: true,
      settings,
    });
  });

  it.each(['find', 'list'])(
    '%s excludes legacy tests from every account-scoped read',
    async (read) => {
      const em = t.app.orm.em.fork();
      const scoped = (isTest?: boolean) => {
        const filter = { accountId, ...(isTest === undefined ? {} : { isTest }) };
        return read === 'find'
          ? findProfiles(em, [PROFILES.first.id, legacyId], filter)
          : listProfiles(em, filter);
      };
      expect((await scoped()).map((p) => p.id)).not.toContain(legacyId);
      expect((await scoped()).map((p) => p.id)).toContain(PROFILES.first.id);
      expect(await scoped(true)).toEqual([]);
      // Trusted, unscoped operator reads can still inspect test rows.
      expect((await findProfiles(em, [legacyId], { isTest: true }))[0]?.id).toBe(legacyId);
    },
  );

  it('omits legacy tests from the member profile list', async () => {
    const res = await t.server.inject({
      url: `/v1/accounts/${accountId}/profiles`,
      headers: member,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().items.map((p: { id: string }) => p.id)).toEqual([
      PROFILES.first.id,
      PROFILES.second.id,
    ]);
  });

  it('refuses member changes to a legacy test without saving any fields', async () => {
    const res = await t.server.inject({
      method: 'PATCH',
      url: `/v1/profiles/${legacyId}`,
      headers: member,
      payload: { displayName: 'Changed', locale: 'es', settings: { grade: 9, state: 'changed' } },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe('not_found');
    expect(await t.app.orm.em.fork().findOne(Profile, { id: legacyId })).toMatchObject(seed);
  });

  it.each([legacyId, PROFILES.test.id])(
    'refuses a new member deletion request for a test: %s',
    async (profileId) => {
      const res = await t.server.inject({
        method: 'POST',
        url: `/v1/accounts/${accountId}/privacy/deletions`,
        headers: member,
        payload: { profileId },
      });
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe('not_found');
      expect(
        (await t.app.orm.em.fork().findOneOrFail(Profile, { id: profileId })).deletedAt,
      ).toBeNull();
    },
  );

  it('cancels an older deletion request for a test profile', async () => {
    const em = t.app.orm.em.fork();
    const deletedAt = new Date();
    await em.nativeUpdate(Profile, { id: legacyId }, { deletedAt });
    const request = em.create(PrivacyRequest, {
      accountId,
      subjectType: 'profile',
      subjectId: legacyId,
      type: 'deletion',
      askedBy: MINIMAL.member.id,
      askedByKind: 'member',
      holdUntil: new Date(Date.now() + 86_400_000),
    });
    await em.flush();
    try {
      const res = await t.server.inject({
        method: 'POST',
        url: `/v1/privacy/requests/${request.id}/cancel`,
        headers: member,
      });
      expect(res.statusCode).toBe(200);
      expect((await em.fork().findOneOrFail(Profile, { id: legacyId })).deletedAt).toBeNull();
      expect((await em.fork().findOneOrFail(PrivacyRequest, { id: request.id })).status).toBe(
        'cancelled',
      );
    } finally {
      await em.nativeUpdate(Profile, { id: legacyId }, { deletedAt: null });
      await em.nativeDelete(PrivacyRequest, { id: request.id });
    }
  });

  it('names a legacy test profile in a delayed deletion-asked email', async () => {
    const em = t.app.orm.em.fork();
    const request = em.create(PrivacyRequest, {
      accountId,
      subjectType: 'profile',
      subjectId: legacyId,
      type: 'deletion',
      askedBy: MINIMAL.member.id,
      askedByKind: 'member',
      holdUntil: new Date(Date.now() + 86_400_000),
    });
    await em.flush();
    const before = t.app.outbox.length;
    try {
      await enqueue(t.app.ctx(), 'privacy.deletion-asked', { requestId: request.id });
      await drainJobs(t.app);
      const [mail] = t.app.outbox
        .slice(before)
        .filter((m) => m.template === 'emails.privacyDeletionAsked');
      expect(mail?.to).toBe(MINIMAL.member.email);
      expect(mail?.subject).toBe("Legacy test's profile in test will be deleted");
      expect(mail?.text).toContain("We were asked to delete Legacy test's profile");
      expect(mail?.text).not.toContain('We were asked to delete your account');
    } finally {
      await em.nativeDelete(PrivacyRequest, { id: request.id });
    }
  });

  it('completes an older pending deletion of a legacy test profile and names it in the done email', async () => {
    const em = t.app.orm.em.fork();
    const profile = em.create(Profile, {
      ...seed,
      displayId: 'T-PENDING',
      deletedAt: new Date(),
    });
    const request = em.create(PrivacyRequest, {
      accountId,
      subjectType: 'profile',
      subjectId: profile.id,
      type: 'deletion',
      askedBy: MINIMAL.member.id,
      askedByKind: 'member',
      holdUntil: new Date(Date.now() - 1_000),
    });
    await em.flush();
    const before = t.app.outbox.length;
    await runDeletion({ requestId: request.id }, t.app.ctx());
    expect(await em.fork().findOne(Profile, { id: profile.id })).toBeNull();
    expect((await em.fork().findOneOrFail(PrivacyRequest, { id: request.id })).status).toBe('done');
    expect(await em.fork().findOne(Account, { id: accountId })).not.toBeNull();
    const [mail] = t.app.outbox
      .slice(before)
      .filter((m) => m.template === 'emails.privacyDeletionDone');
    expect(mail?.to).toBe(MINIMAL.member.email);
    expect(mail?.subject).toBe("Legacy test's profile was deleted from test");
    expect(mail?.subject).not.toContain('account was deleted');
    expect(mail?.text).toContain("we deleted Legacy test's profile");
    expect(mail?.text).not.toContain('we deleted your account');
  });

  it('includes legacy tests and their settings in account exports and privacy subjects', async () => {
    expect(await accountProfileIds(t.app.ctx(), accountId)).toEqual([
      PROFILES.first.id,
      PROFILES.second.id,
      legacyId,
    ]);
    const files = await exportFiles(t.app, accountId);
    expect((files['profiles/profiles.json'] as { id: string }[]).map((p) => p.id)).toEqual([
      PROFILES.first.id,
      PROFILES.second.id,
      legacyId,
    ]);
    expect(
      (files['profiles/profiles.json'] as { id: string }[]).find((p) => p.id === legacyId),
    ).toMatchObject({ isTest: true, accountId, settings });
  });

  it('refuses legacy tests in new previews and omits them from an existing preview', async () => {
    const mint = () =>
      t.server.inject({
        method: 'POST',
        url: '/v1/admin/preview-tokens',
        headers: actAs(owner),
        payload: { profileId: legacyId },
      });
    const refused = await mint();
    expect(refused.statusCode).toBe(400);
    expect(refused.json().code).toBe('preview_profile');
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(Profile, { id: legacyId }, { accountId: null });
    try {
      const minted = await mint();
      expect(minted.statusCode).toBe(200);
      await em.nativeUpdate(Profile, { id: legacyId }, { accountId });
      const me = await t.server.inject({
        url: '/v1/me',
        headers: { 'x-ape-preview': minted.json().token },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json().preview).toEqual({});
    } finally {
      await em.nativeUpdate(Profile, { id: legacyId }, { accountId });
    }
  });

  it('lets an operator create, seed-update and preview an accountless test', async () => {
    const made = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/profiles/test',
      headers: actAs(owner),
      payload: { displayName: 'Preview test', settings },
    });
    expect(made.statusCode).toBe(200);
    const { id } = made.json();
    const em = t.app.orm.em.fork();
    const updated = { grade: 4, state: 'updated synthetic' };
    await seedProfile(em, { ...seed, id, accountId: null, settings: updated }, t.app);
    await em.flush();
    const opened = await t.server.inject({
      url: `/v1/admin/profiles/${id}`,
      headers: actAs(owner),
    });
    expect(opened.json()).toMatchObject({ accountId: null, isTest: true, settings: updated });
    const minted = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/preview-tokens',
      headers: actAs(owner),
      payload: { profileId: id },
    });
    expect(minted.statusCode).toBe(200);
    const me = await t.server.inject({
      url: '/v1/me',
      headers: { 'x-ape-preview': minted.json().token },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().preview.profile).toMatchObject({ id, settings: updated });
  });

  it('deletes every profile in the account, including legacy tests', async () => {
    await deleteAccount(t.app.ctx(), { accountId, anonymousId: uuidv7() }, true);
    expect(await t.app.orm.em.fork().findOne(Profile, { id: legacyId })).toBeNull();
    expect(await t.app.orm.em.fork().findOne(Profile, { id: PROFILES.first.id })).toBeNull();
  });
});
