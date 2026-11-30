import { runSeeds, uuidv7 } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { getMigrations } from 'better-auth/db/migration';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import audit from '../audit/manifest.ts';
import { deviceKindsModule } from '../shared/test/kinds.ts';
import { closeAuth, getAuth } from './auth.ts';
import { Account, AccountMember, Operator } from './entities.ts';
import identity from './manifest.ts';
import { MINIMAL } from './seeds.ts';
import { authenticate, signedInWithin } from './service.ts';
import { type Jar, jar, totp } from './testing.ts';

/** Move a session back in time, in the database and in the sign-in library's Redis cache. */
async function backdate(t: TestApp, cookies: Jar, s: { ageHours: number; expiresInDays?: number }) {
  const token = cookies.sessionToken();
  const createdAt = new Date(Date.now() - s.ageHours * 3_600_000);
  const expiresAt =
    s.expiresInDays === undefined ? null : new Date(Date.now() + s.expiresInDays * 86_400_000);
  await t.app.orm.em
    .fork()
    .execute(
      'update auth_sessions set created_at = ?, expires_at = coalesce(?, expires_at) where token = ?',
      [createdAt, expiresAt, token],
    );
  const key = `${t.app.keyPrefix}auth:${token}`;
  const cached = JSON.parse((await t.app.redis.get(key)) ?? 'null');
  if (!cached) return;
  cached.session.createdAt = createdAt;
  if (expiresAt) cached.session.expiresAt = expiresAt;
  await t.app.redis.set(key, JSON.stringify(cached), 'KEEPTTL');
}

describe('identity', () => {
  let t: TestApp;
  const origin = { origin: 'http://localhost:4301' };

  beforeAll(async () => {
    // Devices' kinds, whose credential header identity steps aside for.
    t = await createTestApp({ modules: [identity, audit, deviceKindsModule] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const post = (
    url: string,
    payload: unknown,
    cookies = jar(),
    headers: Record<string, string> = {},
  ) =>
    t.server.inject({
      method: 'POST',
      url,
      payload: payload as object,
      headers: { ...origin, cookie: cookies.header(), ...headers },
    });
  const get = (url: string, cookies = jar()) =>
    t.server.inject({ url, headers: { ...origin, cookie: cookies.header() } });

  it('gives the sign-in library exactly the schema it expects', async () => {
    const auth = getAuth(t.app);
    const plan = await getMigrations(auth.options as never, { throwOnUnsafe: false });
    expect(plan.toBeCreated.map((x) => x.table)).toEqual([]);
    expect(plan.toBeAdded.map((x) => `${x.table}:${Object.keys(x.fields)}`)).toEqual([]);
    expect(plan.schemaProblems).toEqual([]);
  });

  it('makes an operator set up two-step sign-in before any admin route, then audits their writes', async () => {
    const cookies = jar();
    const signIn = await post(
      '/v1/auth/sign-in/email',
      { email: MINIMAL.owner.email, password: MINIMAL.owner.password },
      cookies,
    );
    expect(signIn.statusCode).toBe(200);
    cookies.take(signIn.headers['set-cookie']);

    const me = (await get('/v1/me', cookies)).json();
    expect(me.operator).toEqual({ roles: ['owner'], needsTwoFactor: true, approves: true });
    expect((await get('/v1/admin/operators', cookies)).json().code).toBe('two_factor_required');

    const enable = await post(
      '/v1/auth/two-factor/enable',
      { password: MINIMAL.owner.password },
      cookies,
    );
    expect(enable.statusCode).toBe(200);
    cookies.take(enable.headers['set-cookie']);
    const { totpURI } = enable.json();
    const verify = await post('/v1/auth/two-factor/verify-totp', { code: totp(totpURI) }, cookies);
    expect(verify.statusCode).toBe(200);
    cookies.take(verify.headers['set-cookie']);

    const operators = await get('/v1/admin/operators', cookies);
    expect(operators.statusCode).toBe(200);
    expect(operators.json().items[0]).toMatchObject({
      email: MINIMAL.owner.email,
      twoFactorEnabled: true,
    });

    // Next time, sign-in stops for the code.
    const fresh = jar();
    const again = await post(
      '/v1/auth/sign-in/email',
      { email: MINIMAL.owner.email, password: MINIMAL.owner.password },
      fresh,
    );
    expect(again.json().twoFactorRedirect).toBe(true);
    fresh.take(again.headers['set-cookie']);
    expect((await get('/v1/admin/operators', fresh)).statusCode).toBe(401);
    const second = await post('/v1/auth/two-factor/verify-totp', { code: totp(totpURI) }, fresh);
    fresh.take(second.headers['set-cookie']);

    const invite = await post('/v1/admin/invite-codes', { uses: 2 }, fresh);
    expect(invite.json().code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const log = (await get('/v1/admin/audit', fresh)).json();
    expect(log.items[0]).toMatchObject({
      actorKind: 'operator',
      actorId: MINIMAL.owner.id,
      action: 'identity.create_invite_code',
      result: 'ok',
    });
  });

  it('signs up, emails a code in the person’s language, and verifies the address', async () => {
    const email = 'nueva@example.test';
    const res = await post('/v1/sign-up', {
      name: 'Nueva Persona',
      email,
      password: 'a-long-password',
      locale: 'es-US',
    });
    expect(res.json()).toEqual({ ok: true, next: 'verify-email' });
    // The code goes out after the answer.
    await vi.waitFor(() => expect(t.app.outbox.some((m) => m.to === email)).toBe(true), {
      timeout: 10_000,
    });
    const mail = t.app.outbox.findLast((m) => m.to === email);
    expect(mail?.subject).toMatch(/^\d{6} es tu código de test$/);
    const otp = mail?.subject.slice(0, 6);

    const blocked = await post('/v1/auth/sign-in/email', { email, password: 'a-long-password' });
    expect(blocked.statusCode).toBe(403);
    const verified = await post('/v1/auth/email-otp/verify-email', { email, otp });
    expect(verified.statusCode).toBe(200);

    const cookies = jar();
    cookies.take(
      (await post('/v1/auth/sign-in/email', { email, password: 'a-long-password' }, cookies))
        .headers['set-cookie'],
    );
    const me = (await get('/v1/me', cookies)).json();
    expect(me).toMatchObject({
      user: { email, locale: 'es-US', emailVerified: true },
      operator: null,
    });
    expect(me.accounts).toHaveLength(1);
    expect(me.accounts[0]).toMatchObject({ role: 'owner', isPrimary: true });
  });

  it('refuses the library’s own open sign-up: sign-up is POST /v1/sign-up', async () => {
    const open = await post('/v1/auth/sign-up/email', {
      name: 'X',
      email: 'y@example.test',
      password: 'a-long-password',
    });
    expect(open.statusCode).toBe(404);
  });

  it('offers no emailed-code sign-in unless the product lists it', async () => {
    const send = await post('/v1/auth/email-otp/send-verification-otp', {
      email: MINIMAL.member.email,
      type: 'sign-in',
    });
    expect(send.statusCode).toBe(404);
    const signIn = await post('/v1/auth/sign-in/email-otp', {
      email: MINIMAL.member.email,
      otp: '123456',
    });
    expect(signIn.statusCode).toBe(404);
  });

  it('knows how recently a session signed in, which renewing the session never moves', async () => {
    const cookies = jar();
    const { member } = MINIMAL;
    const res = await post(
      '/v1/auth/sign-in/email',
      { email: member.email, password: member.password },
      cookies,
    );
    cookies.take(res.headers['set-cookie']);
    /** Whether the session signed in within each number of minutes. */
    const within = async (...minutes: number[]) => {
      const actor = await authenticate(
        { headers: { cookie: cookies.header() }, ip: '127.0.0.1' },
        t.app,
      );
      return minutes.map((m) => signedInWithin(t.app.ctx({ actor }), m));
    };
    expect(await within(1, 10)).toEqual([true, true]);
    await backdate(t, cookies, { ageHours: 11 / 60 });
    expect(await within(10, 12)).toEqual([false, true]);

    // Used after a day: "until sign-out" renews the session, and its sign-in time stays.
    await backdate(t, cookies, { ageHours: 30, expiresInDays: 100 });
    const renewed = await get('/v1/me', cookies);
    expect(String(renewed.headers['set-cookie'])).toContain('session_token');
    cookies.take(renewed.headers['set-cookie']);
    expect(await within(10, 29 * 60, 31 * 60)).toEqual([false, false, true]);

    // Only a real session counts: an actor made in code, a preview or an added kind's
    // credential (a device's grant) never does.
    const made = t.app.ctx({ actor: { kind: 'member', id: member.id, accountIds: [] } });
    expect(signedInWithin(made, 10)).toBe(false);
    expect(signedInWithin(t.app.ctx({ actor: null }), 10)).toBe(false);
    for (const header of ['x-ape-preview', 'x-ape-device']) {
      const headers = { cookie: cookies.header(), [header]: 'anything' };
      expect(await authenticate({ headers }, t.app)).toBeNull();
    }
  });

  it('carries their own primary account first, and single rights only apart', async () => {
    const { member, account } = MINIMAL;
    const cookies = jar();
    cookies.take(
      (
        await post(
          '/v1/auth/sign-in/email',
          { email: member.email, password: member.password },
          cookies,
        )
      ).headers['set-cookie'],
    );
    const [earlier, invited] = [uuidv7(), uuidv7()];
    const em = t.app.orm.em.fork();
    for (const id of [earlier, invited])
      em.create(Account, { id, displayId: `A-${id}`, kind: 'default' });
    // Joined before their own account, and written after it: neither order puts it first.
    em.create(AccountMember, { accountId: earlier, userId: member.id, role: 'viewer' });
    em.create(AccountMember, { accountId: invited, userId: member.id, role: '' });
    await em.flush();
    await em.nativeUpdate(AccountMember, { accountId: earlier }, { createdAt: new Date(0) });
    const own = { accountId: account.id, userId: member.id };
    await em.nativeDelete(AccountMember, own);
    em.create(AccountMember, { ...own, role: 'owner', isPrimary: true });
    await em.flush();
    try {
      const actor = await authenticate(
        { headers: { cookie: cookies.header() }, ip: '127.0.0.1' },
        t.app,
      );
      expect(actor).toMatchObject({
        accountIds: [account.id, earlier],
        rightsOnlyAccountIds: [invited],
      });
    } finally {
      await em.nativeDelete(AccountMember, { accountId: { $in: [earlier, invited] } });
      await em.nativeDelete(Account, { id: { $in: [earlier, invited] } });
    }
  });

  it('gives a changed name and language to the sign-in already in use', async () => {
    const { member } = MINIMAL;
    const cookies = jar();
    const res = await post(
      '/v1/auth/sign-in/email',
      { email: member.email, password: member.password },
      cookies,
    );
    cookies.take(res.headers['set-cookie']);
    const patchMe = (payload: object) =>
      t.server.inject({
        method: 'PATCH',
        url: '/v1/me',
        payload,
        headers: { ...origin, cookie: cookies.header() },
      });
    expect((await patchMe({ name: 'Mia Rivera', locale: 'es' })).statusCode).toBe(200);

    // The same sign-in, not a new one: the server now answers in Spanish ...
    expect((await get('/v1/me', cookies)).json().user).toMatchObject({
      name: 'Mia Rivera',
      locale: 'es',
    });
    const spanish = t.app.i18n.forLocale('es')('core.errors.validationFailed');
    expect(spanish).not.toBe(t.app.i18n.forLocale('en')('core.errors.validationFailed'));
    expect((await patchMe({ name: '' })).json().message).toBe(spanish);
    // ... and the sign-in library's own copy of the person has both changes.
    const session = (await get('/v1/auth/get-session', cookies)).json();
    expect(session.user).toMatchObject({ name: 'Mia Rivera', locale: 'es' });

    expect((await patchMe({ name: member.name, locale: 'en' })).statusCode).toBe(200);
  });

  it('keeps members signed in until they sign out, renewing the cookie; operators get 12 hours', async () => {
    const cookies = jar();
    cookies.take(
      (
        await post(
          '/v1/auth/sign-in/email',
          { email: MINIMAL.member.email, password: MINIMAL.member.password },
          cookies,
        )
      ).headers['set-cookie'],
    );
    await backdate(t, cookies, { ageHours: 300 * 24, expiresInDays: 100 });
    const me = await get('/v1/me', cookies);
    expect(me.statusCode).toBe(200);
    expect(String(me.headers['set-cookie'])).toContain('session_token');

    // The same person made an operator: the default 12 hours applies.
    const em = t.app.orm.em.fork();
    em.create(Operator, { userId: MINIMAL.member.id, roles: ['owner'], status: 'active' });
    await em.flush();
    expect((await get('/v1/me', cookies)).statusCode).toBe(401);
  });
});

describe('identity: sign-in settings', () => {
  let t: TestApp;
  const origin = { origin: 'http://localhost:4301' };

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit],
      product: {
        signIn: {
          methods: ['password', 'email-code'],
          sessions: { members: { days: 30 }, operators: 'until-sign-out' },
        },
      },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const post = (url: string, payload: object, cookies = jar()) =>
    t.server.inject({
      method: 'POST',
      url,
      payload,
      headers: { ...origin, cookie: cookies.header() },
    });
  const get = (url: string, cookies: Jar) =>
    t.server.inject({ url, headers: { ...origin, cookie: cookies.header() } });
  /** Ask for a sign-in code and read it from its email, which goes out after the answer. */
  async function askSignInCode(email: string): Promise<string> {
    const sent = () => t.app.outbox.filter((m) => m.to === email);
    const before = sent().length;
    const res = await post('/v1/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
    expect(res.statusCode).toBe(200);
    await vi.waitFor(() => expect(sent()).toHaveLength(before + 1), { timeout: 10_000 });
    return sent().at(-1)?.subject.slice(0, 6) ?? '';
  }
  const signIn = async (p: { email: string; password: string }) => {
    const cookies = jar();
    cookies.take((await post('/v1/auth/sign-in/email', p, cookies)).headers['set-cookie']);
    return cookies;
  };

  it('keeps working when the database ends its idle connections (a restart)', async () => {
    await signIn(MINIMAL.member); // the sign-in library's pool now holds an idle connection
    await t.app.orm.em
      .fork()
      .getConnection()
      .execute(
        'select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()',
      );
    await new Promise((resolve) => setTimeout(resolve, 200)); // pg reports the ended connections
    const cookies = await signIn(MINIMAL.member);
    expect((await get('/v1/me', cookies)).json().user.email).toBe(MINIMAL.member.email);
  });

  it('signs a member in with an emailed code, and never signs anyone up by code', async () => {
    const email = MINIMAL.member.email;
    const otp = await askSignInCode(email);
    const cookies = jar();
    const res = await post('/v1/auth/sign-in/email-otp', { email, otp }, cookies);
    expect(res.statusCode).toBe(200);
    cookies.take(res.headers['set-cookie']);
    expect((await get('/v1/me', cookies)).json().user.email).toBe(email);

    const stranger = 'stranger@example.test';
    await post('/v1/auth/email-otp/send-verification-otp', { email: stranger, type: 'sign-in' });
    expect(t.app.outbox.some((m) => m.to === stranger)).toBe(false);
    const attempt = await post('/v1/auth/sign-in/email-otp', { email: stranger, otp: '123456' });
    expect(attempt.statusCode).toBe(400);
    const users = await t.app.orm.em
      .fork()
      .execute('select 1 from users where email = ?', [stranger]);
    expect(users).toHaveLength(0);
  });

  it('keeps operators on their password and authenticator app', async () => {
    const email = MINIMAL.owner.email;
    const otp = await askSignInCode(email);
    const res = await post('/v1/auth/sign-in/email-otp', { email, otp });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('USE_PASSWORD');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('ends each session at the length set for its kind', async () => {
    const member = await signIn(MINIMAL.member);
    await backdate(t, member, { ageHours: 29 * 24 });
    expect((await get('/v1/me', member)).statusCode).toBe(200);
    await backdate(t, member, { ageHours: 31 * 24 });
    expect((await get('/v1/me', member)).statusCode).toBe(401);

    const owner = await signIn(MINIMAL.owner);
    await backdate(t, owner, { ageHours: 200 * 24 });
    expect((await get('/v1/me', owner)).json().operator.roles).toEqual(['owner']);
  });
});
