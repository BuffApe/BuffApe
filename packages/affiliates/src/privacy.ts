import {
  type AccountDeletion,
  type AccountPeople,
  onDeleteAccount,
  onExportAccount,
} from '@buffcore/modules/privacy';
import type { Ctx, PrivacyDeletion, PrivacyExport } from '@buffcore/server';
import { Affiliate, Ledger, Link, Payout, Seller } from './entity.ts';

const affiliatesOf = (ctx: Ctx, account: AccountPeople) =>
  ctx.em.find(Affiliate, {
    $or: [{ accountId: account.accountId }, { email: { $in: [...(account.emails ?? [])] } }],
  });

// Explicit return types: the declarations must not name MikroORM's internal types (TS4058).
export async function exportAffiliates(ctx: Ctx, account: AccountPeople): Promise<PrivacyExport> {
  const affiliates = await affiliatesOf(ctx, account);
  const ids = affiliates.map((row) => row.id);
  const ledger = await ctx.em.find(Ledger, { affiliateId: { $in: ids } });
  const sellers = await ctx.em.find(Seller, { accountId: account.accountId });
  const links = await ctx.em.find(Link, { affiliateId: { $in: ids } });
  const payouts = await ctx.em.find(Payout, { affiliateId: { $in: ids } });
  // An affiliate's export includes their earnings, never their customers' identities.
  return {
    json: {
      'affiliates/records.json': affiliates,
      'affiliates/links.json': links,
      'affiliates/sellers.json': sellers.map((row) => ({
        referred: true,
        referredAt: row.since.toISOString(),
      })),
      'affiliates/payouts.json': payouts,
      'affiliates/ledger.json': ledger.map((row) => ({
        ...row,
        accountId: row.accountId === account.accountId ? row.accountId : null,
      })),
    },
  };
}

export async function deleteAffiliates(
  ctx: Ctx,
  account: AccountDeletion,
): Promise<PrivacyDeletion> {
  const ids = (await affiliatesOf(ctx, account)).map((row) => row.id);
  await ctx.em.nativeUpdate(Ledger, { accountId: account.accountId }, { accountId: null });
  await ctx.em.nativeDelete(Seller, { accountId: account.accountId });
  if (ids.length) {
    await ctx.em.nativeUpdate(Ledger, { affiliateId: { $in: ids } }, { affiliateId: null });
    await ctx.em.nativeUpdate(Payout, { affiliateId: { $in: ids } }, { affiliateId: null });
    await ctx.em.nativeUpdate(
      Seller,
      { affiliateId: { $in: ids } },
      { affiliateId: null, linkId: null },
    );
    await ctx.em.nativeDelete(Link, { affiliateId: { $in: ids } });
    await ctx.em.nativeDelete(Affiliate, { id: { $in: ids } });
  }
  return {};
}
export const privacy = [
  onExportAccount.add(exportAffiliates),
  onDeleteAccount.add(deleteAffiliates),
];
