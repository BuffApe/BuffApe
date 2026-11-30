import { AppError, type Ctx, forbidden, notFound } from '@buffcore/server';
import { MachineKeyEntity } from './entities.ts';
import { revokeExtensionIntakeKeys } from './remove-intake-keys.ts';

export interface OrphanIntakeKeys {
  extension: string;
  count: number;
}

function requireSystem(ctx: Ctx): void {
  if (ctx.actor?.kind !== 'system' || ctx.extension) throw forbidden();
}

const hasConnect = (ctx: Ctx) => ctx.app.modules.some((module) => module.key === 'connect');

/** Only extension names and unrevoked-key counts leave the release's maintenance action. */
export async function listOrphanIntakeKeys(ctx: Ctx): Promise<OrphanIntakeKeys[]> {
  requireSystem(ctx);
  if (!hasConnect(ctx)) return [];
  const rows = await ctx.em.execute<OrphanIntakeKeys[]>(
    `select extension, count(*)::int as count from machine_keys
     where extension is not null and revoked_at is null
     group by extension order by extension`,
  );
  return rows.filter(({ extension }) => !ctx.app.composition.extensions.has(extension));
}

/** Explicit server maintenance; installed extensions keep their console's Owner path. */
export async function revokeOrphanIntakeKeys(ctx: Ctx, extension: string): Promise<number> {
  requireSystem(ctx);
  if (ctx.app.composition.extensions.has(extension)) {
    throw new AppError('conflict', { extension });
  }
  if (!/^[a-z][a-z0-9]*$/.test(extension) || !hasConnect(ctx)) throw notFound();
  if (!(await ctx.em.count(MachineKeyEntity, { extension }))) throw notFound();
  const count = await ctx.em.count(MachineKeyEntity, { extension, revokedAt: null });
  await revokeExtensionIntakeKeys(ctx, extension);
  return count;
}
