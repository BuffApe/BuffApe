import { randomBytes } from 'node:crypto';
import type { InferEntity } from '@buffcore/db';
import { type Actor, AppError, type Ctx, forbidden, notFound, throughDoor } from '@buffcore/server';
import { z } from 'zod';
import { findAccount } from '../identity/index.ts';
import { hashKey } from './api-keys.ts';
import { MachineKeyEntity } from './entities.ts';
import {
  MACHINE,
  MACHINE_KEY_PREFIX,
  type MachineKey,
  requireMachineKeys,
} from './machine-keys.ts';

const NewIntakeKey = z.object({
  extension: z.string().regex(/^[a-z][a-z0-9]*$/),
  name: z.string().trim().min(1).max(60),
  expiresInDays: z.number().int().min(1).max(365),
  accountId: z.uuid().optional(),
});
type Key = InferEntity<typeof MachineKeyEntity>;
export interface IntakeKey extends Omit<MachineKey, 'accountId' | 'part'> {
  accountId: string | null;
  extension: string;
}

function view(key: Key): IntakeKey {
  if (!key.extension) throw new Error('Expected an intake key');
  return {
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    accountId: key.accountId ?? null,
    extension: key.extension,
    status: key.revokedAt
      ? 'revoked'
      : key.expiresAt.getTime() <= Date.now()
        ? 'expired'
        : 'active',
    createdAt: key.createdAt.toISOString(),
    expiresAt: key.expiresAt.toISOString(),
    lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    revokedAt: key.revokedAt?.toISOString() ?? null,
  };
}

/** Only a console Owner in this extension's own context may manage its credentials. */
function requireExtension(ctx: Ctx, extension: string): void {
  requireMachineKeys(ctx);
  if (
    ctx.extension !== extension ||
    !ctx.app.composition.extensions.has(extension) ||
    ctx.actor?.kind !== 'operator' ||
    !ctx.actor.roles?.includes('owner') ||
    throughDoor(ctx.actor) ||
    ctx.actor.preview ||
    ctx.actor.needsTwoFactor
  ) {
    throw forbidden();
  }
}

/** The console's revocation list, newest first; secrets and hashes never leave the helpers. */
export async function listIntakeKeys(ctx: Ctx, extension: string): Promise<IntakeKey[]> {
  requireExtension(ctx, extension);
  const keys = await ctx.em.find(MachineKeyEntity, { extension }, { orderBy: { id: 'desc' } });
  return keys.map(view);
}

export const auditIntakeKey = (ctx: Ctx, action: string, key: Key) =>
  ctx.app.hooks.call('server.audit', ctx, {
    action: `connect.${action}_intake_key`,
    objectType: 'machine_key',
    objectId: key.id,
    result: 'ok',
    detail: { extension: key.extension, accountId: key.accountId },
  });

/** Shown once, kept hashed. Its console route must set noReplay and check who may create keys. */
export async function createIntakeKey(
  ctx: Ctx,
  input: z.infer<typeof NewIntakeKey>,
): Promise<{ key: IntakeKey; secret: string }> {
  const checked = NewIntakeKey.safeParse(input);
  if (!checked.success) throw new AppError('validation_failed');
  const { extension, accountId, name, expiresInDays } = checked.data;
  requireExtension(ctx, extension);
  if (accountId && !(await findAccount(ctx.em, accountId, { live: true }))) throw notFound();
  const secret = `${MACHINE_KEY_PREFIX}${randomBytes(32).toString('hex')}`;
  const key = ctx.em.create(MachineKeyEntity, {
    name,
    extension,
    accountId: accountId ?? null,
    partType: 'extension',
    partId: extension,
    prefix: secret.slice(0, MACHINE_KEY_PREFIX.length + 6),
    keyHash: hashKey(secret),
    expiresAt: new Date(Date.now() + expiresInDays * 86_400_000),
  });
  await ctx.em.flush();
  await auditIntakeKey(ctx, 'create', key);
  return { key: view(key), secret };
}

/** Revoke only this extension's key; repeated calls keep the first revoke and audit. */
export async function revokeIntakeKey(
  ctx: Ctx,
  extension: string,
  keyId: string,
): Promise<IntakeKey> {
  requireExtension(ctx, extension);
  const key = z.uuid().safeParse(keyId).success
    ? await ctx.em.findOne(MachineKeyEntity, { id: keyId, extension })
    : null;
  if (!key) throw notFound();
  if (!key.revokedAt) {
    key.revokedAt = new Date();
    await ctx.em.flush();
    await auditIntakeKey(ctx, 'revoke', key);
  }
  return view(key);
}

/** The extension and optional account are identity claims, never roles or an API-key door. */
export const intakeActor = (keyId: string, extension: string, accountId: string | null): Actor => ({
  kind: MACHINE,
  id: keyId,
  intakeOf: extension,
  ...(accountId ? { accountId } : {}),
  claims: { extension, part: { type: 'extension', id: extension } },
});
