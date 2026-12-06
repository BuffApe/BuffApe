// Sign in with GitHub, an outside provider, against a made-up GitHub (test/fake-github.ts): who can
// sign in, link, unlink and get a token, and that a token is never sent, logged or exported.
import { createHash, randomBytes } from 'node:crypto';
import { runSeeds } from '@buffcore/db';
import type { Actor, Ctx, PrivacyExport } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuditLog } from '../../audit/entities.ts';
import audit from '../../audit/manifest.ts';
import ops from '../../ops/manifest.ts';
import { closeAuth, getAuth } from '../auth.ts';
import { AuthAccount } from '../entities.ts';
import identity from '../manifest.ts';
import { identityPrivacy } from '../privacy.ts';
import { MINIMAL } from '../seeds.ts';
import { fakeGitHub, GH, type GitHubPerson } from '../test/fake-github.ts';
import { jar } from '../testing.ts';
import { github as githubDef } from './github.ts';
import { LOCK_MS, outsideToken, refreshLockKey } from './tokens.ts';

const WEB = 'http://localhost:4302';
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['support'] });
const memberActor: Actor = {
  kind: 'member',
  id: MINIMAL.member.id,
  accountIds: [MINIMAL.account.id],
};
const KAI: GitHubPerson = { id: 1001, login: 'kai', email: 'kai.gh@example.test' };
const MEMBER_GH: GitHubPerson = { id: 1002, login: 'member-gh', email: 'other@example.test' };
const SAME_EMAIL: GitHubPerson = { id: 1003, login: 'same', email: MINIMAL.member.email };

describe('sign in with GitHub', () => {
  const github = fakeGitHub();
  let t: TestApp;
  const logged: string[] = [];
  const answers: string[] = [];

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit, ops],
      http: github.http,
      product: { signIn: { methods: ['password', 'email-code', 'github'] } },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    const log = t.app.log as unknown as Record<string, (...args: unknown[]) => void>;
    for (const level of ['info', 'warn', 'error']) {
      const write = log[level]?.bind(log);
      log[level] = (...args: unknown[]) => {
        logged.push(JSON.stringify(args));
        write?.(...args);
      };
    }
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  type Res = {
    statusCode: number;
    headers: Record<string, string | string[] | undefined>;
    body: string;
    // biome-ignore lint/suspicious/noExplicitAny: the answers' bodies, read loosely
    json(): any;
  };
  const inject = async (opts: Record<string, unknown>): Promise<Res> => {
    const res = (await t.server.inject(opts as never)) as unknown as Res;
    answers.push(JSON.stringify({ h: res.headers, b: res.body }));
    return res;
  };
  const admin = (method: 'POST' | 'PATCH', url: string, body?: object) =>
    inject({ method, url: `/v1/admin/services/${url}`, headers: owner, ...(body ? { body } : {}) });
  const back = (state: string, code: string, cookies: ReturnType<typeof jar>) =>
    inject({
      url: `/v1/auth/callback/github?code=${code}&state=${state}`,
      headers: { cookie: cookies.header() },
    });
  /** Start a sign-in; GitHub sends `person` back with a code bound to `verifier`'s challenge. */
  async function signIn(person: GitHubPerson, opts: { verifier?: string; client?: string } = {}) {
    const cookies = jar();
    const started = await inject({ url: `/v1/sign-in/github/start?to=${encodeURIComponent(WEB)}` });
    expect(started.statusCode).toBe(302);
    cookies.take(started.headers['set-cookie']);
    const at = new URL(String(started.headers.location));
    const state = at.searchParams.get('state') ?? '';
    const challenge = opts.verifier
      ? createHash('sha256').update(opts.verifier).digest('base64url')
      : (at.searchParams.get('code_challenge') ?? '');
    const code = randomBytes(8).toString('hex');
    github.issue(code, challenge, person, opts.client);
    const res = await back(state, code, cookies);
    cookies.take(res.headers['set-cookie']);
    return { res, cookies, state, code, location: String(res.headers.location), at };
  }
  const me = (cookies: ReturnType<typeof jar>) =>
    inject({ url: '/v1/me', headers: { cookie: cookies.header() } });
  const accountsOf = (userId: string) =>
    t.app.orm.em.fork().find(AuthAccount, { userId, providerId: 'github' });
  async function passwordSession() {
    const cookies = jar();
    const res = await inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      payload: { email: MINIMAL.member.email, password: MINIMAL.member.password },
      headers: { origin: WEB },
    });
    expect(res.statusCode).toBe(200);
    cookies.take(res.headers['set-cookie']);
    return cookies;
  }
  /** The signed-in member links `person`: the link's answer, then the callback's. */
  async function link(
    cookies: ReturnType<typeof jar>,
    person: GitHubPerson,
    headers: Record<string, string> = {},
  ) {
    const asked = await inject({
      method: 'POST',
      url: '/v1/auth/link-social',
      payload: { provider: 'github', callbackURL: WEB },
      headers: { cookie: cookies.header(), origin: WEB, ...headers },
    });
    if (asked.statusCode !== 200) return { asked, location: '' };
    cookies.take(asked.headers['set-cookie']);
    const at = new URL(asked.json().url);
    const code = randomBytes(8).toString('hex');
    github.issue(code, at.searchParams.get('code_challenge') ?? '', person);
    const res = await back(at.searchParams.get('state') ?? '', code, cookies);
    return { asked, location: String(res.headers.location) };
  }
  const ctxOf = (actor: Actor): Ctx => t.app.ctx({ actor });
  /** A fresh session made directly, presented as a bearer token. */
  async function bearerFor(userId: string) {
    const auth = await getAuth(t.app).$context;
    const session = await auth.internalAdapter.createSession(userId);
    return { authorization: `Bearer ${session.token}` };
  }
  /** A person who signs in by emailed code only: no sign-in rows at all. */
  async function codeOnlyPerson(email: string) {
    const auth = await getAuth(t.app).$context;
    return (
      await auth.internalAdapter.createUser({ email, name: 'Code', emailVerified: true }, {
        method: 'email',
      } as never)
    ).id;
  }
  const sql = (query: string, params: unknown[]) => t.app.orm.em.fork().execute(query, params);

  it('is offered once listed and turned on, and its settings test reaches no one', async () => {
    expect((await inject({ url: '/v1/sign-in/options' })).json().outside).toEqual([]);
    expect((await admin('PATCH', 'github', { fields: { ...GH, scopes: 'repo' } })).statusCode).toBe(
      200,
    );
    expect((await admin('POST', 'github/test')).json().lastTest).toMatchObject({ ok: true });
    expect((await admin('POST', 'github/on')).statusCode).toBe(200);
    expect((await inject({ url: '/v1/sign-in/options' })).json()).toMatchObject({
      providers: [],
      outside: ['github'],
    });
  });

  let kaiId = '';
  it('signs a new person up with a session on first sign-in, and finds them the next time', async () => {
    const first = await signIn(KAI);
    expect(first.at.origin + first.at.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(first.at.searchParams.get('code_challenge_method')).toBe('S256');
    expect(first.at.searchParams.get('scope')).toBe('read:user user:email repo');
    expect(first.location).toBe(WEB);
    const kai = (await me(first.cookies)).json().user;
    expect(kai.email).toBe(KAI.email);
    kaiId = kai.id;
    const again = await signIn(KAI);
    expect((await me(again.cookies)).json().user.id).toBe(kaiId);
    const [row] = await accountsOf(kaiId);
    expect(row?.accountId).toBe('1001');
    // Sealed at rest.
    expect(row?.accessToken).toMatch(/^v1\./);
    expect(row?.accessToken).not.toContain('gho_');
  });

  it('refuses a forged or reused state, a wrong verifier and a code for another client', async () => {
    const forged = await back('forged-state', 'any', jar());
    expect(String(forged.headers.location)).toContain('error=');
    expect(forged.headers['set-cookie'] ?? '').not.toContain('session_token');

    const used = await signIn(KAI);
    const reused = await back(used.state, used.code, used.cookies);
    expect(String(reused.headers.location)).toContain('error=');

    const wrong = await signIn(KAI, { verifier: 'a-verifier-the-server-never-made-0000000000' });
    expect(wrong.location).toContain('error=invalid_code');
    expect((await me(wrong.cookies)).statusCode).toBe(401);

    const other = await signIn(KAI, { client: 'another-client' });
    expect(other.location).toContain('error=invalid_code');
  });

  it('never links an existing person by a matching email alone', async () => {
    const res = await signIn(SAME_EMAIL);
    expect(res.location).toContain('error=');
    expect((await me(res.cookies)).statusCode).toBe(401);
    expect(await accountsOf(MINIMAL.member.id)).toHaveLength(0);
  });

  it('links only from a fresh sign-in, and never an identity linked to someone else', async () => {
    const cookies = await passwordSession();
    const later = Date.now() + 11 * 60_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(later);
    const stale = await link(cookies, MEMBER_GH);
    now.mockRestore();
    expect(stale.asked.statusCode).toBe(403);
    expect(stale.asked.json().code).toBe('SIGN_IN_AGAIN');

    const taken = await link(cookies, KAI);
    expect(taken.location).toContain('error=account_already_linked_to_different_user');
    expect((await accountsOf(kaiId)).length).toBe(1);

    const linked = await link(cookies, MEMBER_GH);
    expect(linked.location).toBe(WEB);
    expect((await accountsOf(MINIMAL.member.id))[0]?.accountId).toBe('1002');
  });

  it('gives server code the token only for the person who connected, audited without it', async () => {
    const token = await outsideToken(ctxOf(memberActor), 'github');
    expect(token).toMatch(/^gho_madeup/);
    await expect(
      outsideToken(ctxOf({ ...memberActor, id: MINIMAL.owner.id }), 'github'),
    ).rejects.toMatchObject({
      code: 'outside_not_connected',
    });
    await expect(
      outsideToken(ctxOf({ ...memberActor, via: 'api-key' } as Actor), 'github'),
    ).rejects.toMatchObject({ code: 'outside_not_connected' });
    await expect(outsideToken(ctxOf(memberActor), 'gitlab')).rejects.toMatchObject({
      code: 'outside_not_connected',
    });
    const rows = await t.app.orm.em.fork().find(AuditLog, { action: 'identity.outside_token' });
    expect(rows.map((r) => r.result)).toEqual(['ok', 'denied', 'denied', 'denied']);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('renews an expiring token with its refresh token', async () => {
    github.expire(true);
    const cookies = await passwordSession();
    await inject({
      method: 'DELETE',
      url: '/v1/me/identities/github',
      headers: actAs(memberActor),
    });
    expect((await link(cookies, MEMBER_GH)).location).toBe(WEB);
    const em = t.app.orm.em.fork();
    const row = await em.findOneOrFail(AuthAccount, {
      userId: MINIMAL.member.id,
      providerId: 'github',
    });
    expect(row.refreshToken).toMatch(/^v1\./);
    const before = await outsideToken(ctxOf(memberActor), 'github');
    row.accessTokenExpiresAt = new Date(Date.now() - 1000);
    await em.flush();
    const after = await outsideToken(ctxOf(memberActor), 'github');
    expect(after).not.toBe(before);
    expect(after).toMatch(/^gho_madeup/);
    github.expire(false);
  });

  it('lets the Owner list and unlink identities, and no one else', async () => {
    const url = `/v1/admin/users/${MINIMAL.member.id}/identities`;
    const listed = await inject({ url, headers: owner });
    expect(listed.json().items).toMatchObject([{ provider: 'github', subject: '1002' }]);
    expect((await inject({ url, headers: support })).statusCode).toBe(403);
    expect((await inject({ url, headers: actAs(memberActor) })).statusCode).toBe(403);
    const unlink = { method: 'DELETE' as const, url: `${url}/github` };
    expect((await inject({ ...unlink, headers: support })).statusCode).toBe(403);
    expect((await inject({ ...unlink, headers: actAs(memberActor) })).statusCode).toBe(403);
    const token = await outsideToken(ctxOf(memberActor), 'github');
    expect((await inject({ ...unlink, headers: owner })).statusCode).toBe(200);
    expect(github.revoked).toContain(token);
    expect(await accountsOf(MINIMAL.member.id)).toHaveLength(0);
    await expect(outsideToken(ctxOf(memberActor), 'github')).rejects.toMatchObject({
      code: 'outside_not_connected',
    });
  });

  it('lets a person disconnect, but not their only way in', async () => {
    const cookies = await passwordSession();
    expect((await link(cookies, MEMBER_GH)).location).toBe(WEB);
    const token = await outsideToken(ctxOf(memberActor), 'github');
    const self = { method: 'DELETE' as const, url: '/v1/me/identities/github' };
    expect((await inject({ ...self, headers: actAs(memberActor) })).statusCode).toBe(200);
    expect(github.revoked).toContain(token);
    await expect(outsideToken(ctxOf(memberActor), 'github')).rejects.toMatchObject({
      code: 'outside_not_connected',
    });
    // Kai has GitHub alone; an emailed code needs a confirmed address.
    await sql('update users set email_verified = false where id = ?', [kaiId]);
    // A Google row while Google is off is no way in either.
    await sql(
      `insert into auth_accounts (id, account_id, provider_id, user_id, created_at, updated_at)
       values (gen_random_uuid(), 'google-kai', 'google', ?, now(), now())`,
      [kaiId],
    );
    const kai = actAs({ kind: 'member', id: kaiId, accountIds: [] });
    const only = await inject({ ...self, headers: kai });
    expect(only.statusCode).toBe(409);
    expect(only.json().code).toBe('last_sign_in');
  });

  it('refuses staff a provider session or link, so two-step sign-in is never skipped', async () => {
    await sql('update users set two_factor_enabled = true, email_verified = true where id = ?', [
      MINIMAL.owner.id,
    ]);
    const OWNER_GH: GitHubPerson = { id: 1010, login: 'owner-gh', email: MINIMAL.owner.email };
    const implicit = await signIn(OWNER_GH);
    expect(implicit.location).toContain('error=');
    expect((await me(implicit.cookies)).statusCode).toBe(401);
    expect(await accountsOf(MINIMAL.owner.id)).toHaveLength(0);

    const asked = await link(
      jar(),
      { ...OWNER_GH, email: 'owner.gh@example.test' },
      await bearerFor(MINIMAL.owner.id),
    );
    expect(asked.asked.statusCode).toBe(403);
    expect(asked.asked.json().code).toBe('USE_PASSWORD');

    // A row linked before (or by hand) signs no operator in.
    await sql(
      `insert into auth_accounts (id, account_id, provider_id, user_id, created_at, updated_at)
       values (gen_random_uuid(), '1010', 'github', ?, now(), now())`,
      [MINIMAL.owner.id],
    );
    const linked = await signIn(OWNER_GH);
    expect(linked.location).toContain('error=USE_PASSWORD');
    expect((await me(linked.cookies)).statusCode).toBe(401);
    await sql("delete from auth_accounts where user_id = ? and provider_id = 'github'", [
      MINIMAL.owner.id,
    ]);
  });

  it('never joins a person who signs in by emailed code only, by their email', async () => {
    const email = 'code.only@example.test';
    const id = await codeOnlyPerson(email);
    const res = await signIn({ id: 1020, login: 'code-only', email });
    expect(res.location).toContain('error=');
    expect((await me(res.cookies)).statusCode).toBe(401);
    expect(await accountsOf(id)).toHaveLength(0);

    // They link it themselves, and may disconnect it: an emailed code still lets them in.
    const linked = await link(jar(), { id: 1020, login: 'code-only', email }, await bearerFor(id));
    expect(linked.location).toBe(WEB);
    const person = actAs({ kind: 'member', id, accountIds: [] });
    const off = await inject({
      method: 'DELETE',
      url: '/v1/me/identities/github',
      headers: person,
    });
    expect(off.statusCode).toBe(200);
  });

  it('links one identity per provider, and says so when GitHub has no confirmed email', async () => {
    const cookies = await passwordSession();
    expect((await link(cookies, MEMBER_GH)).location).toBe(WEB);
    const second = await link(cookies, { id: 1030, login: 'second', email: 'second@example.test' });
    expect(second.location).not.toBe(WEB);
    expect((await accountsOf(MINIMAL.member.id)).map((r) => r.accountId)).toEqual(['1002']);

    const none = await signIn({ id: 1031, login: 'no-email', email: null });
    expect(none.location).toContain('error=outside_email_unverified');
    expect(t.app.i18n.forLocale('es')('identity.errors.outsideEmailUnverified')).toContain(
      'correo',
    );
  });

  it('renews once for concurrent calls, and gives flows no token', async () => {
    github.expire(true);
    await inject({
      method: 'DELETE',
      url: '/v1/me/identities/github',
      headers: actAs(memberActor),
    });
    expect((await link(await passwordSession(), MEMBER_GH)).location).toBe(WEB);
    const em = t.app.orm.em.fork();
    const row = await em.findOneOrFail(AuthAccount, {
      userId: MINIMAL.member.id,
      providerId: 'github',
    });
    row.accessTokenExpiresAt = new Date(Date.now() - 1000);
    await em.flush();
    const refreshes = () =>
      github.http.calls.filter((c) => String(c.body).includes('grant_type=refresh_token')).length;
    const before = refreshes();
    const [a, b] = await Promise.all([
      outsideToken(ctxOf(memberActor), 'github'),
      outsideToken(ctxOf(memberActor), 'github'),
    ]);
    expect(a).toBe(b);
    expect(refreshes() - before).toBe(1);
    github.expire(false);

    const flow = { flowId: 'f', runId: 'r', activationId: 'a', name: 'n' };
    await expect(outsideToken({ ...ctxOf(memberActor), flow }, 'github')).rejects.toMatchObject({
      code: 'outside_not_connected',
    });
    const job = { name: 'j', key: 'k' };
    await expect(outsideToken({ ...ctxOf(memberActor), job }, 'github')).rejects.toMatchObject({
      code: 'outside_not_connected',
    });
  });

  it('holds the renewal lock past a slow refresh, and frees only its own', async () => {
    github.expire(true);
    await inject({
      method: 'DELETE',
      url: '/v1/me/identities/github',
      headers: actAs(memberActor),
    });
    expect((await link(await passwordSession(), MEMBER_GH)).location).toBe(WEB);
    const em = t.app.orm.em.fork();
    const row = await em.findOneOrFail(AuthAccount, {
      userId: MINIMAL.member.id,
      providerId: 'github',
    });
    row.accessTokenExpiresAt = new Date(Date.now() - 1000);
    await em.flush();
    const key = refreshLockKey(t.app, row.id);
    const refresh = githubDef.refresh?.bind(githubDef);
    let ttl = 0;
    let calls = 0;
    let steal = false;
    const slow = vi.spyOn(githubDef, 'refresh').mockImplementation(async (...args) => {
      calls += 1;
      ttl = await t.app.redis.pttl(key);
      await new Promise((resolve) => setTimeout(resolve, 300));
      // Another holder's lock (as if this one had expired) must survive this one's release.
      if (steal) await t.app.redis.set(key, 'someone-else', 'PX', 5_000);
      // biome-ignore lint/style/noNonNullAssertion: GitHub refreshes
      return refresh!(...args);
    });
    const [a, b] = await Promise.all([
      outsideToken(ctxOf(memberActor), 'github'),
      outsideToken(ctxOf(memberActor), 'github'),
    ]);
    expect(a).toBe(b);
    expect(calls).toBe(1);
    expect(ttl).toBeGreaterThan(20_000);
    expect(LOCK_MS).toBeGreaterThan(10_000);

    steal = true;
    await em.refresh(row);
    row.accessTokenExpiresAt = new Date(Date.now() - 1000);
    await em.flush();
    await outsideToken(ctxOf(memberActor), 'github');
    slow.mockRestore();
    github.expire(false);
    expect(calls).toBe(2);
    expect(await t.app.redis.get(key)).toBe('someone-else');
    await t.app.redis.del(key);
  });

  it('refuses every redirect on a call carrying a credential', () => {
    expect(github.http.calls.length).toBeGreaterThan(10);
    for (const call of github.http.calls) expect(call.redirect).toBe('error');
  });

  it('exports linked identities without tokens, and deletion removes them', async () => {
    const cookies = await passwordSession();
    expect((await link(cookies, MEMBER_GH)).location).toBe(WEB);
    const hook = <T>(index: number) => (identityPrivacy[index] as unknown as { answer: T }).answer;
    const exported = await hook<(ctx: Ctx, input: { accountId: string }) => Promise<PrivacyExport>>(
      0,
    )(t.app.ctx(), { accountId: MINIMAL.account.id });
    const json = (exported as { json: Record<string, unknown> }).json;
    expect(json['identity/outside-identities.json']).toMatchObject([
      { userId: MINIMAL.member.id, provider: 'github', subject: '1002' },
    ]);
    const text = JSON.stringify(exported);
    for (const issued of github.issued()) expect(text).not.toContain(issued);
    await t.app.orm.em
      .fork()
      .transactional((em) =>
        hook<(ctx: Ctx, input: { accountId: string; userIds: string[] }) => Promise<unknown>>(1)(
          { ...t.app.ctx(), em },
          { accountId: MINIMAL.account.id, userIds: [MINIMAL.member.id] },
        ),
      );
    expect(await accountsOf(MINIMAL.member.id)).toHaveLength(0);
  });

  it('never sends a token to a client, logs one or answers the library’s token routes', async () => {
    const token = await inject({ method: 'POST', url: '/v1/auth/get-access-token', payload: {} });
    expect(token.statusCode).toBe(404);
    const issued = github.issued();
    expect(issued.length).toBeGreaterThan(3);
    for (const value of issued) {
      for (const answer of answers) expect(answer).not.toContain(value);
      for (const line of logged) expect(line).not.toContain(value);
    }
  });

  it('ends a person’s sessions when they become staff, or staff again', async () => {
    const email = 'future.staff@example.test';
    const id = await codeOnlyPerson(email);
    const session = await bearerFor(id);
    expect((await inject({ url: '/v1/me', headers: session })).statusCode).toBe(200);
    const added = await inject({
      method: 'POST',
      url: '/v1/admin/operators',
      headers: owner,
      payload: { email, roles: ['owner'] },
    });
    expect(added.statusCode).toBe(200);
    expect((await inject({ url: '/v1/me', headers: session })).statusCode).toBe(401);

    const operator = `/v1/admin/operators/${id}`;
    const off = await inject({
      method: 'PATCH',
      url: operator,
      headers: owner,
      payload: { status: 'disabled' },
    });
    expect(off.statusCode).toBe(200);
    const meanwhile = await bearerFor(id);
    expect((await inject({ url: '/v1/me', headers: meanwhile })).statusCode).toBe(200);
    const on = await inject({
      method: 'PATCH',
      url: operator,
      headers: owner,
      payload: { status: 'active' },
    });
    expect(on.statusCode).toBe(200);
    expect((await inject({ url: '/v1/me', headers: meanwhile })).statusCode).toBe(401);
  });
});
