// OAuth 2.1 for MCP clients: a registered client and an operator with two-step sign-in run the
// authorization code flow with PKCE end to end, and the token acts as that operator through the
// machine door `mcp` (offered routes only, actions wait, the audit names the client). Made-up
// people and URLs only.
import { runSeeds } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { identityModule } from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import type { Jar } from '../identity/testing.ts';
import { connectModule } from './manifest.ts';
import { ADMIN, API, type Client, MCP, oauthFlow, pkce, REDIRECT } from './test/oauth-flow.ts';
import { ITEM, rules, shelf } from './test/shelf.ts';

const modules = [
  identityModule({ roles: ['support', 'content'] }),
  audit,
  connectModule(),
  shelf,
  rules,
];
const BOOK = '01928c6e-0000-7000-8000-00000000b00c';

describe('OAuth for MCP clients', () => {
  let t: TestApp;
  let flow: ReturnType<typeof oauthFlow>;
  let owner: Jar;
  let totpUri: string;
  let client: Client;
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const books = (token: string, headers: Record<string, string> = {}) =>
    t.server.inject({ url: '/v1/admin/books', headers: { ...bearer(token), ...headers } });
  const connected = async (cookies = owner) => {
    const result = await flow.connect(cookies, client);
    if (!result.tokens) throw new Error(`refused: ${result.refused?.payload}`);
    return result.tokens;
  };

  beforeAll(async () => {
    t = await createTestApp({ modules, product: { buffcore: '0.6.0', features: ['mcp-server'] } });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    flow = oauthFlow(t);
    ({ cookies: owner, totpUri } = await flow.owner());
    client = await flow.register(owner);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('runs PKCE end to end for a registered client and an operator with two-step sign-in', async () => {
    const { verifier, challenge } = pkce();
    const params = flow.request(client, challenge);

    // Signed out, the console's page signs the person in first; signed in, it asks them.
    const out = await flow.authorize(undefined, params);
    expect(out.statusCode).toBe(302);
    expect(String(out.headers.location)).toMatch(new RegExp(`^${ADMIN}/oauth/consent\\?`));
    const start = await flow.authorize(owner, params);
    const page = new URL(String(start.headers.location));
    expect(`${page.origin}${page.pathname}`).toBe(`${ADMIN}/oauth/consent`);
    expect(page.searchParams.get('client_id')).toBe(client.id);
    expect(page.searchParams.get('redirect_uri')).toBe(REDIRECT);
    expect(page.searchParams.get('sig')).toBeTruthy();

    const allowed = await flow.consent(owner, page.href);
    expect(allowed.statusCode).toBe(200);
    const back = new URL(allowed.json().url);
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT);
    expect(back.searchParams.get('state')).toBe('state-123');
    expect(back.searchParams.get('iss')).toBe(`${API}/v1/auth`);

    const res = await flow.token(client, {
      grant_type: 'authorization_code',
      code: flow.codeIn(back.href),
      code_verifier: verifier,
      redirect_uri: REDIRECT,
      resource: MCP,
    });
    expect(res.statusCode).toBe(200);
    const tokens = res.json();
    expect(tokens).toMatchObject({
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'offline_access',
    });
    expect(tokens.access_token).toMatch(/^sk_oat_/);
    expect(tokens.refresh_token).toMatch(/^sk_ort_/);
    expect((await books(tokens.access_token)).statusCode).toBe(200);

    // Tokens are kept only as hashes.
    const kept = await t.app.orm.em
      .fork()
      .execute(
        'select token from oauth_access_tokens union all select token from oauth_refresh_tokens',
      );
    expect(JSON.stringify(kept)).not.toContain(tokens.access_token.slice(7));
    expect(JSON.stringify(kept)).not.toContain(tokens.refresh_token.slice(7));
  });

  it('lets the consent page read the client’s name, for anyone signed in', async () => {
    const res = await t.server.inject({
      url: `/v1/auth/oauth2/public-client?client_id=${client.id}`,
      headers: { cookie: owner.header() },
    });
    expect(res.json()).toMatchObject({ client_id: client.id, client_name: 'Claude' });
    const out = await t.server.inject({
      url: `/v1/auth/oauth2/public-client?client_id=${client.id}`,
    });
    expect(out.statusCode).toBe(401);
  });

  it('acts as the operator through the door mcp: offered routes only, actions wait, the audit names the client', async () => {
    const { access_token } = await connected();
    expect((await books(access_token)).json()).toEqual({
      kind: 'operator',
      id: MINIMAL.owner.id,
      roles: ['owner'],
      via: 'mcp',
      credentialId: client.id,
    });
    // The token is the client's, even with the person's own session cookie.
    expect((await books(access_token, { cookie: owner.header() })).json().via).toBe('mcp');

    const lend = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/books/${BOOK}/lend`,
      headers: bearer(access_token),
    });
    expect(lend.statusCode).toBe(202);
    expect(lend.json()).toEqual({ waiting: { itemId: ITEM, displayId: 'D-1' } });
    const [row] = await t.app.orm.em
      .fork()
      .execute(
        "select actor_kind, actor_id, via, result from audit_log where action = 'shelf.lend_book'",
      );
    expect(row).toEqual({
      actor_kind: 'operator',
      actor_id: MINIMAL.owner.id,
      via: `mcp:${client.id}`,
      result: 'ok',
    });

    // A route no module offers stays closed, whatever the operator's roles.
    const closed = await t.server.inject({
      url: '/v1/admin/mcp-clients',
      headers: bearer(access_token),
    });
    expect(closed.statusCode).toBe(403);
    expect(closed.json()).toMatchObject({ code: 'forbidden', details: { offered: false } });
  });

  it('refreshes with the refresh token, for 30 days', async () => {
    const { refresh_token } = await connected();
    const res = await flow.token(client, { grant_type: 'refresh_token', refresh_token });
    expect(res.statusCode).toBe(200);
    expect((await books(res.json().access_token)).json().via).toBe('mcp');
    const [row] = await t.app.orm.em
      .fork()
      .execute<{ days: number }[]>(
        'select extract(epoch from max(expires_at) - now()) / 86400 as days from oauth_refresh_tokens',
      );
    expect(Number(row?.days)).toBeCloseTo(30, 1);
  });

  it('remembers an allowed client for a fresh sign-in, and asks again on the console when it is old', async () => {
    const fresh = await flow.signIn(MINIMAL.owner.email, MINIMAL.owner.password, totpUri);
    await connected(fresh);
    const { challenge } = pkce();
    const again = await flow.authorize(fresh, flow.request(client, challenge));
    expect(String(again.headers.location)).toMatch(new RegExp(`^${REDIRECT}\\?code=`));

    // Older than an operator's session (12 hours): the console signs them in again first.
    await flow.backdate(fresh, 13);
    const stale = await flow.authorize(fresh, flow.request(client, challenge));
    const location = String(stale.headers.location);
    expect(location).toMatch(new RegExp(`^${ADMIN}/oauth/consent\\?`));
    const refused = await flow.consent(fresh, location);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().code).toBe('NOT_AN_OPERATOR');
  });

  it('takes a code once, and a code used twice revokes what it gave', async () => {
    const { verifier, challenge } = pkce();
    const start = await flow.authorize(owner, flow.request(client, challenge));
    const code = flow.codeIn(String(start.headers.location));
    const form = {
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT,
      resource: MCP,
    };
    const first = await flow.token(client, form);
    expect(first.statusCode).toBe(200);
    const second = await flow.token(client, form);
    expect(second.json().error).toBe('invalid_grant');
    expect((await books(first.json().access_token)).statusCode).toBe(401);
  });
});
