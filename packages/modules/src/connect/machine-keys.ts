import { randomBytes } from 'node:crypto';
import type { InferEntity } from '@buffcore/db';
import {
  type Actor,
  AppError,
  type Ctx,
  forbidden,
  notFound,
  type Subject,
} from '@buffcore/server';
import { z } from 'zod';
import { actorKinds, findAccount, onMovePart, type PartMove, parts } from '../identity/index.ts';
import { hashKey } from './api-keys.ts';
import { MachineKeyEntity } from './entities.ts';

/**
 * Machine keys (CONNECT.md, the `machine-keys` feature): a key an account holds for the machines
 * of one of its parts (a project's servers), made by a product's or an extension's own route,
 * shown once and kept only as its hash in `machine_keys`, revocable, each made and revoked with
 * one audit row. A request with one (`x-machine-key`, `key-auth.ts`) is a closed `machine` actor:
 * it acts for that account, within that part, and reaches only routes that name the kind. The
 * kind says nothing of how rules read it, so they read it as a machine: its call to an action
 * waits for a person unless a rule lets machines run it, and its writes are audited.
 */

export const MACHINE_KEY_HEADER = 'x-machine-key';
export const MACHINE_KEY_PREFIX = 'sk_mc_';
/** The actor kind a machine key signs in as. */
export const MACHINE = 'machine';

const DAY_MS = 86_400_000;
/** Random characters kept in `prefix` after `sk_mc_`: enough to tell keys apart. */
const SHOWN = 6;

/** Contributed only with `machine-keys` on (`connectModule({ machineKeys })`). */
export const machineKind = actorKinds.add({
  [MACHINE]: {
    description:
      "A machine signed in with a key: either an account's part machine on routes that name it, or a product-held or account-held intake machine confined to one extension's marked routes. Extensions can queue signed webhooks through their allowed hosts.",
    header: MACHINE_KEY_HEADER,
  },
});

export interface MachineKey {
  id: string;
  name: string;
  /** The key's first characters, to tell keys apart. */
  prefix: string;
  accountId: string;
  /** The one part of the account it acts in, e.g. { type: 'project', id }. */
  part: Subject;
  status: 'active' | 'expired' | 'revoked';
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

/** What `machineOf` reads from the actor: the part, set when `key-auth.ts` signed it in. */
interface Claims {
  part: Subject;
  extension?: string;
}

/** The actor a live machine key signs a request in as. */
export const machineActor = (keyId: string, accountId: string, part: Subject): Actor => ({
  kind: MACHINE,
  id: keyId,
  accountId,
  claims: { part: { type: part.type, id: part.id } } satisfies Claims,
});

type Key = InferEntity<typeof MachineKeyEntity>;

function toMachineKey(key: Key): MachineKey {
  if (!key.accountId || key.extension) throw new Error('Expected an account-held part key');
  const now = Date.now();
  return {
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    accountId: key.accountId,
    part: { type: key.partType, id: key.partId },
    status: key.revokedAt ? 'revoked' : key.expiresAt.getTime() <= now ? 'expired' : 'active',
    createdAt: key.createdAt.toISOString(),
    expiresAt: key.expiresAt.toISOString(),
    lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    revokedAt: key.revokedAt?.toISOString() ?? null,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Machine keys answer only with `machine-keys` on. */
export function requireMachineKeys(ctx: Ctx): void {
  if (!ctx.app.product.features.includes('machine-keys')) {
    throw notFound({ feature: 'machine-keys' });
  }
}

/** The live account a part is in: the account itself, or what the part's package says. */
async function liveAccountOf(ctx: Ctx, part: Subject): Promise<string> {
  const accountId =
    part.type === 'account'
      ? part.id
      : await (parts.entries(ctx.app).get(part.type)?.accountOf(ctx, part.id) ?? null);
  const found =
    accountId && UUID.test(accountId) ? await findAccount(ctx.em, accountId, { live: true }) : null;
  if (!found) throw notFound();
  return found.id;
}

const NewMachineKey = z.object({
  part: z.object({ type: z.string().min(1).max(50), id: z.string().min(1).max(200) }),
  name: z.string().trim().min(1).max(60),
  expiresInDays: z.number().int().min(1).max(365),
});

async function audit(ctx: Ctx, action: string, key: Key, move?: PartMove): Promise<void> {
  const entry = {
    action: `connect.${action}`,
    objectType: 'machine_key',
    objectId: key.id,
    result: 'ok' as const,
    detail: {
      part: { type: key.partType, id: key.partId },
      ...(move
        ? {
            accountId: key.accountId,
            reason: 'part_moved',
            fromAccountId: move.fromAccountId,
            toAccountId: move.toAccountId,
          }
        : {}),
    },
  };
  await ctx.app.hooks.call('server.audit', ctx, entry);
}

/** A completed move stays successful even if one key's audit or error reporting is down. */
async function auditMovedKey(ctx: Ctx, key: Key, move: PartMove): Promise<void> {
  try {
    await audit(ctx, 'revoke_machine_key', key, move);
  } catch (error) {
    ctx.log.error({ error: { message: String(error) } }, 'machine key audit failed');
    await ctx.app.hooks
      .call(
        'server.onError',
        error,
        {
          source: 'api',
          where: 'connect',
          release: ctx.app.env.APE_RELEASE,
        },
        ctx.app,
      )
      .catch(() => undefined);
  }
}

/** A key for a machine of one part; the answer holds the key, which nothing keeps. A product's or an extension's own route decides who may call it. */
export async function createMachineKey(
  ctx: Ctx,
  input: { part: Subject; name: string; expiresInDays: number },
): Promise<{ key: MachineKey; secret: string }> {
  requireMachineKeys(ctx);
  const checked = NewMachineKey.safeParse(input);
  if (!checked.success) throw new AppError('validation_failed');
  const { part, name, expiresInDays } = checked.data;
  const accountId = await liveAccountOf(ctx, part);
  const secret = `${MACHINE_KEY_PREFIX}${randomBytes(32).toString('hex')}`;
  const key = ctx.em.create(MachineKeyEntity, {
    name,
    prefix: secret.slice(0, MACHINE_KEY_PREFIX.length + SHOWN),
    keyHash: hashKey(secret),
    accountId,
    partType: part.type,
    partId: part.id,
    expiresAt: new Date(Date.now() + expiresInDays * DAY_MS),
  });
  await ctx.em.flush();
  await audit(ctx, 'create_machine_key', key);
  return { key: toMachineKey(key), secret };
}

/** Revoke these keys now, each with its audit row; their next request is refused. */
async function revoke(ctx: Ctx, keys: Key[], move?: PartMove): Promise<void> {
  const now = new Date();
  for (const key of keys) key.revokedAt = now;
  await ctx.em.flush();
  const auditKeys = async () => {
    for (const key of keys) {
      if (move) await auditMovedKey(ctx, key, move);
      else await audit(ctx, 'revoke_machine_key', key);
    }
  };
  if (!move || !ctx.em.isInTransaction()) return auditKeys();
  // transactional() clones the event manager. Emit only after this move commits, never a
  // later hook's nested transaction: the audit hook writes outside the move's transaction.
  const transaction = ctx.em.getTransactionContext();
  ctx.em.getEventManager().registerSubscriber({
    afterTransactionCommit: async (event) => {
      if (event.em === ctx.em && event.transaction === transaction) await auditKeys();
    },
  });
}

/**
 * Revoke one of this part's machine keys; `not_found` unless the key is the part's, so a route
 * that checked the caller's right on its part revokes only that part's keys. A second revoke
 * keeps the first time.
 */
export async function revokeMachineKey(
  ctx: Ctx,
  part: Subject,
  keyId: string,
): Promise<MachineKey> {
  requireMachineKeys(ctx);
  const where = { id: keyId, partType: part.type, partId: part.id, extension: null };
  const key = UUID.test(keyId) ? await ctx.em.findOne(MachineKeyEntity, where) : null;
  if (!key) throw notFound();
  if (!key.revokedAt) await revoke(ctx, [key]);
  return toMachineKey(key);
}

/**
 * Revoke every live key of a part, for the product's path that deletes it: a key outlives its
 * part otherwise. It answers the keys it revoked; it revokes whenever connect is composed, the
 * feature on or not, so a deletion never fails on it.
 */
export async function revokeMachineKeys(ctx: Ctx, part: Subject): Promise<MachineKey[]> {
  if (!ctx.app.modules.some((m) => m.key === 'connect')) return [];
  const keys = await ctx.em.find(MachineKeyEntity, {
    partType: part.type,
    partId: part.id,
    extension: null,
    revokedAt: null,
  });
  if (keys.length > 0) await revoke(ctx, keys);
  return keys.map(toMachineKey);
}

/** A part's machine keys, newest first, revoked and expired ones too. */
export async function listMachineKeys(ctx: Ctx, part: Subject): Promise<MachineKey[]> {
  requireMachineKeys(ctx);
  const accountId = await liveAccountOf(ctx, part);
  const keys = await ctx.em.find(
    MachineKeyEntity,
    { accountId, partType: part.type, partId: part.id, extension: null },
    { orderBy: { id: 'desc' } },
  );
  return keys.map(toMachineKey);
}

/** Ownership changes end the previous account's credentials in the move's transaction. */
export const revokeMovedPartKeys = onMovePart.add(async (ctx, part) => {
  const keys = await ctx.em.find(MachineKeyEntity, {
    accountId: part.fromAccountId,
    partType: part.type,
    partId: part.id,
    extension: null,
    revokedAt: null,
  });
  if (keys.length > 0) await revoke(ctx, keys, part);
});

/** The machine behind this request, or null. */
type MachineIdentity = {
  keyId: string;
  part: Subject;
} & (
  | { accountId: string; extension?: undefined }
  | { accountId: string | null; extension: string }
);

export function machineOf(ctx: Ctx): MachineIdentity | null {
  const actor = ctx.actor;
  if (actor?.kind !== MACHINE) return null;
  const { part, extension } = (actor.claims as Partial<Claims> | undefined) ?? {};
  if (!actor.accountId && !extension) return null;
  if (!part?.type || !part.id) return null;
  const identity = { keyId: actor.id, part: { type: part.type, id: part.id } };
  if (extension) return { ...identity, accountId: actor.accountId ?? null, extension };
  return actor.accountId ? { ...identity, accountId: actor.accountId } : null;
}

/** `forbidden` unless this machine's account still holds exactly this part. */
export async function requireMachinePart(ctx: Ctx, part: Subject): Promise<void> {
  const machine = machineOf(ctx);
  if (!machine || machine.part.type !== part.type || machine.part.id !== part.id) {
    throw forbidden();
  }
  if (machine.accountId !== (await liveAccountOf(ctx, part))) throw forbidden();
}

/** A deleted account's machine keys go with it (connect's part of privacy's account deletion). */
export async function forgetMachineKeys(ctx: Ctx, accountId: string): Promise<void> {
  await ctx.em.nativeDelete(MachineKeyEntity, { accountId });
}
