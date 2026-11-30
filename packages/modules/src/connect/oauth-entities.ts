import { defineEntity, p, primaryId } from '@buffcore/db';

/**
 * The OAuth provider's tables (`@better-auth/oauth-provider`, CONNECT.md), in BuffCore's snake_case:
 * the sign-in library reads and writes them (`oauthSchema` maps its names to these), BuffCore reads
 * clients for Admin › API keys and writes one when an Owner registers it (`oauth-clients.ts`). A
 * test checks they are what the library expects. Lists are jsonb, as the library stores them.
 * Columns BuffCore doesn't use are kept: the library selects them.
 */

const list = () => p.json<string[]>();

/** A registered client. Revoking sets `disabled` (and `updatedAt`, when): nothing else edits it. */
export const OAuthClient = defineEntity({
  name: 'OAuthClient',
  tableName: 'oauth_clients',
  properties: {
    id: primaryId(),
    clientId: p.text().unique(),
    /** Encrypted with APE_ENCRYPTION_KEY: the library compares a presented secret with it. */
    clientSecret: p.text().nullable(),
    clientDiscoveryId: p.text().nullable(),
    disabled: p.boolean().nullable(),
    skipConsent: p.boolean().nullable(),
    enableEndSession: p.boolean().nullable(),
    subjectType: p.text().nullable(),
    scopes: list().nullable(),
    clientCredentialsScopes: list().nullable(),
    /** The Owner who registered it. */
    userId: p.uuid().nullable().index(),
    createdAt: p.datetime().nullable(),
    updatedAt: p.datetime().nullable(),
    name: p.text().nullable(),
    uri: p.text().nullable(),
    icon: p.text().nullable(),
    contacts: list().nullable(),
    tos: p.text().nullable(),
    policy: p.text().nullable(),
    softwareId: p.text().nullable(),
    softwareVersion: p.text().nullable(),
    softwareStatement: p.text().nullable(),
    redirectUris: list(),
    postLogoutRedirectUris: list().nullable(),
    backchannelLogoutUri: p.text().nullable(),
    backchannelLogoutSessionRequired: p.boolean().nullable(),
    tokenEndpointAuthMethod: p.text().nullable(),
    applicationType: p.text().nullable(),
    jwks: p.text().nullable(),
    jwksUri: p.text().nullable(),
    grantTypes: list().nullable(),
    responseTypes: list().nullable(),
    requirePKCE: p.boolean().nullable(),
    dpopBoundAccessTokens: p.boolean().nullable(),
    referenceId: p.text().nullable(),
    metadata: p.json<Record<string, unknown>>().nullable(),
  },
});

/** A protected resource tokens are issued for: the app's MCP server, `<api>/mcp`. */
export const OAuthResource = defineEntity({
  name: 'OAuthResource',
  tableName: 'oauth_resources',
  properties: {
    id: primaryId(),
    identifier: p.text().unique(),
    name: p.text(),
    accessTokenTtl: p.integer().nullable(),
    refreshTokenTtl: p.integer().nullable(),
    signingAlgorithm: p.text().nullable(),
    signingKeyId: p.text().nullable(),
    allowedScopes: list().nullable(),
    customClaims: p.json<Record<string, unknown>>().nullable(),
    dpopBoundAccessTokensRequired: p.boolean().nullable(),
    disabled: p.boolean().nullable(),
    createdAt: p.datetime().nullable(),
    updatedAt: p.datetime().nullable(),
    policyVersion: p.integer().nullable(),
    metadata: p.json<Record<string, unknown>>().nullable(),
  },
});

/** Which clients may ask for which resources: unused while every client may ask for the one. */
export const OAuthClientResource = defineEntity({
  name: 'OAuthClientResource',
  tableName: 'oauth_client_resources',
  uniques: [
    {
      name: 'oauth_client_resources_client_id_resource_id_uidx',
      properties: ['clientId', 'resourceId'],
    },
  ],
  properties: {
    id: primaryId(),
    clientId: p.text().index(),
    resourceId: p.text().index(),
    metadata: p.json<Record<string, unknown>>().nullable(),
    createdAt: p.datetime().nullable(),
  },
});

/** Columns a token row shares with a refresh token's; tokens are kept only as hashes. */
const grant = () => ({
  id: primaryId(),
  clientId: p.text().index(),
  /** The sign-in that allowed it: ending that sign-in ends the token. */
  sessionId: p.uuid().nullable().index(),
  referenceId: p.text().nullable(),
  authorizationCodeId: p.text().nullable().index(),
  resources: list().nullable(),
  requestedUserInfoClaims: list().nullable(),
  expiresAt: p.datetime(),
  createdAt: p.datetime(),
  revoked: p.datetime().nullable(),
  confirmation: p.json<Record<string, unknown>>().nullable(),
  scopes: list(),
});

export const OAuthRefreshToken = defineEntity({
  name: 'OAuthRefreshToken',
  tableName: 'oauth_refresh_tokens',
  properties: {
    ...grant(),
    token: p.text().unique(),
    userId: p.uuid().index(),
    rotatedAt: p.datetime().nullable(),
    rotationReplayResponse: p.text().nullable(),
    rotationReplayExpiresAt: p.datetime().nullable(),
    authTime: p.datetime().nullable(),
  },
});

export const OAuthAccessToken = defineEntity({
  name: 'OAuthAccessToken',
  tableName: 'oauth_access_tokens',
  properties: {
    ...grant(),
    token: p.text().unique(),
    userId: p.uuid().nullable().index(),
    refreshId: p.uuid().nullable().index(),
  },
});

/** A person's allowing a client: asked again whenever their sign-in isn't fresh. */
export const OAuthConsent = defineEntity({
  name: 'OAuthConsent',
  tableName: 'oauth_consents',
  properties: {
    id: primaryId(),
    clientId: p.text().index(),
    userId: p.uuid().nullable().index(),
    referenceId: p.text().nullable(),
    resources: list().nullable(),
    requestedUserInfoClaims: list().nullable(),
    scopes: list(),
    createdAt: p.datetime(),
    updatedAt: p.datetime(),
  },
});

/** Used client assertions (`private_key_jwt`, which no client here uses); the ID is a digest. */
export const OAuthClientAssertion = defineEntity({
  name: 'OAuthClientAssertion',
  tableName: 'oauth_client_assertions',
  properties: {
    id: p.text().primary(),
    expiresAt: p.datetime(),
  },
});

/** The sign-in library's model names, each with its table's entity. */
export const oauthModels = {
  oauthClient: OAuthClient,
  oauthResource: OAuthResource,
  oauthClientResource: OAuthClientResource,
  oauthRefreshToken: OAuthRefreshToken,
  oauthAccessToken: OAuthAccessToken,
  oauthConsent: OAuthConsent,
  oauthClientAssertion: OAuthClientAssertion,
};

export const oauthEntities = Object.values(oauthModels);
