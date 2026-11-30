import { createHash, randomBytes } from 'node:crypto';
import {
  type ApiKeyKind,
  type ApiKey as ApiKeyView,
  createApiKey,
  KEY_PREFIXES,
  listApiKeys,
  type NewApiKey,
  revokeApiKey,
} from '@buffcore/contracts/connect';
import type { InferEntity } from '@buffcore/db';
import { type Actor, AppError, type Ctx, forbidden, handle, notFound } from '@buffcore/server';
import { activeOperators, availableRoles } from '../identity/index.ts';
import { ApiKey } from './entities.ts';

/**
 * API keys and gateway keys (CONNECT.md): an Owner makes one, sees it once, and may revoke it. Only
 * its SHA-256 hash is kept. A key belongs to the operator who made it and never carries a role
 * they no longer hold (`carriedRoles`), so disabling an operator stops their keys. `key-auth.ts`
 * signs requests in with them.
 */

const DAY_MS = 86_400_000;
/** Random characters kept in `prefix` after the kind's beginning: enough to tell keys apart. */
const SHOWN = 6;

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

/**
 * The roles a key carries now, given its operator's (`held`, null when the operator is disabled
 * or gone): an API key's own that the operator still holds (an Owner holds every role), a gateway
 * key none while its operator is an Owner. Null when it can't be used.
 */
export function carriedRoles(
  kind: ApiKeyKind,
  roles: readonly string[],
  held: readonly string[] | null,
): string[] | null {
  if (!held) return null;
  const owner = held.includes('owner');
  if (kind === 'gateway') return owner ? [] : null;
  const carried = owner ? [...roles] : roles.filter((role) => held.includes(role));
  return carried.length > 0 ? carried : null;
}

type Key = InferEntity<typeof ApiKey>;

/** Whether a key works now: the same rules `key-auth.ts` applies to each request. */
function statusOf(key: Key, held: readonly string[] | null): ApiKeyView['status'] {
  if (key.revokedAt) return 'revoked';
  if (key.expiresAt.getTime() <= Date.now()) return 'expired';
  return carriedRoles(key.kind, key.roles, held) ? 'active' : 'inactive';
}

function toView(key: Key, held: readonly string[] | null): ApiKeyView {
  return {
    id: key.id,
    kind: key.kind,
    name: key.name,
    prefix: key.prefix,
    operatorId: key.operatorId,
    roles: [...key.roles],
    status: statusOf(key, held),
    createdAt: key.createdAt.toISOString(),
    expiresAt: key.expiresAt.toISOString(),
    lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    revokedAt: key.revokedAt?.toISOString() ?? null,
  };
}

/** The keys' routes answer only with `api-keys` on (`connect` also serves `mcp-server`). */
function requireKeys(ctx: Ctx): void {
  if (!ctx.app.product.features.includes('api-keys')) throw notFound();
}

/** The roles of active operators, by user ID. */
async function heldRoles(ctx: Ctx, userIds: readonly string[]): Promise<Map<string, string[]>> {
  const operators = await activeOperators(ctx.em, { userIds });
  return new Map(operators.map((o) => [o.userId, o.roles]));
}

/**
 * What a new key may carry: only roles that exist here, each one its maker holds; a gateway key
 * (with `ai-gateway`) only from an Owner.
 */
function checkRoles(ctx: Ctx, maker: Actor, kind: ApiKeyKind, asked: readonly string[]): string[] {
  if (kind === 'gateway' && !ctx.app.product.features.includes('ai-gateway')) {
    throw notFound({ feature: 'ai-gateway' });
  }
  const roles = [...new Set(asked)];
  const known = availableRoles(ctx);
  const unknown = roles.filter((role) => !known.includes(role));
  if (unknown.length > 0) {
    throw new AppError('validation_failed', { unknownRoles: unknown, roles: known });
  }
  const carried = carriedRoles(kind, roles, maker.roles ?? []);
  if (!carried) throw forbidden(kind === 'gateway' ? { needs: ['owner'] } : { beyond: roles });
  const beyond = roles.filter((role) => !carried.includes(role));
  if (beyond.length > 0) throw forbidden({ beyond });
  return roles;
}

type KeyInput =
  | { kind: 'api'; name: string; roles: string[]; expiresInDays: number }
  | { kind: 'gateway'; name: string; expiresInDays: number };

/** Make a key for the operator asking: the answer holds the key itself, which nothing keeps. */
export async function createKey(ctx: Ctx, input: KeyInput): Promise<NewApiKey> {
  requireKeys(ctx);
  const maker = ctx.actor;
  if (maker?.kind !== 'operator') throw forbidden();
  const roles = checkRoles(ctx, maker, input.kind, input.kind === 'api' ? input.roles : []);
  const begins = KEY_PREFIXES[input.kind];
  const secret = `${begins}${randomBytes(32).toString('hex')}`;
  const key = ctx.em.create(ApiKey, {
    kind: input.kind,
    name: input.name,
    prefix: secret.slice(0, begins.length + SHOWN),
    keyHash: hashKey(secret),
    operatorId: maker.id,
    roles,
    expiresAt: new Date(Date.now() + input.expiresInDays * DAY_MS),
  });
  await ctx.em.flush();
  return { key: toView(key, maker.roles ?? []), secret };
}

/** Every key, newest first, with whether it works now. */
export async function listKeys(ctx: Ctx): Promise<{ items: ApiKeyView[] }> {
  requireKeys(ctx);
  const keys = await ctx.em.find(ApiKey, {}, { orderBy: { id: 'desc' } });
  const held = await heldRoles(
    ctx,
    keys.map((k) => k.operatorId),
  );
  return { items: keys.map((k) => toView(k, held.get(k.operatorId) ?? null)) };
}

/** Revoke a key at once: its next request is refused. A second revoke keeps the first time. */
export async function revokeKey(ctx: Ctx, keyId: string): Promise<ApiKeyView> {
  requireKeys(ctx);
  const key = await ctx.em.findOne(ApiKey, { id: keyId });
  if (!key) throw notFound();
  key.revokedAt ??= new Date();
  await ctx.em.flush();
  const held = await heldRoles(ctx, [key.operatorId]);
  return toView(key, held.get(key.operatorId) ?? null);
}

/** Admin › API keys: Owner only; creating and revoking are always a person's, and audited. */
export const keyRoutes = [
  handle(listApiKeys, (_req, ctx) => listKeys(ctx)),
  handle(createApiKey, ({ body }, ctx) => createKey(ctx, body)),
  handle(revokeApiKey, ({ params }, ctx) => revokeKey(ctx, params.keyId)),
];
