import { z } from 'zod';
import { zId } from '../common.ts';
import { route } from '../route.ts';

/**
 * OAuth clients for MCP clients (`connect`, the `mcp-server` feature, CONNECT.md), re-exported from
 * `@buffcore/contracts/connect`. An Owner registers each client (a name and its redirect URLs) and
 * sees its secret once; an operator signs in with password and authenticator and allows it on the
 * console's consent page; the client then acts as that operator through the machine door `mcp`.
 */

/** The app's MCP server, on the API: the resource every MCP client's token is bound to. */
export const MCP_PATH = '/mcp';

/**
 * The console page the sign-in library sends a person to, with the signed request in its query:
 * the person signs in (password and authenticator), then allows the client or denies it.
 */
export const OAUTH_CONSENT_PATH = '/oauth/consent';

/** How OAuth secrets begin, so people and secret scanners can tell them (logs scrub `sk_…`). */
export const OAUTH_PREFIXES = {
  accessToken: 'sk_oat_',
  refreshToken: 'sk_ort_',
  clientSecret: 'sk_ocs_',
} as const;

/**
 * Who a client acts for: operators (it signs in on the console), or members (the `user-door`
 * feature: it signs in on the app, in one account). A client never gets a token for the other.
 */
export const CLIENT_AUDIENCES = ['operators', 'members'] as const;
export type ClientAudience = (typeof CLIENT_AUDIENCES)[number];

/** An MCP client as the Owner sees it in Admin › API keys. Its secret is never shown again. */
export const McpClient = z.object({
  /** The client's ID: what the MCP client is configured with, and what the audit names. */
  id: zId,
  name: z.string(),
  audience: z.enum(CLIENT_AUDIENCES),
  redirectUris: z.array(z.string()),
  /** The Owner who registered it (an operator's user ID). */
  createdBy: zId,
  createdAt: z.iso.datetime(),
  /** People it can act for now: each with a live token whose sign-in hasn't ended. */
  grants: z.number().int(),
  revokedAt: z.iso.datetime().nullable(),
});
export type McpClient = z.infer<typeof McpClient>;

/** A new client and its secret, shown once. */
export const NewMcpClient = z.object({ client: McpClient, secret: z.string() });
export type NewMcpClient = z.infer<typeof NewMcpClient>;

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Where a client may be sent back to: `https`, or `http` on this computer (an app on the person's
 * machine, whose port may change); never with a fragment or credentials.
 */
export function isRedirectUri(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (value.includes('#') || url.username || url.password) return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname));
}

const redirectUri = z
  .string()
  .trim()
  .max(500)
  .refine(isRedirectUri, 'an https URL, or http on localhost');

export const listMcpClients = route({
  method: 'GET',
  path: '/v1/admin/mcp-clients',
  response: z.object({ items: z.array(McpClient) }),
  roles: ['owner'],
  name: 'list_clients',
  description:
    'MCP clients registered for OAuth, newest first, with how many people each can act for now.',
  closedBecause: "An operator's console action",
});

export const createMcpClient = route({
  method: 'POST',
  path: '/v1/admin/mcp-clients',
  body: z.object({
    name: z.string().trim().min(1).max(60),
    redirectUris: z.array(redirectUri).min(1).max(10),
    /** `members` only with `user-door` on. */
    audience: z.enum(CLIENT_AUDIENCES).default('operators'),
  }),
  response: NewMcpClient,
  roles: ['owner'],
  name: 'create_client',
  action: { risk: 'high', alwaysHuman: true },
  noReplay: true,
  description:
    'Register an MCP client for OAuth (authorization code with PKCE). The answer holds its secret, shown once; it is stored encrypted.',
  closedBecause: "An operator's console action",
});

export const revokeMcpClient = route({
  method: 'POST',
  path: '/v1/admin/mcp-clients/:clientId/revoke',
  params: z.object({ clientId: zId }),
  response: McpClient,
  roles: ['owner'],
  name: 'revoke_client',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "Revoke an MCP client: every token of its stops at once and it can't be allowed again. Revoking it again changes nothing.",
  closedBecause: "An operator's console action",
});
