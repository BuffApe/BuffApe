import { createHash } from 'node:crypto';
import { defineRequestState } from '@better-auth/core/context';
import { signInSettings } from '@buffcore/config';
import type { App, ServiceDef, ServiceFields } from '@buffcore/server';
import { registry } from '@buffcore/server';
import type { OAuth2Tokens, OAuthProvider } from 'better-auth/oauth2';
import { serviceConfig, storedServiceConfig } from '../../ops/index.ts';

/**
 * An outside sign-in provider (OAuth 2.0, the authorization code with PKCE where the provider
 * supports it). It declares the only hosts it calls, the scopes it asks for and the profile
 * fields it reads; it is on while the product lists its id in `signIn.methods` and the Owner has
 * its service (same key) on in Admin › Services. Its calls go through the server's outbound HTTP
 * (`app.http`), checked against `hosts` first.
 */
export interface OutsideProviderDef {
  /** Its key: the sign-in method, the Admin › Services key, and `/v1/auth/callback/<id>`. */
  id: string;
  name: string;
  hosts: readonly string[];
  scopes: readonly string[];
  /** The profile fields it reads (documentation and the privacy review: never more). */
  profileFields: readonly string[];
  service: ServiceDef;
  authorizationUrl(input: {
    clientId: string;
    redirectURI: string;
    state: string;
    codeChallenge: string;
    scopes: readonly string[];
  }): URL;
  /** The code (with PKCE's verifier) for tokens; throws when the provider refuses it. */
  tradeCode(
    http: OutsideHttp,
    fields: ServiceFields,
    input: { code: string; redirectURI: string; codeVerifier: string },
  ): Promise<OAuth2Tokens>;
  /** Who the token belongs to: the subject id, and an email only once the provider verified it. */
  profile(
    http: OutsideHttp,
    accessToken: string,
  ): Promise<{ subject: string; name: string; email: string | null; image?: string }>;
  /** A fresh access token, where the provider issues refresh tokens. */
  refresh?(http: OutsideHttp, fields: ServiceFields, refreshToken: string): Promise<OAuth2Tokens>;
  /** Revoke the grant with the provider, where it allows. */
  revoke?(http: OutsideHttp, fields: ServiceFields, accessToken: string): Promise<void>;
}

/** This request's provider answered with no verified email. */
const unverified = defineRequestState(() => ({ seen: false }));
const markUnverified = async () => {
  (await unverified.get()).seen = true;
};
export const sawUnverified = async () =>
  (await unverified.get().catch(() => ({ seen: false }))).seen;

/** The server's outbound HTTP, held to one provider's hosts. */
export type OutsideHttp = App['http'];

/** Extensions add a provider: `outsideProviders.add({ '<key>.<id>': def })`. */
export const outsideProviders = registry<OutsideProviderDef>('identity.outsideProviders');

/** Every provider identity and the extensions declared, on or off. */
export function declaredOutside(app: App): OutsideProviderDef[] {
  return [...outsideProviders.entries(app).values()];
}

/** The providers the product lists in `signIn.methods` (whether the Owner turned them on or not). */
export function listedOutside(app: App): OutsideProviderDef[] {
  const methods = signInSettings(app.product).methods as readonly string[];
  return declaredOutside(app).filter((p) => methods.includes(p.id));
}

export function outsideProvider(app: App, id: string): OutsideProviderDef | undefined {
  return listedOutside(app).find((p) => p.id === id);
}

/** The ids of the providers on now: listed, and on in Admin › Services. */
export async function outsideOn(app: App): Promise<string[]> {
  const listed = listedOutside(app);
  const on = await Promise.all(listed.map((p) => storedServiceConfig({ app }, p.id)));
  return listed.filter((_, i) => on[i] !== null).map((p) => p.id);
}

/** `app.http`, refusing any host the provider didn't declare before anything is sent. */
export function heldHttp(app: App, def: OutsideProviderDef): OutsideHttp {
  const check = (url: string) => {
    if (!def.hosts.includes(new URL(url).host))
      throw new Error(`${def.id} may not call ${new URL(url).host}`);
  };
  return {
    ...app.http,
    // Credentials stay at the declared hosts: a redirect is refused, never followed.
    request: (req) => {
      check(req.url);
      return app.http.request({ ...req, redirect: 'error' });
    },
  } as OutsideHttp;
}

/**
 * The scopes the Owner adds in Admin › Services (`scopes`, optional, space-separated: GitHub's
 * `repo` to read the person's repositories), beside the provider's own.
 */
export const moreScopes = (fields: ServiceFields) =>
  String(fields.scopes ?? '')
    .split(/[\s,]+/)
    .filter((scope) => /^[a-z][a-z0-9:_.-]*$/i.test(scope));

type AuthorizeInput = Parameters<OAuthProvider['createAuthorizationURL']>[0];
type CodeInput = Parameters<OAuthProvider['validateAuthorizationCode']>[0];

/** The provider's credentials while it is on, or null. */
export const outsideFields = (app: App, def: OutsideProviderDef) => serviceConfig({ app }, def.id);

/**
 * The sign-in library's provider, reading the credentials at each use (turning it off reaches
 * every server at once). Only the authorization code flow: no ID token sign-in.
 */
export function oauthProviderOf(app: App, def: OutsideProviderDef): OAuthProvider {
  const http = heldHttp(app, def);
  const fieldsNow = async () => {
    const fields = await outsideFields(app, def);
    if (!fields) throw new Error(`${def.id} is off`);
    return fields;
  };
  return {
    id: def.id,
    name: def.name,
    accountSubject: ({ profile }: { profile: { subject: string } }) => profile.subject,
    async createAuthorizationURL({ state, codeVerifier, redirectURI }: AuthorizeInput) {
      const fields = await fieldsNow();
      return def.authorizationUrl({
        clientId: String(fields.clientId ?? ''),
        redirectURI,
        state,
        codeChallenge: createHash('sha256').update(codeVerifier).digest('base64url'),
        scopes: [...def.scopes, ...moreScopes(fields)],
      });
    },
    async validateAuthorizationCode({ code, codeVerifier, redirectURI }: CodeInput) {
      if (!codeVerifier) throw new Error(`${def.id} needs PKCE's verifier`);
      return def.tradeCode(http, await fieldsNow(), { code, redirectURI, codeVerifier });
    },
    async getUserInfo(tokens: OAuth2Tokens) {
      if (!tokens.accessToken) return null;
      const profile = await def.profile(http, tokens.accessToken);
      // No verified email: refused clearly (`?error=outside_email_unverified`, provider-sign-in.ts).
      if (!profile.email) {
        await markUnverified();
        return null;
      }
      return {
        user: {
          name: profile.name,
          email: profile.email,
          ...(profile.image ? { image: profile.image } : {}),
          emailVerified: true,
        },
        data: profile,
      };
    },
    ...(def.refresh
      ? {
          refreshAccessToken: async (refreshToken: string) =>
            // biome-ignore lint/style/noNonNullAssertion: checked just above
            def.refresh!(http, await fieldsNow(), refreshToken),
        }
      : {}),
  } as unknown as OAuthProvider;
}
