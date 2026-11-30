import { DEVICE_HEADER, PROFILE_HEADER } from '@buffcore/contracts/devices';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { closeAuth, MINIMAL } from '@buffcore/modules/identity';
import { fakePushes } from '@buffcore/modules/push';
import { createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import composition from './app.ts';
import { deleteAccountNotes, deleteProfileNotes, exportNotes } from './modules/notes/privacy.ts';

/**
 * The playground's family setup (v0.5): a member signs in for real, adds a profile, consents for
 * it in Spanish with the test method, and turns a device into profile mode; the profile writes
 * notes there, and the account's members hear of it on all three channels in their language.
 */
describe('the playground with a shared device', () => {
  let t: TestApp;
  let cookie = '';
  let profileId = '';
  let secret = '';
  const account = MINIMAL.account.id;

  type Headers = Record<string, string>;
  const call = async (method: string, url: string, headers: Headers, payload?: object) => {
    const res = await t.server.inject({
      method: method as 'GET',
      url,
      headers,
      ...(payload ? { payload } : {}),
    });
    return { status: res.statusCode, json: res.body ? res.json() : null };
  };
  const member = (method: string, url: string, payload?: object) =>
    call(method, url, { cookie }, payload);
  const device = (method: string, url: string, payload?: object, profile = profileId) =>
    call(
      method,
      url,
      { [DEVICE_HEADER]: secret, ...(profile ? { [PROFILE_HEADER]: profile } : {}) },
      payload,
    );

  beforeAll(async () => {
    t = await createTestApp({ modules: composition.modules, product: composition.product });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    const signIn = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email: MINIMAL.member.email, password: MINIMAL.member.password },
      headers: { origin: t.app.env.APE_APP_URL },
    });
    cookie = [signIn.headers['set-cookie'] ?? []]
      .flat()
      .map((c) => c.split(';')[0])
      .join('; ');
    const added = await member('POST', `/v1/accounts/${account}/profiles`, {
      displayName: 'Rio Example',
    });
    profileId = added.json.id;
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('keeps a profile off devices until a grown-up consents, read in Spanish', async () => {
    expect((await member('PUT', `/v1/accounts/${account}/pin`, { pin: '2468' })).status).toBe(200);
    const early = await member('POST', `/v1/accounts/${account}/devices`, {
      name: 'Kitchen tablet',
      profileIds: [profileId],
    });
    expect(early.json.code).toBe('consent_required');

    const text = await member('GET', '/v1/legal/consent.family?locale=es', undefined);
    expect(text.json).toMatchObject({ locale: 'es', title: 'Consentimiento para un perfil' });
    expect(text.json.locales).toEqual(['en', 'es']);
    const given = await member('POST', `/v1/accounts/${account}/consents`, {
      kind: 'family',
      profileId,
      method: 'test',
      text: { locale: 'es', versionNo: text.json.versionNo },
    });
    expect(given.status).toBe(200);

    const grant = await member('POST', `/v1/accounts/${account}/devices`, {
      name: 'Kitchen tablet',
      profileIds: [profileId],
    });
    expect(grant.status).toBe(200);
    secret = grant.json.secret;
  });

  it("lets the profile write and read the account's notes there, titled without AI", async () => {
    expect((await member('PATCH', '/v1/me', { locale: 'es' })).status).toBe(200);
    const token = { kind: 'fcm', token: 'made-up-fcm-token-for-the-member' };
    expect((await member('POST', '/v1/push/tokens', token)).status).toBe(200);
    const written = await device('POST', '/v1/notes', {
      body: 'Drew a fox with seven tails and a very long scarf today',
    });
    expect(written.json).toMatchObject({ title: 'Drew a fox with seven tails', imageId: null });
    const listed = await device('GET', '/v1/notes');
    expect(listed.json.items.map((n: { id: string }) => n.id)).toEqual([written.json.id]);
    const calls = await t.app.orm.em.fork().execute('select id from ai_calls');
    expect(calls).toHaveLength(0);
  });

  it("tells the account's members by email, push and in-app, in their language", async () => {
    await drainJobs(t.app);
    const rows = await t.app.orm.em
      .fork()
      .execute<{ channel: string; status: string; locale: string }[]>(
        "select channel, status, locale from notifications where kind = 'notes.ready' order by channel",
      );
    expect(rows).toEqual([
      { channel: 'email', status: 'sent', locale: 'es' },
      { channel: 'in-app', status: 'sent', locale: 'es' },
      { channel: 'push', status: 'sent', locale: 'es' },
    ]);
    const mail = t.app.outbox.find((m) => m.template === 'notes.ready');
    expect(mail).toMatchObject({
      to: MINIMAL.member.email,
      subject: 'Una nota nueva en playground',
    });
    expect(fakePushes(t.app).at(-1)).toMatchObject({ title: 'Una nota nueva', link: '/' });
    const list = await member('GET', '/v1/notifications');
    expect(list.json.items[0]).toMatchObject({ title: 'Una nota nueva' });
  });

  it("puts only the account's own note images on notes", async () => {
    const em = t.app.orm.em.fork();
    const upload = async (accountId: string, profile: string | null) => {
      const id = uuidv7();
      await em.execute(
        `insert into uploads (id, account_id, profile_id, kind, status, type, created_at, delete_after)
         values (?, ?, ?, 'note_image', 'ready', 'image/png', now(), now() + interval '1 day')`,
        [id, accountId, profile],
      );
      return id;
    };
    const mine = await upload(account, null);
    const withImage = await member('POST', '/v1/notes', { body: 'A photo', imageId: mine });
    expect(withImage.json.imageId).toBe(mine);
    const elsewhere = await upload(uuidv7(), null);
    const refused = await member('POST', '/v1/notes', { body: 'Not mine', imageId: elsewhere });
    expect(refused).toMatchObject({ status: 404, json: { code: 'image_not_found' } });
    // A profile puts only its own uploads on its notes.
    const notTheProfiles = await device('POST', '/v1/notes', { body: 'Hers', imageId: mine });
    expect(notTheProfiles.status).toBe(404);
    const its = await upload(account, profileId);
    expect((await device('POST', '/v1/notes', { body: 'Mine', imageId: its })).status).toBe(200);
  });

  it('gives a device that picked no profile no notes', async () => {
    expect((await device('GET', '/v1/notes', undefined, '')).json.items).toEqual([]);
    expect((await device('POST', '/v1/notes', { body: 'Hi' }, '')).status).toBe(403);
  });

  it("exports the account's notes, and deletes a profile's and then the account's", async () => {
    const ctx = t.app.ctx({ actor: null });
    const exported = await exportNotes(ctx, { accountId: account });
    const notes = exported.json?.['notes/notes.json'] as { profileId: string | null }[];
    expect(notes.filter((n) => n.profileId === profileId)).toHaveLength(2);
    const count = async () =>
      (await t.app.orm.em.fork().execute<{ n: number }[]>('select count(*)::int n from notes'))[0]
        ?.n;
    await deleteProfileNotes(ctx, { profileId });
    expect(await count()).toBe(1);
    await deleteAccountNotes(ctx, { accountId: account });
    expect(await count()).toBe(0);
  });
});
