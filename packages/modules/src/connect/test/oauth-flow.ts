// Test-only: an MCP client's OAuth flow against the test app, step by step as a client and a
// browser take it: register a client, sign in (password and authenticator), authorize with PKCE,
// allow it on the consent page, and trade the code for tokens. Made-up people and URLs only.
import { createHash, randomBytes } from 'node:crypto';
import type { TestApp } from '@buffcore/server/testing';
import { MINIMAL } from '../../identity/seeds.ts';
import { type Jar, jar, totp } from '../../identity/testing.ts';

export const ADMIN = 'http://localhost:4301';
export const API = 'http://localhost:4300';
export const MCP = `${API}/mcp`;
/** An app on the person's computer, as Claude Code or MCP Inspector registers. */
export const REDIRECT = 'http://localhost:33418/callback';

/** Request parameters; one set to undefined is left out. */
export type Params = Record<string, string | undefined>;

export interface Client {
  id: string;
  secret: string;
}

/** A PKCE pair (RFC 7636, S256). */
export function pkce() {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

const basic = (client: Client) =>
  `Basic ${Buffer.from(`${encodeURIComponent(client.id)}:${encodeURIComponent(client.secret)}`).toString('base64')}`;

export function oauthFlow(t: TestApp) {
  const post = (url: string, payload: object, cookies?: Jar) =>
    t.server.inject({
      method: 'POST',
      url,
      payload,
      headers: { origin: ADMIN, ...(cookies ? { cookie: cookies.header() } : {}) },
    });

  /** Sign in with a password, and the authenticator's code when the person has one. */
  async function signIn(email: string, password: string, totpUri?: string): Promise<Jar> {
    const cookies = jar();
    const res = await post('/v1/auth/sign-in/email', { email, password }, cookies);
    if (res.statusCode !== 200) throw new Error(`sign-in: ${res.statusCode} ${res.payload}`);
    cookies.take(res.headers['set-cookie']);
    if (res.json().twoFactorRedirect && totpUri) {
      const code = await post('/v1/auth/two-factor/verify-totp', { code: totp(totpUri) }, cookies);
      if (code.statusCode !== 200) throw new Error(`verify-totp: ${code.statusCode}`);
      cookies.take(code.headers['set-cookie']);
    }
    return cookies;
  }

  /** Turn on two-step sign-in for whoever is signed in: the authenticator's URI. */
  async function enableTwoFactor(cookies: Jar, password: string): Promise<string> {
    const enable = await post('/v1/auth/two-factor/enable', { password }, cookies);
    cookies.take(enable.headers['set-cookie']);
    const { totpURI } = enable.json() as { totpURI: string };
    const verify = await post('/v1/auth/two-factor/verify-totp', { code: totp(totpURI) }, cookies);
    cookies.take(verify.headers['set-cookie']);
    return totpURI;
  }

  /** The seeded Owner, with two-step sign-in on and freshly signed in. */
  async function owner(): Promise<{ cookies: Jar; totpUri: string }> {
    const first = await signIn(MINIMAL.owner.email, MINIMAL.owner.password);
    const totpUri = await enableTwoFactor(first, MINIMAL.owner.password);
    return { cookies: await signIn(MINIMAL.owner.email, MINIMAL.owner.password, totpUri), totpUri };
  }

  /** Register a client in Admin › API keys. */
  async function register(
    cookies: Jar,
    redirectUris = [REDIRECT],
    name = 'Claude',
  ): Promise<Client> {
    const res = await post('/v1/admin/mcp-clients', { name, redirectUris }, cookies);
    if (res.statusCode !== 200) throw new Error(`register: ${res.statusCode} ${res.payload}`);
    const { client, secret } = res.json() as { client: { id: string }; secret: string };
    return { id: client.id, secret };
  }

  /** The browser at the authorization endpoint; the answer redirects. */
  function authorize(cookies: Jar | undefined, params: Params) {
    const query = new URLSearchParams(
      Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined),
    );
    return t.server.inject({
      url: `/v1/auth/oauth2/authorize?${query}`,
      headers: cookies ? { cookie: cookies.header() } : {},
    });
  }

  /** What a well-behaved MCP client asks for. */
  const request = (client: Client, challenge: string, extra: Params = {}) => ({
    response_type: 'code',
    client_id: client.id,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'state-123',
    resource: MCP,
    ...extra,
  });

  /** The console's consent page answers with the signed request it was sent. */
  function consent(cookies: Jar, location: string, accept = true) {
    const oauth_query = new URL(location).search.slice(1);
    return post('/v1/auth/oauth2/consent', { accept, oauth_query }, cookies);
  }

  /** The client at the token endpoint, form-encoded, its secret in HTTP Basic. */
  function token(client: Client, form: Record<string, string>) {
    return t.server.inject({
      method: 'POST',
      url: '/v1/auth/oauth2/token',
      payload: new URLSearchParams(form).toString(),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: basic(client),
      },
    });
  }

  /** The code in a redirect back to the client. */
  const codeIn = (url: string) => new URL(url).searchParams.get('code') ?? '';

  /** Make a sign-in older, in the database and the sign-in library's Redis cache. */
  async function backdate(cookies: Jar, hours: number): Promise<void> {
    const token = cookies.sessionToken();
    const createdAt = new Date(Date.now() - hours * 3_600_000);
    await t.app.orm.em
      .fork()
      .execute('update auth_sessions set created_at = ? where token = ?', [createdAt, token]);
    const key = `${t.app.keyPrefix}auth:${token}`;
    const cached = JSON.parse((await t.app.redis.get(key)) ?? 'null');
    if (!cached) return;
    cached.session.createdAt = createdAt;
    await t.app.redis.set(key, JSON.stringify(cached), 'KEEPTTL');
  }

  /** Authorize, allowing the client on the console's page when asked: the code, or the refusal. */
  async function code(cookies: Jar, client: Client, challenge: string, extra: Params = {}) {
    const start = await authorize(cookies, request(client, challenge, extra));
    let back = String(start.headers.location ?? '');
    if (back.startsWith(ADMIN)) {
      const allowed = await consent(cookies, back);
      if (allowed.statusCode !== 200) return { refused: allowed };
      back = (allowed.json() as { url: string }).url;
    }
    return codeIn(back) ? { code: codeIn(back) } : { refused: start };
  }

  /** The whole flow for a signed-in person: their tokens, or the first refusal. */
  async function connect(cookies: Jar, client: Client, extra: Params = {}) {
    const { verifier, challenge } = pkce();
    const got = await code(cookies, client, challenge, extra);
    if (!got.code) return { refused: got.refused };
    const resource = 'resource' in extra ? extra.resource : MCP;
    const res = await token(client, {
      grant_type: 'authorization_code',
      code: got.code,
      code_verifier: verifier,
      redirect_uri: REDIRECT,
      ...(resource ? { resource } : {}),
    });
    if (res.statusCode !== 200) return { refused: res };
    return { tokens: res.json() as { access_token: string; refresh_token: string } };
  }

  return {
    post,
    signIn,
    enableTwoFactor,
    owner,
    register,
    authorize,
    request,
    consent,
    token,
    codeIn,
    backdate,
    code,
    connect,
  };
}
