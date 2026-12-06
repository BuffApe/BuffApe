// A made-up GitHub at the edge for tests: its authorize page is skipped (a test issues the code
// the person would bring back), its token endpoint checks the client, the code and PKCE's
// verifier, and its API answers who a token belongs to. Nothing reaches GitHub.
import { createHash } from 'node:crypto';
import { fakeHttp, type HttpRequest } from '@buffcore/server';

export const GH = { clientId: 'made-up-github-client', clientSecret: 'made-up-github-secret' };

export interface GitHubPerson {
  id: number;
  login: string;
  email: string | null;
}

export function fakeGitHub() {
  const codes = new Map<string, { clientId: string; challenge: string; person: GitHubPerson }>();
  const tokens = new Map<string, GitHubPerson>();
  const refreshes = new Map<string, GitHubPerson>();
  const revoked: string[] = [];
  const requests: HttpRequest[] = [];
  let next = 0;
  /** Expiring tokens with a refresh token (a GitHub App), or an OAuth app's lasting ones. */
  let expiring = false;

  const grant = (person: GitHubPerson) => {
    next += 1;
    const access = `gho_madeup${next}`;
    tokens.set(access, person);
    if (!expiring)
      return { access_token: access, token_type: 'bearer', scope: 'read:user,user:email' };
    const refresh = `ghr_madeup${next}`;
    refreshes.set(refresh, person);
    return {
      access_token: access,
      refresh_token: refresh,
      expires_in: 28_800,
      token_type: 'bearer',
      scope: '',
    };
  };

  const token = (req: HttpRequest) => {
    requests.push(req);
    const form = new URLSearchParams(String(req.body));
    const clientOk =
      form.get('client_id') === GH.clientId && form.get('client_secret') === GH.clientSecret;
    if (!clientOk) return { body: { error: 'incorrect_client_credentials' } };
    if (form.get('grant_type') === 'refresh_token') {
      const person = refreshes.get(form.get('refresh_token') ?? '');
      refreshes.delete(form.get('refresh_token') ?? '');
      return { body: person ? grant(person) : { error: 'bad_refresh_token' } };
    }
    const code = form.get('code') ?? '';
    const issued = codes.get(code);
    codes.delete(code);
    const verifier = form.get('code_verifier') ?? '';
    const made = createHash('sha256').update(verifier).digest('base64url');
    if (!issued || issued.clientId !== GH.clientId || made !== issued.challenge)
      return { body: { error: 'bad_verification_code' } };
    return { body: grant(issued.person) };
  };
  const who = (req: HttpRequest) => {
    requests.push(req);
    const bearer = (req.headers?.authorization ?? '').replace(/^Bearer /, '');
    return tokens.get(bearer);
  };
  const http = fakeHttp({
    'POST https://github.com/login/oauth/access_token': token,
    'GET https://api.github.com/user': (req) => {
      const person = who(req);
      return person
        ? { body: { id: person.id, login: person.login, name: null } }
        : { status: 401, body: {} };
    },
    'GET https://api.github.com/user/emails': (req) => {
      const person = who(req);
      if (!person) return { status: 401, body: {} };
      return { body: person.email ? [{ email: person.email, primary: true, verified: true }] : [] };
    },
    [`DELETE https://api.github.com/applications/${GH.clientId}/grant`]: (req) => {
      requests.push(req);
      const { access_token } = req.body as { access_token: string };
      revoked.push(access_token);
      tokens.delete(access_token);
      return { status: 204, body: '' };
    },
  });

  return {
    http,
    revoked,
    requests,
    /** The code GitHub would send the person back with, for this client and PKCE challenge. */
    issue(code: string, challenge: string, person: GitHubPerson, clientId = GH.clientId) {
      codes.set(code, { clientId, challenge, person });
    },
    expire(on: boolean) {
      expiring = on;
    },
    /** Every token it has issued, to look for anywhere they must never be. */
    issued: () => [...tokens.keys(), ...refreshes.keys(), ...revoked],
  };
}
