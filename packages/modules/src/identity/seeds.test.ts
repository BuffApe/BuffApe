import { createHash } from 'node:crypto';
import { defineProduct } from '@buffcore/config';
import { type EntityManager, runSeeds, uuidv7 } from '@buffcore/db';
import { type App, fakeHttp } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomCode } from '../shared/display-id.ts';
import { TURNSTILE_VERIFY_URL } from './bot-check.ts';
import { AuthAccount, AuthSession } from './entities.ts';
import {
  Account,
  AccountMember,
  closeAuth,
  identityModule,
  onMembershipChanged,
  onSignup,
  type SeedMember,
  type SeedPerson,
  seedAccount,
  seedMember,
  seedPerson,
  User,
} from './index.ts';
import { PWNED_RANGE_URL } from './leaked-passwords.ts';
import { listRights, saveRole } from './rights-edit.ts';
import { jar } from './testing.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const PASSWORD = 'sample-winter-password';
const prefix = createHash('sha1').update(PASSWORD).digest('hex').slice(0, 5).toUpperCase();
const http = fakeHttp({
  [`POST ${TURNSTILE_VERIFY_URL}`]: { body: { success: true } },
  [`GET ${PWNED_RANGE_URL}${prefix}`]: { body: '' },
});
const signedUp = vi.fn(async () => {});
const membershipChanged = vi.fn(async () => {});
const sentMail = vi.fn(async (app: App) => (app.env.APE_ENV === 'test' ? null : 'fixture-mail'));

function person(name: string, locale: string, password?: string): SeedPerson {
  const id = uuidv7();
  return {
    id,
    name,
    email: `${id}@example.test`,
    locale,
    ...(password === undefined ? {} : { password }),
  };
}

describe('identity seed helpers', () => {
  let t: TestApp;
  const em = () => t.app.orm.em.fork();
  const seed = (write: (tx: EntityManager, app: App) => Promise<void>, app = t.app) =>
    runSeeds(em(), 'team', [{ module: 'test_team', seeds: { team: write } }], app);

  beforeAll(async () => {
    t = await createTestApp({
      env: { TURNSTILE_SITE_KEY: 'test-site-key', TURNSTILE_SECRET_KEY: 'test-secret-key' },
      http,
      modules: [
        identityModule({
          accountKind: 'workspace',
          displayPrefix: 'WS',
          accountRoles: { viewer: ['identity.list_rights'], editor: [] },
        }),
        {
          key: 'seed_observer',
          description: 'Observe sign-up and membership changes.',
          hooks: { 'server.sendMail': sentMail },
          contributes: [onSignup.add(signedUp), onMembershipChanged.add(membershipChanged)],
        },
      ],
    });
  });
  beforeEach(() => {
    http.calls.length = 0;
    t.app.outbox.length = 0;
    signedUp.mockClear();
    membershipChanged.mockClear();
    sentMail.mockClear();
  });
  afterAll(async () => {
    if (!t) return;
    await closeAuth(t.app);
    await t.close();
  });

  function post(url: string, payload: object, cookies = jar()) {
    return t.server.inject({
      method: 'POST',
      url,
      payload,
      headers: { origin: t.app.env.APE_APP_URL, cookie: cookies.header() },
    });
  }

  async function seedTeam(displayCode = randomCode(6), app = t.app) {
    const owner = person('Robin Lee', 'es', PASSWORD);
    const teammate = person('Dani Sol', 'en');
    const account = { id: uuidv7(), displayCode, ownerId: owner.id };
    const member = { accountId: account.id, userId: teammate.id, role: 'viewer' };
    await seed(async (tx, seedApp) => {
      await seedPerson(tx, seedApp, owner);
      await seedPerson(tx, seedApp, teammate);
      await seedAccount(tx, seedApp, account);
      await seedMember(tx, seedApp, member);
    }, app);
    return { owner, teammate, account, member };
  }

  function expectNoDelivery() {
    expect(http.calls).toEqual([]);
    expect(sentMail).not.toHaveBeenCalled();
    expect(t.app.outbox).toEqual([]);
    expect(signedUp).not.toHaveBeenCalled();
    expect(membershipChanged).not.toHaveBeenCalled();
  }

  it.each(['person', 'account', 'member'] as const)(
    'refuses to seed a %s in production before any write or delivery',
    async (kind) => {
      const production: App = { ...t.app, env: { ...t.app.env, APE_ENV: 'production' } };
      const owner = person('Riley Chen', 'es', PASSWORD);
      const teammate = person('Ari Lane', 'en');
      const another = person('Casey Park', 'en', PASSWORD);
      const existing = { id: uuidv7(), displayCode: 'EXST42', ownerId: owner.id };
      const fresh = { id: uuidv7(), displayCode: 'FRESH2', ownerId: owner.id };
      await seed(async (tx, app) => {
        await seedPerson(tx, app, owner);
        await seedPerson(tx, app, teammate);
        if (kind === 'member') await seedAccount(tx, app, existing);
      });
      const calls = {
        person: () => seedPerson(em(), production, another),
        account: () => seedAccount(em(), production, fresh),
        member: () =>
          seedMember(em(), production, {
            accountId: existing.id,
            userId: teammate.id,
            role: 'viewer',
          }),
      };
      await expect(calls[kind]()).rejects.toThrow('Seeds never run in production');
      expect(await em().count(User, { id: another.id })).toBe(0);
      expect(await em().count(AuthAccount, { userId: another.id })).toBe(0);
      expect(await em().count(Account, { id: fresh.id })).toBe(0);
      expect(await em().count(AccountMember, { userId: teammate.id })).toBe(0);
      expectNoDelivery();
    },
  );

  it('keeps existing people, credentials, accounts and memberships on a second seed', async () => {
    const { owner, teammate, account, member } = await seedTeam();
    const snapshot = () =>
      Promise.all([
        em().find(User, { id: { $in: [owner.id, teammate.id] } }, { orderBy: { id: 'asc' } }),
        em().find(AuthAccount, { userId: { $in: [owner.id, teammate.id] } }),
        em().find(Account, { id: account.id }),
        em().find(AccountMember, { accountId: account.id }, { orderBy: { userId: 'asc' } }),
      ]);
    const first = await snapshot();
    await seed(async (tx, app) => {
      await seedPerson(tx, app, {
        ...owner,
        name: 'Renamed Person',
        email: 'changed@example.test',
        locale: 'en',
        password: 'another-sample-password',
      });
      await seedPerson(tx, app, { ...teammate, password: PASSWORD });
      await seedAccount(tx, app, { ...account, displayCode: 'RENAME', ownerId: teammate.id });
      await seedMember(tx, app, { ...member, role: 'editor' });
    });
    expect(await snapshot()).toEqual(first);
    expectNoDelivery();
  });

  it('enables password sign-in only for a seeded person with the supplied password', async () => {
    const owner = person('Ira Kim', 'es', PASSWORD);
    const teammate = person('Jamie Lin', 'en');
    await seed(async (tx, app) => {
      await seedPerson(tx, app, { ...owner, email: owner.email.toUpperCase() });
      await seedPerson(tx, app, teammate);
    });
    for (const input of [owner, teammate]) {
      expect(await em().findOneOrFail(User, { id: input.id })).toMatchObject({
        email: input.email,
        emailVerified: true,
        locale: input.locale,
        signInMethod: 'seed',
      });
    }
    expect(await em().count(AuthAccount, { userId: teammate.id })).toBe(0);
    const denied = [
      { email: teammate.email, password: '' },
      { email: teammate.email, password: PASSWORD },
      { email: owner.email, password: 'wrong-sample-password' },
    ];
    for (const input of denied) {
      const response = await post('/v1/auth/sign-in/email', input);
      expect(response.statusCode, response.body).toBe(401);
      expect(response.json().code).toBe('INVALID_EMAIL_OR_PASSWORD');
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    expect(await em().count(AuthSession, { userId: { $in: [owner.id, teammate.id] } })).toBe(0);
    const response = await post('/v1/auth/sign-in/email', {
      email: owner.email,
      password: PASSWORD,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().user.id).toBe(owner.id);
    expect(await em().count(AuthSession, { userId: owner.id })).toBe(1);
    expectNoDelivery();
  });

  it.each([
    { case: 'empty', password: '' },
    { case: 'too short', password: 'short' },
    { case: 'too long', password: 'x'.repeat(129) },
  ])(
    'refuses a supplied password that is $case before creating the person',
    async ({ password }) => {
      const input = person('Terry Lane', 'en', password);
      await expect(seed((tx, app) => seedPerson(tx, app, input))).rejects.toMatchObject({
        code: 'validation_failed',
      });
      expect(await em().count(User, { id: input.id })).toBe(0);
      expect(await em().count(AuthAccount, { userId: input.id })).toBe(0);
      expectNoDelivery();
    },
  );

  it('rejects an invalid email before creating the person or credential', async () => {
    const input = { ...person('Sam Lane', 'en', PASSWORD), email: 'not-an-email' };
    await expect(seedPerson(em(), t.app, input)).rejects.toMatchObject({
      code: 'validation_failed',
    });
    expect(await em().count(User, { id: input.id })).toBe(0);
    expect(await em().count(AuthAccount, { userId: input.id })).toBe(0);
    expectNoDelivery();
  });

  it('lets two concurrent seeds create exactly one person and one credential', async () => {
    const input = person('Taylor Lane', 'en', PASSWORD);
    await Promise.all([seedPerson(em(), t.app, input), seedPerson(em(), t.app, input)]);
    expect(await em().count(User, { id: input.id })).toBe(1);
    expect(await em().count(AuthAccount, { userId: input.id })).toBe(1);
    expectNoDelivery();
  });

  it('refuses to seed a different person ID with an existing email', async () => {
    const input = person('Ari Lane', 'en', PASSWORD);
    await seedPerson(em(), t.app, input);
    const id = uuidv7();
    await expect(seedPerson(em(), t.app, { ...input, id })).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(await em().count(User, { id })).toBe(0);
    expect(await em().count(AuthAccount, { userId: id })).toBe(0);
    expectNoDelivery();
  });

  it('leaves an existing primary membership in place when another account is seeded', async () => {
    const { account } = await seedTeam();
    const second = { ...account, id: uuidv7(), displayCode: randomCode(6) };
    await expect(seed((tx, app) => seedAccount(tx, app, second))).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(await em().count(Account, { id: second.id })).toBe(0);
    expect(
      await em().find(AccountMember, { userId: account.ownerId, isPrimary: true }),
    ).toMatchObject([{ accountId: account.id, role: 'owner' }]);
    expectNoDelivery();
  });

  it('holds the owner lock until the account seed commits', async () => {
    const owner = person('Taylor Park', 'en');
    await seed((tx, app) => seedPerson(tx, app, owner));
    await seed(async (tx, app) => {
      await seedAccount(tx, app, { id: uuidv7(), displayCode: randomCode(6), ownerId: owner.id });
      await expect(
        em().execute('select id from users where id = ? for update nowait', [owner.id]),
      ).rejects.toMatchObject({ code: '55P03' });
    });
  });

  it.each(['', 'SHORT', 'TEAM424', 'team42', 'TEAM01', 'TEAM-2'])(
    'refuses an account display code of %j before any write',
    async (displayCode) => {
      const owner = person('Sam Winter', 'en');
      await seed((tx, app) => seedPerson(tx, app, owner));
      const account = { id: uuidv7(), displayCode, ownerId: owner.id };
      await expect(seed((tx, app) => seedAccount(tx, app, account))).rejects.toMatchObject({
        code: 'validation_failed',
      });
      expect(await em().count(Account, { id: account.id })).toBe(0);
      expect(await em().count(AccountMember, { userId: owner.id })).toBe(0);
      expectNoDelivery();
    },
  );

  async function signUp(name: string, locale: string) {
    const input = person(name, locale, PASSWORD);
    const response = await post('/v1/sign-up', { ...input, check: 'human', signInMethod: 'seed' });
    expect(response.statusCode, response.body).toBe(200);
    const user = await em().findOneOrFail(User, { email: input.email });
    expect(user.signInMethod).toBeNull();
    const code = await vi.waitFor(
      () => {
        const mail = t.app.outbox.find(
          (m) => m.to === user.email && m.template === 'emails.signInCode',
        );
        const otp = mail?.text.match(/\b\d{6}\b/)?.[0];
        if (!otp) throw new Error('Waiting for the verification code in the fake outbox');
        return otp;
      },
      { timeout: 10_000 },
    );
    const verified = await post('/v1/auth/email-otp/verify-email', {
      email: user.email,
      otp: code,
    });
    expect(verified.statusCode, verified.body).toBe(200);
    const session = await post('/v1/auth/sign-in/email', { email: user.email, password: PASSWORD });
    expect(session.statusCode, session.body).toBe(200);
    const cookies = jar();
    cookies.take(session.headers['set-cookie']);
    return { user, cookies };
  }

  it('matches real sign-up and invitation acceptance for account roles and memberships', async () => {
    const staging: App = { ...t.app, env: { ...t.app.env, APE_ENV: 'staging' } };
    const seeded = await seedTeam('TEAM42', staging);
    expectNoDelivery();
    const owner = await signUp('Sage Moss', 'es');
    const teammate = await signUp('Avery Tran', 'en');
    const home = await em().findOneOrFail(AccountMember, {
      userId: owner.user.id,
      isPrimary: true,
    });
    const sent = await post(
      `/v1/accounts/${home.accountId}/invites`,
      {
        role: 'viewer',
        email: teammate.user.email,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      owner.cookies,
    );
    expect(sent.statusCode, sent.body).toBe(200);
    const mail = t.app.outbox.find(
      (m) => m.to === teammate.user.email && m.template === 'emails.accountInvite',
    );
    const token = mail?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
    expect(token).toBeDefined();
    const accepted = await post('/v1/account-invites/accept', { token }, teammate.cookies);
    expect(accepted.statusCode, accepted.body).toBe(200);

    const account = await em().findOneOrFail(Account, { id: seeded.account.id });
    const live = await em().findOneOrFail(Account, { id: home.accountId });
    expect(account.displayId).toBe('WS-TEAM42');
    expect(live.displayId).toMatch(/^WS-[A-Z2-9]{6}$/);
    expect(account).toMatchObject({ kind: 'workspace', defaultLocale: 'es', roles: {} });
    expect(account).toMatchObject({
      kind: live.kind,
      defaultLocale: live.defaultLocale,
      roles: live.roles,
    });

    const view = async (accountId: string, userId: string) => {
      const { role, isPrimary, rights } = await em().findOneOrFail(AccountMember, {
        accountId,
        userId,
      });
      return { role, isPrimary, rights };
    };
    const seededOwner = await view(account.id, seeded.owner.id);
    const seededMember = await view(account.id, seeded.teammate.id);
    expect(seededOwner).toEqual({ role: 'owner', isPrimary: true, rights: [] });
    expect(seededMember).toEqual({ role: 'viewer', isPrimary: false, rights: [] });
    expect(seededOwner).toEqual(await view(live.id, owner.user.id));
    expect(seededMember).toEqual(await view(live.id, teammate.user.id));
    const seededRoles = (await listRights(t.app.ctx(), account.id)).roles;
    expect(seededRoles).toEqual((await listRights(t.app.ctx(), live.id)).roles);
    expect(seededRoles).toContainEqual({
      key: 'viewer',
      actions: ['identity.list_rights'],
      preset: true,
      edited: false,
    });
    expect(signedUp).toHaveBeenCalledTimes(2);
    expect(membershipChanged).toHaveBeenCalledTimes(2);
    expect(sentMail).toHaveBeenCalledTimes(3);
    expect(http.calls.map(({ url }) => url)).toEqual([
      TURNSTILE_VERIFY_URL,
      `${PWNED_RANGE_URL}${prefix}`,
      TURNSTILE_VERIFY_URL,
      `${PWNED_RANGE_URL}${prefix}`,
    ]);
  });

  it('refuses unknown, inherited, and account-only roles for new members', async () => {
    const { account } = await seedTeam();
    const applicant = person('Kai Dawn', 'en');
    await seed((tx, app) => seedPerson(tx, app, applicant));
    await saveRole(t.app.ctx(), account.id, 'account_only', []);
    const member = { accountId: account.id, userId: applicant.id };
    for (const role of ['missing', 'constructor', 'account_only', 'owner']) {
      await expect(
        seed((tx, app) => seedMember(tx, app, { ...member, role })),
      ).rejects.toMatchObject({
        code: 'validation_failed',
      });
    }
    expect(await em().count(AccountMember, member)).toBe(0);
    expectNoDelivery();
  });

  it('requires existing people and a live account before adding a membership', async () => {
    const { account, member } = await seedTeam();
    const fresh = { id: uuidv7(), ownerId: uuidv7(), displayCode: 'GNEW42' };
    const attempt = (input: SeedMember) => seed((tx, app) => seedMember(tx, app, input));
    await expect(seed((tx, app) => seedAccount(tx, app, fresh))).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(attempt({ ...member, userId: uuidv7() })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(attempt({ ...member, accountId: uuidv7() })).rejects.toMatchObject({
      code: 'not_found',
    });
    await em().nativeUpdate(Account, { id: account.id }, { deletedAt: new Date() });
    await expect(attempt(member)).rejects.toMatchObject({ code: 'not_found' });
    expect(await em().count(Account, { id: fresh.id })).toBe(0);
    expectNoDelivery();
  });

  it('reserves seed as a provenance marker in product sign-in settings', () => {
    expect(() =>
      // @ts-expect-error Attempts to configure the internal method must fail at runtime too.
      defineProduct({ ...t.app.product, signIn: { methods: ['password', 'seed'] } }),
    ).toThrow('unknown sign-in method "seed"');
  });
});
