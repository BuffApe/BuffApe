import { randomBytes } from 'node:crypto';
import {
  type ClientAudience,
  createMcpClient,
  listMcpClients,
  type McpClient as McpClientView,
  type NewMcpClient,
  OAUTH_PREFIXES,
  revokeMcpClient,
} from '@buffcore/contracts/connect';
import { encrypt, type InferEntity, uuidv7 } from '@buffcore/db';
import { AppError, type Ctx, forbidden, handle, notFound } from '@buffcore/server';
import { IDENTITY_SQL } from '../identity/index.ts';
import { MCP_SCOPES } from './oauth.ts';
import { OAuthClient } from './oauth-entities.ts';
import { audienceOf } from './oauth-members.ts';

/**
 * Admin › API keys' MCP clients (CONNECT.md): an Owner registers a client with a name, its
 * redirect URLs and whom it acts for (operators, or with `user-door` members, kept in its
 * metadata) and sees its secret once (kept encrypted, as the sign-in library needs to compare
 * it), lists clients, and revokes one, which stops every token of its at once. Clients use the
 * authorization code with PKCE (S256), and send their secret with HTTP Basic at the token endpoint.
 */

type Client = InferEntity<typeof OAuthClient>;

/** The clients' routes answer only with `mcp-server` on (`connect` also serves `api-keys`). */
function requireMcp(ctx: Ctx): void {
  if (!ctx.app.product.features.includes('mcp-server')) throw notFound();
}

/** People each client can act for now: a live token of theirs whose sign-in hasn't ended. */
async function grantsByClient(ctx: Ctx): Promise<Map<string, number>> {
  const rows = await ctx.em.execute<{ client_id: string; people: string }[]>(
    `select t.client_id, count(distinct t.user_id) as people
     from (
       select client_id, user_id, session_id from oauth_access_tokens
       where revoked is null and expires_at > now()
       union all
       select client_id, user_id, session_id from oauth_refresh_tokens
       where revoked is null and expires_at > now()
     ) t
     join ${IDENTITY_SQL.liveSessions} s on s.id = t.session_id
     group by t.client_id`,
  );
  return new Map(rows.map((r) => [r.client_id, Number(r.people)]));
}

function toView(client: Client, grants: Map<string, number>): McpClientView {
  const createdAt = client.createdAt ?? new Date(0);
  return {
    id: client.id,
    name: client.name ?? '',
    audience: audienceOf(client.metadata),
    redirectUris: [...client.redirectUris],
    createdBy: client.userId ?? '',
    createdAt: createdAt.toISOString(),
    grants: client.disabled ? 0 : (grants.get(client.clientId) ?? 0),
    revokedAt: client.disabled ? (client.updatedAt ?? createdAt).toISOString() : null,
  };
}

/** Every client, newest first. */
export async function listClients(ctx: Ctx): Promise<{ items: McpClientView[] }> {
  requireMcp(ctx);
  const clients = await ctx.em.find(OAuthClient, {}, { orderBy: { createdAt: 'desc' } });
  const grants = await grantsByClient(ctx);
  return { items: clients.map((c) => toView(c, grants)) };
}

/**
 * Register a client for the Owner asking. Its ID is its record's, and the answer holds its secret,
 * which nothing keeps in the clear.
 */
export async function createClient(
  ctx: Ctx,
  input: { name: string; redirectUris: string[]; audience?: ClientAudience },
): Promise<NewMcpClient> {
  requireMcp(ctx);
  const maker = ctx.actor;
  if (maker?.kind !== 'operator') throw forbidden();
  const audience = input.audience ?? 'operators';
  if (audience === 'members' && !ctx.app.product.features.includes('user-door')) {
    throw new AppError('validation_failed', { audience: 'user-door is off' });
  }
  const id = uuidv7();
  const secret = randomBytes(32).toString('base64url');
  const now = new Date();
  const client = ctx.em.create(OAuthClient, {
    id,
    clientId: id,
    clientSecret: encrypt(secret),
    disabled: false,
    name: input.name,
    redirectUris: [...new Set(input.redirectUris)],
    userId: maker.id,
    scopes: [...MCP_SCOPES],
    clientCredentialsScopes: [],
    tokenEndpointAuthMethod: 'client_secret_basic',
    grantTypes: ['authorization_code', 'refresh_token'],
    responseTypes: ['code'],
    requirePKCE: true,
    metadata: { audience },
    createdAt: now,
    updatedAt: now,
  });
  await ctx.em.flush();
  return { client: toView(client, new Map()), secret: `${OAUTH_PREFIXES.clientSecret}${secret}` };
}

/** Revoke a client at once: the sign-in library refuses a disabled client's every token. */
export async function revokeClient(ctx: Ctx, clientId: string): Promise<McpClientView> {
  requireMcp(ctx);
  const client = await ctx.em.findOne(OAuthClient, { id: clientId });
  if (!client) throw notFound();
  if (!client.disabled) {
    client.disabled = true;
    client.updatedAt = new Date();
    await ctx.em.flush();
  }
  return toView(client, new Map());
}

/** Admin › API keys: Owner only; registering and revoking are always a person's, and audited. */
export const clientRoutes = [
  handle(listMcpClients, (_req, ctx) => listClients(ctx)),
  handle(createMcpClient, ({ body }, ctx) => createClient(ctx, body)),
  handle(revokeMcpClient, ({ params }, ctx) => revokeClient(ctx, params.clientId)),
];
