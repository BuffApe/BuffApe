// Invite codes the Owner makes (`POST /v1/admin/invite-codes`). Sign-up no longer asks for one
// (BC-D29).
import { createHash } from 'node:crypto';
import type { Ctx } from '@buffcore/server';
import { randomCode } from '../shared/display-id.ts';
import { InviteCode } from './entities.ts';

const hash = (code: string) => createHash('sha256').update(code.trim().toUpperCase()).digest('hex');

export async function createInvite(ctx: Ctx, uses: number, expiresInDays: number) {
  const code = `${randomCode(4)}-${randomCode(4)}`;
  const expiresAt = new Date(Date.now() + expiresInDays * 86_400_000);
  ctx.em.create(InviteCode, {
    codeHash: hash(code),
    createdBy: ctx.actor?.id ?? 'system',
    usesLeft: uses,
    expiresAt,
  });
  await ctx.em.flush();
  return { code, expiresAt: expiresAt.toISOString() };
}

/** For seeds: the stored form of an invite code. */
export const hashInviteCode = hash;
