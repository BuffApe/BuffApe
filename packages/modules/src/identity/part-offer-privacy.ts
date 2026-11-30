import type { Ctx } from '@buffcore/server';
import { PartOffer } from './part-offer-entity.ts';

export async function exportPartOffers(
  ctx: Ctx,
  accountId: string,
): Promise<Record<string, unknown>> {
  const rows = await ctx.em.find(PartOffer, { $or: [{ accountId }, { toAccountId: accountId }] });
  return rows.length
    ? { 'identity/part-offers.json': rows.map(({ offerTokenHash: _hash, ...row }) => row) }
    : {};
}

export async function deletePartOffers(ctx: Ctx, accountId: string) {
  await ctx.em.nativeDelete(PartOffer, { $or: [{ accountId }, { toAccountId: accountId }] });
}

export async function deletePeopleOffers(ctx: Ctx, ids: readonly string[], emails: string[]) {
  await ctx.em.nativeDelete(PartOffer, {
    $or: [{ offeredBy: { $in: [...ids] } }, { offerEmail: { $in: emails } }],
  });
}

export async function retainPartOffers(ctx: Ctx, before: Date) {
  await ctx.em.nativeDelete(PartOffer, {
    $or: [
      { acceptedAt: { $lt: before } },
      { revokedAt: { $lt: before } },
      { expiresAt: { $lt: before } },
    ],
  });
}
