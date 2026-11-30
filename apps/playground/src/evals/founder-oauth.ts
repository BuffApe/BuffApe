import { createHash, randomBytes } from 'node:crypto';
import { MINIMAL, User } from '@buffcore/modules/identity';
import type { TestApp } from '@buffcore/server/testing';
import { ownerHeaders } from './founder-app.ts';

const REDIRECT = 'http://127.0.0.1:8607/callback';

/** A real library session for a seeded operator; two-step readiness is test setup, not an eval. */
async function ownerCookie(t: TestApp) {
  const em = t.app.orm.em.fork();
  await em.nativeUpdate(User, { id: MINIMAL.owner.id }, { twoFactorEnabled: false });
  const login = await t.server.inject({
    method: 'POST',
    url: '/v1/auth/sign-in/email',
    headers: { origin: t.app.env.APE_ADMIN_URL },
    payload: { email: MINIMAL.owner.email, password: MINIMAL.owner.password },
  });
  await em.nativeUpdate(User, { id: MINIMAL.owner.id }, { twoFactorEnabled: true });
  if (login.statusCode !== 200) throw new Error('OAuth test sign-in failed');
  return [login.headers['set-cookie'] ?? []]
    .flat()
    .map((c) => c.split(';')[0])
    .join('; ');
}

async function authorizationCode(t: TestApp, clientId: string, cookie: string, verifier: string) {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    state: 'ao6',
    resource: `${t.app.env.APE_API_URL}/mcp`,
  });
  const start = await t.server.inject({
    url: `/v1/auth/oauth2/authorize?${query}`,
    headers: { cookie },
  });
  const location = String(start.headers.location);
  const consent = await t.server.inject({
    method: 'POST',
    url: '/v1/auth/oauth2/consent',
    headers: { cookie, origin: t.app.env.APE_ADMIN_URL },
    payload: { accept: true, oauth_query: new URL(location).search.slice(1) },
  });
  if (consent.statusCode !== 200) throw new Error('OAuth test consent failed');
  return new URL(consent.json().url).searchParams.get('code') ?? '';
}

/** The outside client's actual OAuth token: the MCP and approval paths use real authentication. */
export async function founderToken(t: TestApp) {
  const cookie = await ownerCookie(t);
  const registered = await t.server.inject({
    method: 'POST',
    url: '/v1/admin/mcp-clients',
    headers: ownerHeaders,
    payload: { name: 'AO6 eval client', redirectUris: [REDIRECT] },
  });
  if (registered.statusCode !== 200) throw new Error('OAuth test registration failed');
  const { client, secret } = registered.json<{ client: { id: string }; secret: string }>();
  const verifier = randomBytes(32).toString('base64url');
  const code = await authorizationCode(t, client.id, cookie, verifier);
  const response = await t.server.inject({
    method: 'POST',
    url: '/v1/auth/oauth2/token',
    headers: {
      authorization: `Basic ${Buffer.from(`${encodeURIComponent(client.id)}:${encodeURIComponent(secret)}`).toString('base64')}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    payload: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT,
      resource: `${t.app.env.APE_API_URL}/mcp`,
    }).toString(),
  });
  if (response.statusCode !== 200) throw new Error('OAuth test token exchange failed');
  return { token: response.json<{ access_token: string }>().access_token, clientId: client.id };
}
