import { sign } from 'node:crypto';
import type { SignInProvider } from '@buffcore/contracts/identity';
import type { App, ServiceDef, ServiceFields, ServiceTestResult } from '@buffcore/server';
import type { OAuth2Tokens, OAuthProvider } from 'better-auth/oauth2';
import { apple, google } from 'better-auth/social-providers';
import { referenceFailure, type StoredFields, serviceConfig } from '../ops/index.ts';

/**
 * Sign in with Apple and Google as services the Owner sets up, tests and turns on in Admin ›
 * Services (Google only while Apple is on), and as the sign-in library's providers, built from the
 * service's fields while it is on. Each provider's sign-in comes back to
 * `<API>/v1/auth/callback/<provider>`, which trades its code for the person's ID token through the
 * server's outbound HTTP; the tokens themselves are not kept.
 */

const TOKEN_URL: Record<SignInProvider, string> = {
  apple: 'https://appleid.apple.com/auth/token',
  google: 'https://oauth2.googleapis.com/token',
};

/** Where a provider's sign-in comes back to: register it with Apple and Google. */
export const callbackUrl = (app: Pick<App, 'env'>, provider: SignInProvider) =>
  `${app.env.APE_API_URL}/v1/auth/callback/${provider}`;

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/**
 * Apple's client secret: a JWT the Services ID signs with the team's key (.p8, ES256), valid for an
 * hour, made afresh each time it's needed.
 */
export function appleClientSecret(fields: ServiceFields): string {
  const now = Math.floor(Date.now() / 1000);
  const data = `${base64url({ alg: 'ES256', kid: fields.keyId })}.${base64url({
    iss: fields.teamId,
    iat: now,
    exp: now + 3_600,
    aud: 'https://appleid.apple.com',
    sub: fields.servicesId,
  })}`;
  const key = (fields.privateKey ?? '').replaceAll('\\n', '\n');
  const signature = sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
  return `${data}.${signature.toString('base64url')}`;
}

const clientOf = (provider: SignInProvider, fields: ServiceFields) =>
  provider === 'apple'
    ? { id: fields.servicesId ?? '', secret: appleClientSecret(fields) }
    : { id: fields.clientId ?? '', secret: fields.clientSecret ?? '' };

/** A code traded at the provider's token endpoint, as a form. */
function tradeCode(
  app: Pick<App, 'http'>,
  provider: SignInProvider,
  client: { id: string; secret: string },
  params: Record<string, string>,
) {
  const form = new URLSearchParams({
    ...params,
    grant_type: 'authorization_code',
    client_id: client.id,
    client_secret: client.secret,
  });
  return app.http.request({
    method: 'POST',
    url: TOKEN_URL[provider],
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
}

/**
 * A service's test: a made-up code, which the provider refuses as `invalid_grant` once it has
 * accepted the client's ID and secret. Anything else is the reason it failed. Nobody signs in.
 */
async function testClient(
  app: App,
  provider: SignInProvider,
  fields: ServiceFields,
): Promise<ServiceTestResult> {
  const res = await tradeCode(app, provider, clientOf(provider, fields), {
    code: 'buffcore-settings-test',
    redirect_uri: callbackUrl(app, provider),
  });
  let error: unknown;
  try {
    error = res.json<{ error?: unknown }>().error;
  } catch {
    // not JSON: the status says enough
  }
  if (error === 'invalid_grant') return { ok: true };
  const said = typeof error === 'string' ? error : `status ${res.status}`;
  return { ok: false, reason: `The provider refused these settings (${said})` };
}

const fieldLabel = (provider: SignInProvider, field: string) =>
  `admin.services.fields.${provider}.${field}`;

export const appleService: ServiceDef = {
  channel: 'sign-in',
  label: 'admin.services.names.apple',
  fields: {
    servicesId: { label: fieldLabel('apple', 'servicesId') },
    teamId: { label: fieldLabel('apple', 'teamId') },
    keyId: { label: fieldLabel('apple', 'keyId') },
    privateKey: { label: fieldLabel('apple', 'privateKey'), secret: true },
  },
  test: (ctx, fields) => testClient(ctx.app, 'apple', fields),
};

/** Google is offered only beside Apple: it turns on after Apple, and Apple stays on while it is. */
export const googleService: ServiceDef = {
  channel: 'sign-in',
  label: 'admin.services.names.google',
  needs: 'apple',
  fields: {
    clientId: { label: fieldLabel('google', 'clientId') },
    clientSecret: { label: fieldLabel('google', 'clientSecret'), secret: true },
  },
  test: (ctx, fields) => testClient(ctx.app, 'google', fields),
};

/**
 * The sign-in library's provider from the service's fields. Only its own redirect is offered (an
 * ID token from an app is refused), and its code is traded through the server's outbound HTTP:
 * the ID token alone is kept, which names the person.
 */
export function providerOf(
  app: Pick<App, 'http'>,
  provider: SignInProvider,
  fields: ServiceFields,
): OAuthProvider {
  const client = clientOf(provider, fields);
  const options = { clientId: client.id, clientSecret: client.secret, disableIdTokenSignIn: true };
  const made = provider === 'apple' ? apple(options) : google(options);
  return {
    ...made,
    async validateAuthorizationCode({ code, codeVerifier, redirectURI }): Promise<OAuth2Tokens> {
      const res = await tradeCode(app, provider, client, {
        code,
        redirect_uri: redirectURI,
        ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
      });
      if (res.status !== 200)
        throw new Error(`${provider} refused the code (status ${res.status})`);
      const idToken = res.json<{ id_token?: unknown }>().id_token;
      if (typeof idToken !== 'string') throw new Error(`${provider} answered without an ID token`);
      return { idToken };
    },
  } as OAuthProvider;
}

/** The library keeps these wrappers; credentials exist only during the method's action. */
export function providerForAction(
  app: App,
  provider: SignInProvider,
  stored: StoredFields,
): OAuthProvider {
  const id = stored[provider === 'apple' ? 'servicesId' : 'clientId'];
  const options = {
    clientId: typeof id === 'string' ? id : '',
    clientSecret: '',
    disableIdTokenSignIn: true,
  };
  const base = provider === 'apple' ? apple(options) : google(options);
  const use = async <T>(run: (current: OAuthProvider) => T | Promise<T>): Promise<T> => {
    const fields = await serviceConfig({ app }, provider);
    if (!fields)
      throw new Error(
        app.i18n.forLocale('en')('ops.errors.secretUnavailable', {
          service: provider,
          field: provider === 'apple' ? 'privateKey' : 'clientSecret',
        }),
      );
    try {
      return await run(providerOf(app, provider, fields));
    } catch (error) {
      throw referenceFailure({ app }, fields) ?? error;
    }
  };
  return {
    ...base,
    createAuthorizationURL: (params) => use((current) => current.createAuthorizationURL(params)),
    validateAuthorizationCode: (params) =>
      use((current) => current.validateAuthorizationCode(params)),
  } as OAuthProvider;
}
