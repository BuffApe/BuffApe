import { z } from 'zod';
import { ok, zId } from '../common.ts';
import { route } from '../route.ts';

/**
 * The user door (`connect`, the `user-door` feature, CONNECT.md), re-exported from
 * `@buffcore/contracts/connect`: a member's own AI clients and API keys, each in one account they
 * belong to, and the calls those ask first, which the member answers in the app. None is offered
 * to machines: a client or a key never manages the door itself.
 */

/** How a member's API key begins (`x-api-key`), so people and secret scanners can tell one. */
export const MEMBER_KEY_PREFIX = 'sk_mb_';

const account = z.object({ accountId: zId });

/** An AI client the member allowed in this account (ClientsView's `AiClient`). */
export const AiClientGrant = z.object({
  /** The client's ID. */
  id: zId,
  name: z.string(),
  /** Every account the member allowed it in, by name. */
  accounts: z.array(z.string()),
  /** When they allowed it here. */
  connectedAt: z.iso.datetime(),
  /** When it last got a token to act as them here; null when it hasn't yet. */
  lastActedAt: z.iso.datetime().nullable(),
});
export type AiClientGrant = z.infer<typeof AiClientGrant>;

export const listMyAiClients = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/ai-clients',
  params: account,
  response: z.object({ items: z.array(AiClientGrant) }),
  name: 'list_my_ai_clients',
  description: 'The AI clients you allowed to act for you in this account, newest first.',
  closedBecause: 'A person manages their own machine access',
});

export const revokeMyAiClient = route({
  method: 'DELETE',
  path: '/v1/accounts/:accountId/ai-clients/:clientId',
  params: account.extend({ clientId: zId }),
  response: ok,
  name: 'revoke_my_ai_client',
  action: { risk: 'low', alwaysHuman: true },
  description:
    'Disconnect an AI client from this account: its tokens here stop at once, and it asks again to come back.',
  closedBecause: 'A person manages their own machine access',
});

/** A member's API key (KeysView's `MemberKey`); the key itself is never shown again. */
export const MemberKey = z.object({
  id: zId,
  name: z.string(),
  /** Its first characters, to tell keys apart; never enough to use it. */
  prefix: z.string(),
  expiresAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
});
export type MemberKey = z.infer<typeof MemberKey>;

export const listMyKeys = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/keys',
  params: account,
  response: z.object({ items: z.array(MemberKey) }),
  name: 'list_my_keys',
  description: 'Your API keys for this account that are not revoked, newest first.',
  closedBecause: 'A person manages their own machine access',
});

export const createMyKey = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/keys',
  params: account,
  body: z.object({
    name: z.string().trim().min(1).max(60),
    expiresInDays: z.number().int().min(1).max(365),
  }),
  response: z.object({ key: MemberKey, secret: z.string() }),
  name: 'create_my_key',
  action: { risk: 'high', alwaysHuman: true },
  noReplay: true,
  description:
    'Make an API key that acts as you in this account. The answer holds the key, shown once; only its hash is kept.',
  closedBecause: 'A person manages their own machine access',
});

export const revokeMyKey = route({
  method: 'DELETE',
  path: '/v1/accounts/:accountId/keys/:keyId',
  params: account.extend({ keyId: zId }),
  response: ok,
  name: 'revoke_my_key',
  action: { risk: 'low', alwaysHuman: true },
  description: 'Revoke one of your API keys for this account: it stops working at once.',
  closedBecause: 'A person manages their own machine access',
});

/** A call your AI client or key asked first, waiting for you. */
export const MemberAsk = z.object({
  id: zId,
  displayId: z.string(),
  /** The action, `<package>.<name>`, and its title in your language. */
  action: z.string(),
  title: z.string(),
  /** The AI client's name, or the key's. */
  by: z.string(),
  via: z.enum(['mcp', 'api-key']),
  accountId: zId.nullable(),
  createdAt: z.iso.datetime(),
});
export type MemberAsk = z.infer<typeof MemberAsk>;

export const listMyAsks = route({
  method: 'GET',
  path: '/v1/me/asks',
  person: true,
  response: z.object({ items: z.array(MemberAsk) }),
  name: 'list_my_asks',
  description: 'The calls your AI clients and keys asked first, waiting for you, oldest first.',
  closedBecause: 'A person manages their own machine access',
});

const ask = z.object({ itemId: zId });

export const approveMyAsk = route({
  method: 'POST',
  path: '/v1/me/asks/:itemId/approve',
  person: true,
  params: ask,
  response: z.object({ resolution: z.literal('approved') }),
  name: 'approve_my_ask',
  action: { risk: 'high', alwaysHuman: true },
  description:
    'Approve a call your AI client or key asked first: it runs once, as you through it, and the audit names both. If it fails, it stays open.',
  closedBecause: 'A person manages their own machine access',
});

export const declineMyAsk = route({
  method: 'POST',
  path: '/v1/me/asks/:itemId/decline',
  person: true,
  params: ask,
  response: z.object({ resolution: z.literal('rejected') }),
  name: 'decline_my_ask',
  action: { risk: 'low', alwaysHuman: true },
  description: 'Decline a call your AI client or key asked first: it never runs.',
  closedBecause: 'A person manages their own machine access',
});
