import { z } from 'zod';
import { zId } from '../common.ts';
import { route } from '../route.ts';

/**
 * API keys and gateway keys (`connect`, CONNECT.md), re-exported from `@buffcore/contracts/connect`.
 * Both are an operator's, made by an Owner, shown once and kept only as a hash. An API key signs
 * requests as a `client` with a subset of its operator's roles; a gateway key reaches only the AI
 * gateway (the `ai-gateway` feature).
 */

/** The header an API key travels in. Never logged. */
export const API_KEY_HEADER = 'x-api-key';

/**
 * The AI gateway's base URL. A gateway key works only on its routes, sent as
 * `Authorization: Bearer <key>` as OpenAI clients send theirs; an API key never does.
 */
export const GATEWAY_PATH = '/v1/gateway';

/** How each kind of key begins, so people and secret scanners can tell one (logs scrub `sk_…`). */
export const KEY_PREFIXES = { api: 'sk_api_', gateway: 'sk_gw_' } as const;

export const API_KEY_KINDS = ['api', 'gateway'] as const;
export type ApiKeyKind = (typeof API_KEY_KINDS)[number];

/** A key as the Owner sees it in Admin › API keys. The key itself is never shown again. */
export const ApiKey = z.object({
  id: zId,
  kind: z.enum(API_KEY_KINDS),
  name: z.string(),
  /** The key's first characters, to tell keys apart; never enough to use it. */
  prefix: z.string(),
  /** The operator it belongs to, who made it. It never carries a role they no longer hold. */
  operatorId: zId,
  /** An API key's roles, given at creation (a subset of its operator's); none for a gateway key. */
  roles: z.array(z.string()),
  /**
   * Whether it works now. `inactive`: its operator is disabled or no longer holds any of its
   * roles (a gateway key's is no longer an Owner).
   */
  status: z.enum(['active', 'expired', 'revoked', 'inactive']),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  /** To the minute. */
  lastUsedAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
});
export type ApiKey = z.infer<typeof ApiKey>;

/** A new key and the key itself, shown once. */
export const NewApiKey = z.object({ key: ApiKey, secret: z.string() });
export type NewApiKey = z.infer<typeof NewApiKey>;

const keyName = z.string().trim().min(1).max(60);
/** 90 days by default, a year at most. */
const expiresInDays = z.number().int().min(1).max(365).default(90);

export const listApiKeys = route({
  method: 'GET',
  path: '/v1/admin/api-keys',
  response: z.object({ items: z.array(ApiKey) }),
  roles: ['owner'],
  name: 'list_keys',
  description: 'API keys and gateway keys, newest first, with whether each works now.',
  closedBecause: "An operator's console action",
});

export const createApiKey = route({
  method: 'POST',
  path: '/v1/admin/api-keys',
  body: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('api'),
      name: keyName,
      roles: z.array(z.string().min(1)).min(1).max(20),
      expiresInDays,
    }),
    z.object({ kind: z.literal('gateway'), name: keyName, expiresInDays }),
  ]),
  response: NewApiKey,
  roles: ['owner'],
  name: 'create_key',
  action: { risk: 'high', alwaysHuman: true },
  noReplay: true,
  description:
    "Make a key. An API key carries the roles given, each one the operator holds; a gateway key (with ai-gateway) reaches only the AI gateway. The answer holds the key, shown once; it's stored only as a hash.",
  closedBecause: "An operator's console action",
});

export const revokeApiKey = route({
  method: 'POST',
  path: '/v1/admin/api-keys/:keyId/revoke',
  params: z.object({ keyId: zId }),
  response: ApiKey,
  roles: ['owner'],
  name: 'revoke_key',
  action: { risk: 'high', alwaysHuman: true },
  description: 'Revoke a key: its next request is refused. Revoking it again changes nothing.',
  closedBecause: "An operator's console action",
});
