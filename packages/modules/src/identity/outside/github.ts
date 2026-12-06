import type { ServiceFields, ServiceTestResult } from '@buffcore/server';
import type { OAuth2Tokens } from 'better-auth/oauth2';
import { heldHttp, type OutsideHttp, type OutsideProviderDef } from './provider.ts';

/**
 * Sign in with GitHub: an OAuth app's (or a GitHub App's) web flow, with state and PKCE (S256).
 * GitHub answers its token endpoint with 200 and an `error` for a refused code, so every answer is
 * read. A GitHub App's user tokens expire and refresh; an OAuth app's don't expire.
 */

const AUTHORIZE = 'https://github.com/login/oauth/authorize';
const TOKEN = 'https://github.com/login/oauth/access_token';
const API = 'https://api.github.com';

const json = { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' };
const api = (token: string) => ({
  accept: 'application/vnd.github+json',
  authorization: `Bearer ${token}`,
  'x-github-api-version': '2022-11-28',
});

type TokenAnswer = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_token_expires_in?: number;
  scope?: string;
  error?: string;
};

async function token(
  http: OutsideHttp,
  fields: ServiceFields,
  params: Record<string, string>,
): Promise<{ status: number; answer: TokenAnswer }> {
  const res = await http.request({
    method: 'POST',
    url: TOKEN,
    headers: json,
    body: new URLSearchParams({
      client_id: String(fields.clientId ?? ''),
      client_secret: String(fields.clientSecret ?? ''),
      ...params,
    }).toString(),
  });
  let answer: TokenAnswer = {};
  try {
    answer = res.json<TokenAnswer>();
  } catch {
    // not JSON: the status says enough
  }
  return { status: res.status, answer };
}

function tokensOf({ status, answer }: { status: number; answer: TokenAnswer }): OAuth2Tokens {
  if (status !== 200 || answer.error || !answer.access_token)
    throw new Error(`github refused the code (${answer.error ?? `status ${status}`})`);
  const now = Date.now();
  return {
    tokenType: 'bearer',
    accessToken: answer.access_token,
    ...(answer.refresh_token ? { refreshToken: answer.refresh_token } : {}),
    ...(answer.expires_in
      ? { accessTokenExpiresAt: new Date(now + answer.expires_in * 1000) }
      : {}),
    ...(answer.refresh_token_expires_in
      ? { refreshTokenExpiresAt: new Date(now + answer.refresh_token_expires_in * 1000) }
      : {}),
    scopes: (answer.scope ?? '').split(/[ ,]/).filter(Boolean),
  };
}

/** The settings' test: a made-up code, which GitHub refuses as `bad_verification_code` once it knows the client. */
async function testClient(
  http: OutsideHttp,
  fields: ServiceFields,
  redirectURI: string,
): Promise<ServiceTestResult> {
  const { status, answer } = await token(http, fields, {
    code: 'buffcore-settings-test',
    redirect_uri: redirectURI,
  });
  if (answer.error === 'bad_verification_code') return { ok: true };
  return {
    ok: false,
    reason: `The provider refused these settings (${answer.error ?? `status ${status}`})`,
  };
}

export const github: OutsideProviderDef = {
  id: 'github',
  name: 'GitHub',
  hosts: ['github.com', 'api.github.com'],
  // The person's profile and verified email; the Owner adds more in the service's `scopes`.
  scopes: ['read:user', 'user:email'],
  profileFields: ['id', 'login', 'name', 'avatar_url', 'emails (primary, verified)'],
  service: {
    channel: 'sign-in',
    label: 'admin.services.names.github',
    fields: {
      clientId: { label: 'admin.services.fields.github.clientId' },
      clientSecret: { label: 'admin.services.fields.github.clientSecret', secret: true },
      scopes: { label: 'admin.services.fields.github.scopes', optional: true },
    },
    test: (ctx, fields) =>
      testClient(
        heldHttp(ctx.app, github),
        fields,
        `${ctx.app.env.APE_API_URL}/v1/auth/callback/github`,
      ),
  },
  authorizationUrl({ clientId, redirectURI, state, codeChallenge, scopes }) {
    const url = new URL(AUTHORIZE);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectURI);
    url.searchParams.set('scope', scopes.join(' '));
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('allow_signup', 'true');
    return url;
  },
  async tradeCode(http, fields, { code, redirectURI, codeVerifier }) {
    return tokensOf(
      await token(http, fields, { code, redirect_uri: redirectURI, code_verifier: codeVerifier }),
    );
  },
  async profile(http, accessToken) {
    const user = await http.request({
      method: 'GET',
      url: `${API}/user`,
      headers: api(accessToken),
    });
    if (user.status !== 200) throw new Error(`github refused the token (status ${user.status})`);
    const me = user.json<{
      id: number;
      login: string;
      name?: string | null;
      avatar_url?: string;
    }>();
    const emails = await http.request({
      method: 'GET',
      url: `${API}/user/emails`,
      headers: api(accessToken),
    });
    const list =
      emails.status === 200
        ? emails.json<{ email: string; primary: boolean; verified: boolean }[]>()
        : [];
    const email = list.find((e) => e.primary && e.verified)?.email ?? null;
    return {
      subject: String(me.id),
      name: me.name || me.login,
      email,
      ...(me.avatar_url ? { image: me.avatar_url } : {}),
    };
  },
  async refresh(http, fields, refreshToken) {
    return tokensOf(
      await token(http, fields, { grant_type: 'refresh_token', refresh_token: refreshToken }),
    );
  },
  async revoke(http, fields, accessToken) {
    const basic = Buffer.from(`${fields.clientId}:${fields.clientSecret}`).toString('base64');
    const res = await http.request({
      method: 'DELETE',
      url: `${API}/applications/${encodeURIComponent(String(fields.clientId))}/grant`,
      headers: { ...api(accessToken), authorization: `Basic ${basic}` },
      body: { access_token: accessToken },
    });
    // 404: already revoked or never granted.
    if (res.status !== 204 && res.status !== 404)
      throw new Error(`github refused the revocation (status ${res.status})`);
  },
};
