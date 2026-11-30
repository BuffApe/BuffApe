import { createHash, randomBytes } from 'node:crypto';
import { zId } from '@buffcore/contracts';
import { OfferPartInput, type PartOffer as OfferView } from '@buffcore/contracts/identity';
import { AppError, type Ctx, forbidden, notFound, type Subject } from '@buffcore/server';
import { AccountMember, User } from './entities.ts';
import { lockAccount, person, requireOwner } from './membership-checks.ts';
import {
  auditOffer,
  clearPartRights,
  invalidOffer,
  lockMove,
  movable,
  offerError,
  offerPartOf,
  requireOpen,
  toOffer,
} from './part-offer-checks.ts';
import { PartOffer } from './part-offer-entity.ts';
import { sendPartOffer } from './part-offer-mail.ts';
import { onMovePart, onPartMoved } from './part-points.ts';
import { holdsRight, OWNER } from './rights.ts';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Only a live account Owner can offer a movable part. The raw token goes only to the email. */
export async function offerPart(
  ctx: Ctx,
  accountId: string,
  part: Subject,
  input: OfferPartInput,
): Promise<OfferView & { emailSent: boolean }> {
  const offeredBy = person(ctx);
  const parsed = OfferPartInput.safeParse(input);
  if (!parsed.success) throw new AppError('validation_failed');
  const body = parsed.data;
  const token = randomBytes(32).toString('hex');
  const row = await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    await lockAccount(tx, accountId);
    await requireOwner(tx, accountId);
    await movable(tx, accountId, part);
    const existing = await em.count(PartOffer, {
      accountId,
      partType: part.type,
      partId: part.id,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    });
    if (existing) throw offerError('part_offer_open', 'partOfferOpen');
    return em.create(PartOffer, {
      accountId,
      offeredBy,
      partType: part.type,
      partId: part.id,
      offerEmail: body.email.toLowerCase(),
      offerTokenHash: hash(token),
      expiresAt: new Date(body.expiresAt),
    });
  });
  await auditOffer(ctx, 'offer_part', row);
  const emailSent = await sendPartOffer(ctx, row.offerEmail, token, row.expiresAt);
  return { ...toOffer(row), emailSent };
}

/** An Owner of the source account revokes an open offer. */
export async function revokePartOffer(ctx: Ctx, accountId: string, offerId: string): Promise<void> {
  person(ctx);
  const row = await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    await lockAccount(tx, accountId);
    await requireOwner(tx, accountId);
    const row = await em.findOne(PartOffer, { id: offerId, accountId }, { refresh: true });
    if (!row) throw notFound();
    requireOpen(row);
    row.revokedAt = new Date();
    return row;
  });
  await auditOffer(ctx, 'revoke_part_offer', row);
}

/** Signed in with the offered email, accepting into a different account they actually own. */
export async function acceptPart(ctx: Ctx, token: string, toAccountId: string): Promise<void> {
  const userId = person(ctx);
  if (!/^[a-f0-9]{64}$/.test(token)) throw invalidOffer();
  if (!zId.safeParse(toAccountId).success) throw new AppError('validation_failed');
  const found = await ctx.em.findOne(PartOffer, { offerTokenHash: hash(token) });
  if (!found) throw invalidOffer();
  const row = await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    await lockMove(tx, found.accountId, toAccountId);
    const row = await em.findOneOrFail(PartOffer, { id: found.id }, { refresh: true });
    requireOpen(row);
    const user = await em.findOne(User, { id: userId }, { refresh: true });
    if (!user || user.email.toLowerCase() !== row.offerEmail.toLowerCase()) throw forbidden();
    await requireOwner(tx, toAccountId);
    // Losing ownership or leaving ends the offer's authority, even before its expiry.
    const sender = await em.findOne(
      AccountMember,
      {
        accountId: row.accountId,
        userId: row.offeredBy,
        role: OWNER,
      },
      { refresh: true },
    );
    if (!sender) throw invalidOffer();
    await movePart(tx, row, toAccountId);
    return row;
  });
  await auditOffer(ctx, 'accept_part', row, toAccountId);
}

async function movePart(ctx: Ctx, row: Parameters<typeof offerPartOf>[0], toAccountId: string) {
  const part = offerPartOf(row);
  const moveTo = await movable(ctx, row.accountId, part);
  const move = { ...part, fromAccountId: row.accountId, toAccountId };
  await moveTo(ctx, { id: part.id, toAccountId });
  await ctx.em.flush();
  await onMovePart.call(ctx.app, ctx, move);
  await clearPartRights(ctx, row.accountId, part);
  row.acceptedAt = new Date();
  row.toAccountId = toAccountId;
  await ctx.em.flush();
  await onPartMoved.call(ctx.app, ctx, move);
}

/** Read-only machine door: the same account right as the route, checked in the function too. */
export async function listPartOffers(
  ctx: Ctx,
  accountId: string,
  paging?: { cursor?: string; limit: number },
): Promise<Omit<OfferView, 'email'>[]> {
  if (!(await holdsRight(ctx, 'identity.list_part_offers', { type: 'account', id: accountId })))
    throw forbidden();
  const rows = await ctx.em.find(
    PartOffer,
    {
      accountId,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
      ...(paging?.cursor ? { id: { $gt: paging.cursor } } : {}),
    },
    { orderBy: { id: 'asc' }, ...(paging ? { limit: paging.limit + 1 } : {}) },
  );
  return rows.map((row) => {
    const { email: _email, ...summary } = toOffer(row);
    return summary;
  });
}
