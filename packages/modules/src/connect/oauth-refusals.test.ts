// OAuth 2.1 for MCP clients, what is refused: no PKCE or a plain challenge, a redirect URL the
// client didn't register, a wrong verifier or secret, another resource or none, a revoked client,
// an expired, revoked or ended token, dynamic registration, and anyone but an active operator with
// two-step sign-in. Made-up people and URLs only.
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
import { rules, shelf } from './test/shelf.ts';

const modules = [
  identityModule({ roles: ['support', 'content'] }),
  audit,
  connectModule(),
  shelf,
  rules,
];
const ELSEWHERE = 'https://elsewhere.example/mcp';
const CHALLENGE = `Bearer resource_metadata="${API}/.well-known/oauth-protected-resource/mcp", error="invalid_token"`;

describe('OAuth for MCP clients refuses', () => {
  let t: TestApp;
  let flow: ReturnType<typeof oauthFlow>;
  let owner: Jar;
  let totpUri: string;
  let client: Client;
  const sql = (query: string, params: unknown[] = []) => t.app.orm.em.fork().execute(query, params);
  const books = (token: string) =>
    t.server.inject({ url: '/v1/admin/books', headers: { authorization: `Bearer ${token}` } });
  /** A refused token: 401, one answer for every reason, pointing the client to the metadata. */
  const expectRefused = async (token: string) => {
    const res = await books(token);
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('oauth_token_invalid');
    expect([res.headers['www-authenticate']].flat()).toEqual([CHALLENGE]);
  };
  const accessToken = async (cookies = owner, c = client) => {
    const result = await flow.connect(cookies, c);
    if (!result.tokens) throw new Error(`refused: ${result.refused?.payload}`);
    return result.tokens.access_token;
  };
  /** Where an authorization request sends the browser back, and the error it carries. */
  const sentBack = async (params: Record<string, string | undefined>) => {
    const res = await flow.authorize(owner, {
      ...flow.request(client, pkce().challenge),
      ...params,
    });
    const location = new URL(String(res.headers.location));
    return {
      to: `${location.origin}${location.pathname}`,
      error: location.searchParams.get('error'),
    };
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

  it('an authorization without PKCE, or with a plain challenge', async () => {
    expect(await sentBack({ code_challenge: undefined, code_challenge_method: undefined })).toEqual(
      {
        to: REDIRECT,
        error: 'invalid_request',
      },
    );
    const { verifier } = pkce();
    expect(await sentBack({ code_challenge: verifier, code_challenge_method: 'plain' })).toEqual({
      to: REDIRECT,
      error: 'invalid_request',
    });
  });

  it('a redirect URL the client did not register, without sending anyone there', async () => {
    expect(await sentBack({ redirect_uri: 'https://attacker.example/callback' })).toEqual({
      to: `${API}/v1/auth/error`,
      error: 'invalid_redirect',
    });
  });

  it('a wrong verifier or a wrong secret at the token endpoint', async () => {
    const { verifier, challenge } = pkce();
    const form = { grant_type: 'authorization_code', redirect_uri: REDIRECT, resource: MCP };
    const first = await flow.code(owner, client, challenge);
    const wrongVerifier = await flow.token(client, {
      ...form,
      code: first.code ?? '',
      code_verifier: pkce().verifier,
    });
    expect(wrongVerifier.statusCode).toBe(401);
    expect(wrongVerifier.json().error).toBe('invalid_request');
    const second = await flow.code(owner, client, challenge);
    const wrongSecret = await flow.token(
      { id: client.id, secret: `${client.secret}x` },
      { ...form, code: second.code ?? '', code_verifier: verifier },
    );
    expect(wrongSecret.statusCode).toBe(401);
    expect(wrongSecret.json().error).toBe('invalid_client');
  });

  it('a resource that is not this server, and a token for another resource or none', async () => {
    expect(await sentBack({ resource: ELSEWHERE })).toEqual({
      to: REDIRECT,
      error: 'invalid_target',
    });

    // Even a resource the library knows: its token doesn't open this server.
    await sql(
      "insert into oauth_resources (id, identifier, name, disabled) values (gen_random_uuid(), ?, 'Elsewhere', false)",
      [ELSEWHERE],
    );
    const other = await flow.connect(owner, client, { resource: ELSEWHERE });
    await expectRefused(other.tokens?.access_token ?? '');
    const none = await flow.connect(owner, client, { resource: undefined });
    await expectRefused(none.tokens?.access_token ?? '');
  });

  it('an expired token, one the client revoked, and every token once their sign-in ends', async () => {
    const expired = await accessToken();
    await sql(
      "update oauth_access_tokens set expires_at = now() - interval '1 second' where expires_at > now()",
    );
    await expectRefused(expired);

    const result = await flow.connect(owner, client);
    const revoke = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/oauth2/revoke',
      payload: new URLSearchParams({ token: result.tokens?.access_token ?? '' }).toString(),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: `Basic ${Buffer.from(`${client.id}:${client.secret}`).toString('base64')}`,
      },
    });
    expect(revoke.statusCode).toBe(200);
    await expectRefused(result.tokens?.access_token ?? '');

    const session = await flow.signIn(MINIMAL.owner.email, MINIMAL.owner.password, totpUri);
    const token = await accessToken(session);
    expect((await books(token)).statusCode).toBe(200);
    await flow.post('/v1/auth/sign-out', {}, session);
    await expectRefused(token);
    await expectRefused('sk_oat_not-a-token');
  });

  it('a revoked client: its tokens stop at once, and it can neither refresh nor start again', async () => {
    const other = await flow.register(owner, [REDIRECT], 'Inspector');
    const result = await flow.connect(owner, other);
    const token = result.tokens?.access_token ?? '';
    expect((await books(token)).statusCode).toBe(200);
    const revoked = await flow.post(`/v1/admin/mcp-clients/${other.id}/revoke`, {}, owner);
    expect(revoked.statusCode).toBe(200);
    await expectRefused(token);
    const refresh = await flow.token(other, {
      grant_type: 'refresh_token',
      refresh_token: result.tokens?.refresh_token ?? '',
    });
    expect(refresh.json().error).toBe('invalid_client');
    const start = await flow.authorize(owner, flow.request(other, pkce().challenge));
    expect(new URL(String(start.headers.location)).searchParams.get('error')).toBe(
      'client_disabled',
    );
  });

  it('dynamic registration, and the sign-in library’s own client routes', async () => {
    const register = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/oauth2/register',
      payload: {
        client_name: 'Self-made',
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: 'none',
      },
    });
    expect(register.statusCode).toBe(403);
    expect(register.json().error).toBe('access_denied');
    // An operator's session gets no further: only an Owner registers clients, in Admin › API keys.
    const create = await flow.post(
      '/v1/auth/oauth2/create-client',
      { client_name: 'Side door', redirect_uris: [REDIRECT] },
      owner,
    );
    expect(create.statusCode).toBe(401);
    const [{ count }] = (await sql(
      "select count(*) from oauth_clients where name in ('Self-made', 'Side door')",
    )) as [{ count: string }];
    expect(Number(count)).toBe(0);
    // The way a token is read is not served over HTTP.
    const reader = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/buffcore/mcp-access-token',
      payload: { token: 'sk_oat_x' },
    });
    expect(reader.statusCode).toBe(404);
  });

  it('anyone but an active operator with two-step sign-in', async () => {
    // A member: sent to the console's page, and their answer refused.
    const member = await flow.signIn(MINIMAL.member.email, MINIMAL.member.password);
    const memberStart = await flow.authorize(member, flow.request(client, pkce().challenge));
    const memberPage = String(memberStart.headers.location);
    expect(memberPage).toMatch(new RegExp(`^${ADMIN}/oauth/consent\\?`));
    expect((await flow.consent(member, memberPage)).statusCode).toBe(403);

    // An operator who hasn't set up their authenticator yet.
    await sql(
      "insert into operators (user_id, roles, status, created_at) values (?, '{support}', 'active', now())",
      [MINIMAL.member.id],
    );
    const unsure = await flow.connect(member, client);
    expect(unsure.refused?.statusCode).toBe(403);
    expect(unsure.refused?.json().code).toBe('NOT_AN_OPERATOR');

    // An operator who is disabled: their tokens stop.
    const token = await accessToken();
    await sql("update operators set status = 'disabled' where user_id = ?", [MINIMAL.owner.id]);
    await expectRefused(token);
    await sql("update operators set status = 'active' where user_id = ?", [MINIMAL.owner.id]);
    expect((await books(token)).statusCode).toBe(200);
  });
});
