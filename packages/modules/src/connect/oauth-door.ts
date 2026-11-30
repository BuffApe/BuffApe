import { MCP_PATH, OAUTH_PREFIXES } from '@buffcore/contracts/connect';
import { type Actor, type App, AppError } from '@buffcore/server';
import { getAuth, twoStepOperator } from '../identity/index.ts';
import { mcpResource, type TokenPayload } from './oauth.ts';
import { liveAccountsOf } from './oauth-members.ts';

/**
 * The machine door `mcp` (CONNECT.md): an MCP client's access token, sent as
 * `Authorization: Bearer sk_oat_…`, signs the request in as the operator who allowed the client,
 * `via: 'mcp'` and naming the client, so the door rules, the dial and the audit apply. The token
 * must be live, bound to this app's MCP server, and its operator still active with two-step
 * sign-in; otherwise the request is refused, on every route, with the challenge that points an MCP
 * client to the metadata (RFC 9728). A members' client's token (the user door) signs in as its
 * member instead, in its grant's one account, while they still belong to it.
 */

/** The member a members' client's token acts as, in its account; null when they left it. */
async function memberThrough(app: App, accountId: string, userId: string, clientId: string) {
  if (!app.product.features.includes('user-door')) return null;
  if (!(await liveAccountsOf(app, userId)).includes(accountId)) return null;
  const actor: Actor = {
    kind: 'member',
    id: userId,
    accountIds: [accountId],
    via: 'mcp',
    credentialId: clientId,
  };
  return actor;
}

/** A token that doesn't work here. One answer for every reason, so it tells a guesser nothing. */
export const tokenInvalid = new AppError({
  code: 'oauth_token_invalid',
  status: 401,
  messageKey: 'connect.errors.tokenInvalid',
});

/** Where an MCP client reads how to sign in: the protected resource's metadata. */
export const resourceMetadataUrl = (app: App) =>
  `${new URL(app.env.APE_API_URL).origin}/.well-known/oauth-protected-resource${MCP_PATH}`;

/**
 * The `WWW-Authenticate` value for a 401 from the MCP server: `/mcp` answers it without a token,
 * and this door with a token that doesn't work (`invalid_token`).
 */
export function mcpChallenge(app: App, error?: 'invalid_token'): string {
  return [
    `Bearer resource_metadata="${resourceMetadataUrl(app)}"`,
    ...(error ? [`error="${error}"`] : []),
  ].join(', ');
}

const bearerToken = (header: string | string[] | undefined) =>
  typeof header === 'string' ? /^Bearer\s+(\S+)\s*$/i.exec(header)?.[1] : undefined;

/** Who the sign-in library says a token is; a token it doesn't know is `active: false`. */
function readToken(app: App, token: string): Promise<TokenPayload> {
  const auth = getAuth(app).api as unknown as {
    mcpAccessToken(input: { body: { token: string } }): Promise<TokenPayload>;
  };
  return auth.mcpAccessToken({ body: { token } });
}

/** The `server.authenticate` hook's part for MCP clients: null when there's no access token. */
export async function authenticateMcp(
  request: { headers: Record<string, string | string[] | undefined> },
  app: App,
  reply?: { header(name: string, value: string[]): unknown },
): Promise<Actor | null> {
  const token = bearerToken(request.headers.authorization);
  if (!token?.startsWith(OAUTH_PREFIXES.accessToken)) return null;
  const refuse = () => {
    reply?.header('www-authenticate', [mcpChallenge(app, 'invalid_token')]);
    return tokenInvalid;
  };
  if (!app.product.features.includes('mcp-server') || token.length > 200) throw refuse();
  const payload = await readToken(app, token);
  const { sub, client_id: clientId } = payload;
  if (!payload.active || payload.aud !== mcpResource(app) || !sub || !clientId) throw refuse();
  if (payload.account_id !== undefined) {
    const member = await memberThrough(app, payload.account_id, sub, clientId);
    if (!member) throw refuse();
    return member;
  }
  const operator = await twoStepOperator(app, sub);
  if (!operator) throw refuse();
  return {
    kind: 'operator',
    id: sub,
    roles: operator.roles,
    ...(operator.locale ? { locale: operator.locale } : {}),
    via: 'mcp',
    credentialId: clientId,
  };
}
