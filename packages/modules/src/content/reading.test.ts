import { createHash } from 'node:crypto';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp, testRedisKeys } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from '../inbox/manifest.ts';
import { contentKinds } from './kinds.ts';
import content from './manifest.ts';

/** Test-only: a module that declares the `tip` kind. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [
    contentKinds.add({ tip: { schema: z.object({ text: z.string().min(1).max(80) }) } }),
  ],
});

type Headers = Record<string, string>;
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: uuidv7(), roles: ['support'] });
const reader = (locale: string) => actAs({ kind: 'member', id: MINIMAL.member.id, locale });
const preview = (token: string): Headers => ({ 'x-ape-preview': token });

describe('content reading, variants and previews', () => {
  let t: TestApp;
  type Method = 'GET' | 'POST' | 'PUT' | 'PATCH';
  const call = (method: Method, url: string, headers: Headers, payload?: object) =>
    t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  /** An Owner call to the content admin that must succeed; returns its JSON. */
  const admin = async (method: Method, url: string, payload?: object) => {
    const res = await call(method, `/v1/admin/content${url}`, owner, payload);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const read = (key: string, headers: Headers) => call('GET', `/v1/content/tip/${key}`, headers);
  const newItem = (key: string, text: string, locale = 'en') =>
    admin('POST', '/items', { kind: 'tip', key, locale, content: { text } });
  const newSet = (title: string) => admin('POST', '/sets', { kind: 'tips', title });
  const publish = async (versionIds: string[]) => {
    const set = await newSet('Tips');
    for (const versionId of versionIds)
      await admin('POST', `/sets/${set.id}/versions`, { versionId });
    await admin('POST', `/sets/${set.id}/submit`);
    return admin('POST', `/sets/${set.id}/publish`);
  };
  const mint = async (body: object = {}) => {
    const res = await call('POST', '/v1/admin/preview-tokens', owner, body);
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as { token: string; expiresAt: string };
  };
  const redisKey = (token: string) =>
    `${t.app.keyPrefix}preview:${createHash('sha256').update(token).digest('hex')}`;
  const listed = async (key: string) =>
    (await admin('GET', `/items?q=${key}&kind=tip`)).items as {
      locale: string;
      outdated: boolean;
    }[];

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, audit, inbox, content, testing] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('makes a language variant from the live content, outdated once the source moves on', async () => {
    const source = await newItem('variant', 'Hello');
    const refused = await call('POST', `/v1/admin/content/items/${source.id}/variants`, owner, {
      locale: 'es',
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().code).toBe('source_not_live');
    expect(t.app.i18n.t('es', refused.json().messageKey)).toContain('Publica');
    expect(t.app.i18n.t('en', refused.json().messageKey)).toContain('Publish');

    await publish([source.draftVersionId]);
    const es = await admin('POST', `/items/${source.id}/variants`, { locale: 'es' });
    expect(es).toMatchObject({ kind: 'tip', key: 'variant', locale: 'es', liveVersionId: null });
    expect(es.sourceItemId).toBe(source.id);
    expect(es.versions[0]).toMatchObject({
      versionNo: 1,
      state: 'draft',
      sourceVersionId: source.draftVersionId,
      editedByHand: false,
    });
    const copy = await admin('GET', `/items/${es.id}/versions/${es.draftVersionId}`);
    expect(copy.content).toEqual({ text: 'Hello' });
    expect(await listed('variant')).toEqual([
      expect.objectContaining({ locale: 'es', outdated: false }),
      expect.objectContaining({ locale: 'en', outdated: false }),
    ]);

    // The source publishes again: the variant is outdated until its draft is saved against it.
    const v2 = await admin('PUT', `/items/${source.id}/draft`, {
      content: { text: 'Hello again' },
    });
    await publish([v2.id]);
    expect((await listed('variant')).map((i) => i.outdated)).toEqual([true, false]);
    const translated = await admin('PUT', `/items/${es.id}/draft`, {
      content: { text: 'Hola otra vez' },
    });
    expect(translated).toMatchObject({ sourceVersionId: v2.id, editedByHand: true });
    expect((await listed('variant')).map((i) => i.outdated)).toEqual([false, false]);

    const twin = await call('POST', `/v1/admin/content/items/${source.id}/variants`, owner, {
      locale: 'es',
    });
    expect(twin.json().code).toBe('item_exists');
    const missing = `/v1/admin/content/items/${uuidv7()}/variants`;
    expect((await call('POST', missing, owner, { locale: 'fr' })).statusCode).toBe(404);
    const path = `/v1/admin/content/items/${source.id}/variants`;
    expect((await call('POST', path, support, { locale: 'fr' })).statusCode).toBe(403);
  });

  it("reads the published content in the reader's language, falling back es-US → es → en", async () => {
    const en = await newItem('greet', 'Hello');
    expect((await read('greet', reader('en'))).statusCode).toBe(404); // nothing published yet
    await publish([en.draftVersionId]);
    const text = async (locale: string) => {
      const res = await read('greet', reader(locale));
      expect(res.statusCode, res.body).toBe(200);
      const { locale: shown, content } = res.json();
      return `${shown}: ${content.text}`;
    };
    expect(await text('es-US')).toBe('en: Hello');
    expect((await read('greet', reader('en'))).json().versionNo).toBe(1);

    const es = await admin('POST', `/items/${en.id}/variants`, { locale: 'es' });
    await admin('PUT', `/items/${es.id}/draft`, { content: { text: 'Hola' } });
    await publish([es.draftVersionId]);
    expect(await text('es-US')).toBe('es: Hola');
    expect(await text('es')).toBe('es: Hola');
    expect(await text('en')).toBe('en: Hello');
    expect(await text('fr')).toBe('en: Hello');

    const us = await admin('POST', `/items/${en.id}/variants`, { locale: 'es-US' });
    await publish([us.draftVersionId]);
    expect(await text('es-US')).toBe('es-US: Hello');
    expect((await read('greet', owner)).json()).toMatchObject({ kind: 'tip', key: 'greet' });

    // The answer names the version it served, so a reader can record which one it saw.
    const v2 = await admin('PUT', `/items/${en.id}/draft`, { content: { text: 'Hi' } });
    await publish([v2.id]);
    expect((await read('greet', reader('en'))).json()).toMatchObject({
      locale: 'en',
      versionNo: 2,
      content: { text: 'Hi' },
    });

    expect((await read('greet', {})).statusCode).toBe(401);
    expect((await read('nothing-here', reader('en'))).statusCode).toBe(404);
    expect((await read('NotAKey', reader('en'))).statusCode).toBe(400);
  });

  it("shows a preview the set's drafts, and everyone else what is published", async () => {
    const item = await newItem('preview', 'Live');
    await publish([item.draftVersionId]);
    const draft = await admin('PUT', `/items/${item.id}/draft`, { content: { text: 'Draft' } });
    const fresh = await newItem('preview-new', 'Brand new');
    const set = await newSet('Previewed');
    await admin('POST', `/sets/${set.id}/versions`, { versionId: draft.id });
    await admin('POST', `/sets/${set.id}/versions`, { versionId: fresh.draftVersionId });

    const before = Date.now();
    const { token, expiresAt } = await mint({ setId: set.id });
    expect(token).toMatch(/^[\w-]{43}$/);
    const minutes = (Date.parse(expiresAt) - before) / 60_000;
    expect(minutes).toBeGreaterThan(14.9);
    expect(minutes).toBeLessThanOrEqual(15.1);
    // Redis holds a hash of the token, for 15 minutes, never the token itself.
    expect(await t.app.redis.ttl(redisKey(token))).toBeGreaterThan(890);
    expect(await t.app.redis.get(redisKey(token))).not.toContain(token);
    expect(await testRedisKeys(t.app.redis, `${t.app.keyPrefix}*${token}*`)).toEqual([]);

    expect((await read('preview', preview(token))).json()).toMatchObject({
      versionNo: 2,
      content: { text: 'Draft' },
    });
    expect((await read('preview-new', preview(token))).json().content).toEqual({
      text: 'Brand new',
    });
    expect((await read('preview', reader('en'))).json()).toMatchObject({
      versionNo: 1,
      content: { text: 'Live' },
    });
    expect((await read('preview-new', reader('en'))).statusCode).toBe(404);
    // The preview's app reads which set it shows; nobody else's `me` says anything of previews.
    const me = (await call('GET', '/v1/me', preview(token))).json();
    expect(me.preview).toEqual({ setId: set.id });
    expect((await call('GET', '/v1/me', reader('en'))).json()).not.toHaveProperty('preview');

    const plain = await mint();
    expect((await read('preview', preview(plain.token))).json().content).toEqual({ text: 'Live' });
    const unknownSet = await call('POST', '/v1/admin/preview-tokens', owner, { setId: uuidv7() });
    expect(unknownSet.statusCode).toBe(404);
    expect((await call('POST', '/v1/admin/preview-tokens', support, {})).statusCode).toBe(403);
    expect((await call('POST', '/v1/admin/preview-tokens', {}, {})).statusCode).toBe(401);

    const [row] = await t.app.orm.em
      .fork()
      .execute<{ actor_id: string; result: string }[]>(
        "select actor_id, result from audit_log where action = 'content.create_preview_token' order by at limit 1",
      );
    expect(row).toEqual({ actor_id: MINIMAL.owner.id, result: 'ok' });
  });

  it('refuses a profile nobody says is a test profile, and never replays a token', async () => {
    // Without the profiles feature, nobody answers `profiles.testProfile`: the profile is refused.
    const refused = await call('POST', '/v1/admin/preview-tokens', owner, { profileId: uuidv7() });
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({
      code: 'preview_profile',
      messageKey: 'content.errors.previewProfile',
    });
    expect(t.app.i18n.t('en', 'content.errors.previewProfile')).toContain('test profile');
    expect(t.app.i18n.t('es', 'content.errors.previewProfile')).toContain('perfil de prueba');

    // The same idempotency key mints a new token each time; Redis keeps no response to replay.
    const again = { ...owner, 'idempotency-key': 'preview-again' };
    const first = await call('POST', '/v1/admin/preview-tokens', again, {});
    const second = await call('POST', '/v1/admin/preview-tokens', again, {});
    expect(second.statusCode).toBe(200);
    expect(second.headers['idempotent-replay']).toBeUndefined();
    expect(second.json().token).not.toBe(first.json().token);
    expect(await testRedisKeys(t.app.redis, `${t.app.keyPrefix}idem:*`)).toEqual([]);
  });

  it('refuses a preview on admin routes and writes, even for the Owner', async () => {
    const item = await newItem('preview-refused', 'Live');
    const { token } = await mint();
    const refusals: [Method, string, object?][] = [
      ['GET', '/v1/admin/content/items'],
      ['GET', `/v1/admin/content/items/${item.id}`],
      ['PUT', `/v1/admin/content/items/${item.id}/draft`, { content: { text: 'x' } }],
      ['POST', '/v1/admin/preview-tokens', {}],
      ['GET', '/v1/admin/operators'],
      ['PATCH', '/v1/me', { name: 'Changed' }],
    ];
    for (const [method, url, payload] of refusals) {
      const res = await call(method, url, preview(token), payload);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(res.json().code).toBe('forbidden');
    }

    // It reads as the operator's own user, without their accounts or operator roles.
    const me = (await call('GET', '/v1/me', preview(token))).json();
    expect(me).toMatchObject({ user: { id: MINIMAL.owner.id }, operator: null, accounts: [] });
  });

  it('refuses unknown and expired tokens, and tokens anywhere but the header', async () => {
    const unknown = await read('greet', preview('not-a-token'));
    expect(unknown.statusCode).toBe(401);
    expect(unknown.json()).toMatchObject({
      code: 'preview_invalid',
      messageKey: 'content.errors.previewInvalid',
    });
    expect(t.app.i18n.t('en', unknown.json().messageKey)).toContain('preview has ended');
    expect(t.app.i18n.t('es', unknown.json().messageKey)).toContain('vista previa terminó');
    expect((await read('greet', preview(''))).json().code).toBe('preview_invalid');

    const { token } = await mint();
    await t.app.redis.pexpire(redisKey(token), 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await read('greet', preview(token))).json().code).toBe('preview_invalid');

    // In a URL, a token is nobody: the route reads it only from the header.
    const fresh = await mint();
    for (const query of [`x-ape-preview=${fresh.token}`, `preview=${fresh.token}`]) {
      const res = await call('GET', `/v1/content/tip/greet?${query}`, {});
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe('unauthenticated');
    }
  });

  it('lets a preview header win over a session cookie', async () => {
    const origin = { origin: 'http://localhost:4301' };
    const signIn = await call('POST', '/v1/auth/sign-in/email', origin, {
      email: MINIMAL.member.email,
      password: MINIMAL.member.password,
    });
    expect(signIn.statusCode).toBe(200);
    const cookie = [signIn.headers['set-cookie'] ?? []]
      .flat()
      .map((c) => c.split(';')[0])
      .join('; ');
    const session = (await call('GET', '/v1/me', { ...origin, cookie })).json();
    expect(session.user.id).toBe(MINIMAL.member.id);
    expect(session.accounts).toHaveLength(1);

    const { token } = await mint();
    expect(session).not.toHaveProperty('preview');
    const both = (await call('GET', '/v1/me', { ...origin, cookie, ...preview(token) })).json();
    expect(both).toMatchObject({ user: { id: MINIMAL.owner.id }, accounts: [], preview: {} });
    const stale = await call('GET', '/v1/me', { ...origin, cookie, ...preview('expired') });
    expect(stale.statusCode).toBe(401);
  });
});
