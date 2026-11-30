import { getOAuthProviderApi, oauthProvider } from '@better-auth/oauth-provider';
import { sessionHours, signInSettings } from '@buffcore/config';
import { MCP_PATH, OAUTH_CONSENT_PATH, OAUTH_PREFIXES } from '@buffcore/contracts/connect';
import { decrypt, encrypt } from '@buffcore/db';
import type { App } from '@buffcore/server';
import type { BetterAuthPlugin } from 'better-auth';
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
  isAPIError,
} from 'better-auth/api';
import { z } from 'zod';
import { twoStepOperator, waitsForPasskey } from '../identity/index.ts';
import { oauthModels } from './oauth-entities.ts';
import { audienceOf, forMembers, grantReference, membersRules } from './oauth-members.ts';

/**
 * OAuth 2.1 for MCP clients (CONNECT.md), as plugins of the sign-in library (`identity/auth.ts`
 * adds them with `mcp-server` on). `@better-auth/oauth-provider` is the authorization server; this
 * file only sets it up and adds BuffCore's rules:
 * - authorization code with PKCE (S256) only, clients an Owner registers (no dynamic
 *   registration, and the library's own client routes refuse everyone: `oauth-clients.ts`);
 * - opaque access tokens bound to `<api>/mcp` (RFC 8707), one hour, kept only as hashes; refresh
 *   tokens 30 days; each token ends with the sign-in that allowed it, or when its client is revoked;
 * - only an active operator with two-step sign-in, signed in within their session length, may
 *   allow a client; anyone else is sent to the console page, and their answer is refused;
 * - a members' client (the user door) is the app's instead, a grant one account's
 *   (`oauth-members.ts`).
 */

/** Where identity serves the sign-in library on the API: the issuer is `<api>/v1/auth`. */
export const AUTH_PATH = '/v1/auth';

/** The only scope: a refresh token, so a client keeps working without asking again. */
export const MCP_SCOPES = ['offline_access'];

const api = (app: App) => app.env.APE_API_URL.replace(/\/+$/, '');

/** The resource every MCP client's token is bound to: the app's MCP server. */
export const mcpResource = (app: App) => `${api(app)}${MCP_PATH}`;

export const oauthIssuer = (app: App) => `${api(app)}${AUTH_PATH}`;

/** MikroORM's column names (`requirePKCE` → `require_pkce`). */
const column = (field: string) => field.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();

/** The library's model and field names, as BuffCore's tables and columns (`oauth-entities.ts`). */
const oauthSchema = Object.fromEntries(
  Object.entries(oauthModels).map(([model, entity]) => [
    model,
    {
      modelName: entity.meta.tableName,
      fields: Object.fromEntries(
        Object.keys(entity.meta.properties)
          .filter((field) => field !== 'id')
          .map((field) => [field, column(field)]),
      ),
    },
  ]),
);

/**
 * Whether this sign-in may allow a client: an operator's, within their session length, and not
 * still waiting for a passkey while passkeys are required.
 */
async function mayAllow(app: App, session: { userId: string; createdAt: Date }) {
  const hours = sessionHours(signInSettings(app.product).sessions.operators);
  const age = Date.now() - new Date(session.createdAt).getTime();
  if (hours !== null && age > hours * 3_600_000) return false;
  if (await waitsForPasskey(app, session)) return false;
  return (await twoStepOperator(app, session.userId)) !== null;
}

/** What the library says of an access token (RFC 7662's shape); `active: false` when it's not. */
export interface TokenPayload {
  active: boolean;
  aud?: string | string[];
  sub?: string;
  client_id?: string;
  /** A members' client's: the account its grant is for. */
  account_id?: string;
}

/** BuffCore's rules on the library's paths, and a server-only way to read a token. */
function mcpRules(app: App, provider: ReturnType<typeof oauthProvider>) {
  return {
    id: 'buffcore-mcp-oauth',
    endpoints: {
      /** Not served over HTTP: `oauth-door.ts` asks it who a token is. */
      mcpAccessToken: createAuthEndpoint(
        '/buffcore/mcp-access-token',
        { method: 'POST', body: z.object({ token: z.string() }), metadata: { SERVER_ONLY: true } },
        async (ctx): Promise<TokenPayload> => {
          try {
            const oauth = getOAuthProviderApi(ctx, provider.options);
            const payload: unknown = await oauth.validateAccessToken(ctx.body.token);
            return payload as TokenPayload;
          } catch (error) {
            // The library answers a token it doesn't know with its errors (of two classes).
            if (isAPIError(error)) return { active: false };
            throw error;
          }
        },
      ),
    },
    hooks: {
      before: [
        {
          // The answer on the consent page is an operator's, freshly signed in.
          matcher: (ctx) => ctx.path === '/oauth2/consent',
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getSessionFromCtx(ctx);
            if (!session || (await forMembers(app)) || (await mayAllow(app, session.session))) {
              return;
            }
            throw new APIError('FORBIDDEN', {
              code: 'NOT_AN_OPERATOR',
              message:
                'Only staff signed in with their password and authenticator app can allow this.',
            });
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

/** The sign-in library's plugins for OAuth: none unless `mcp-server` is on. */
export function mcpOAuth(app: App): BetterAuthPlugin[] {
  if (!app.product.features.includes('mcp-server')) return [];
  const page = `${app.env.APE_ADMIN_URL.replace(/\/+$/, '')}${OAUTH_CONSENT_PATH}`;
  const provider = oauthProvider({
    schema: oauthSchema,
    scopes: MCP_SCOPES,
    resources: [mcpResource(app)],
    // One resource, so any registered client may ask for it.
    enforcePerClientResources: false,
    grantTypes: ['authorization_code', 'refresh_token'],
    accessTokenExpiresIn: 3_600,
    refreshTokenExpiresIn: 30 * 86_400,
    // Opaque tokens, looked up on each request, so revoking works at once. The library then keeps
    // client secrets encrypted rather than hashed: BuffCore's field key does it.
    disableJwtPlugin: true,
    storeClientSecret: {
      encrypt: async (secret) => encrypt(secret),
      decrypt: async (stored) => decrypt(stored),
    },
    prefix: {
      opaqueAccessToken: OAUTH_PREFIXES.accessToken,
      refreshToken: OAUTH_PREFIXES.refreshToken,
      clientSecret: OAUTH_PREFIXES.clientSecret,
    },
    // Clients are registered by an Owner in Admin › API keys, never through the library's routes.
    allowDynamicClientRegistration: false,
    clientPrivileges: () => false,
    loginPage: page,
    consentPage: page,
    // A sign-in that may not allow a client (not an operator's, or too old) goes to the console
    // page, which signs the person in again, instead of getting a code from an earlier consent.
    postLogin: {
      page,
      // A members' client's grant is one account's; an operators' has none. Its person is never
      // sent to the console.
      consentReferenceId: ({ user }) => (user ? grantReference(app, user.id) : undefined),
      shouldRedirect: async ({ user, session }) =>
        !(await forMembers(app)) &&
        !(await mayAllow(app, { userId: user.id, createdAt: session.createdAt })),
    },
    // A members' client's token says the account it acts in.
    customAccessTokenClaims: ({ referenceId, metadata }) =>
      referenceId && audienceOf(metadata) === 'members' ? { account_id: referenceId } : {},
  });
  return [provider, mcpRules(app, provider), membersRules(app)];
}
