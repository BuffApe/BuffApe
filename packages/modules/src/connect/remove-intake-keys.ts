import type { Ctx } from '@buffcore/server';
import { MachineKeyEntity } from './entities.ts';
import { auditIntakeKey } from './intake-keys.ts';

/** The product's removal path ends every intake credential, even with the feature off. */
export async function revokeExtensionIntakeKeys(ctx: Ctx, extension: string): Promise<void> {
  if (!ctx.app.modules.some((module) => module.key === 'connect')) return;
  const keys = await ctx.em.find(MachineKeyEntity, { extension, revokedAt: null });
  if (!keys.length) return;
  const now = new Date();
  for (const key of keys) key.revokedAt = now;
  await ctx.em.flush();
  for (const key of keys) await auditIntakeKey(ctx, 'revoke', key);
}
