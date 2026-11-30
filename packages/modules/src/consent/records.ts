import type { Consent as ConsentView } from '@buffcore/contracts/consent';
import type { InferEntity } from '@buffcore/db';
import { type Ctx, forbidden, notFound, pageOf } from '@buffcore/server';
import { findPeople } from '../identity/index.ts';
import { Consent } from './entities.ts';
import { alreadyWithdrawn } from './errors.ts';
import { onConsentWithdrawn } from './points.ts';

type ConsentRow = InferEntity<typeof Consent>;

/** A record as the API shows it. */
export const toConsent = (c: ConsentRow): ConsentView => ({
  id: c.id,
  accountId: c.accountId,
  profileId: c.profileId ?? null,
  kind: c.kind,
  method: c.method,
  reference: c.reference,
  text: { versionId: c.textVersionId, versionNo: c.textVersionNo, locale: c.textLocale },
  givenBy: c.givenBy,
  givenAt: c.givenAt.toISOString(),
  withdrawnAt: c.withdrawnAt?.toISOString() ?? null,
  withdrawnBy: c.withdrawnBy ?? null,
});

/** The signed-in member's own accounts only; answers the member's ID. */
export function requireMemberOf(ctx: Ctx, accountId: string): string {
  const actor = ctx.actor;
  if (!actor?.accountIds?.includes(accountId)) throw forbidden();
  return actor.id;
}

/** An account's records, withdrawn ones included, newest first. */
export async function listRecords(
  ctx: Ctx,
  accountId: string,
  query: { cursor?: string | undefined; limit: number },
) {
  const rows = await ctx.em.find(
    Consent,
    { accountId, ...(query.cursor ? { id: { $lt: query.cursor } } : {}) },
    { orderBy: { id: 'desc' }, limit: query.limit + 1 },
  );
  return pageOf(rows.map(toConsent), query.limit);
}

/**
 * A member lists their account's records, with the names of the members who gave or withdrew
 * them: the account's own people, whom the member knows.
 */
export async function listForMember(
  ctx: Ctx,
  accountId: string,
  query: { cursor?: string | undefined; limit: number },
) {
  requireMemberOf(ctx, accountId);
  const page = await listRecords(ctx, accountId, query);
  const ids = [...new Set(page.items.flatMap((c) => [c.givenBy, c.withdrawnBy ?? c.givenBy]))];
  const users = await findPeople(ctx.em, ids);
  return { ...page, names: Object.fromEntries(users.map((u) => [u.id, u.name])) };
}

/**
 * A member withdraws a consent given in their account. It stops counting at once (one
 * conditional update, so two at once can't both withdraw); then the product hears of it
 * (`onConsentWithdrawn`). The withdrawal stands even if the product's hook fails: that failure
 * goes to Operations › Errors.
 */
export async function withdraw(ctx: Ctx, consentId: string): Promise<ConsentView> {
  const record = await ctx.em.findOne(Consent, { id: consentId });
  const actorId = ctx.actor?.id;
  if (!record || !actorId || !ctx.actor?.accountIds?.includes(record.accountId)) throw notFound();
  const change = { withdrawnAt: new Date(), withdrawnBy: actorId };
  const changed = await ctx.em.nativeUpdate(Consent, { id: consentId, withdrawnAt: null }, change);
  if (!changed) throw alreadyWithdrawn;
  await ctx.em.refresh(record); // so the hook reads the withdrawal through `ctx.em` too
  const { id, kind, accountId } = record;
  const withdrawn = { id, kind, accountId, profileId: record.profileId ?? null };
  await onConsentWithdrawn
    .call(ctx.app, ctx, withdrawn)
    .catch((error: unknown) => report(ctx, error, actorId));
  return toConsent(record);
}

/** A failure after the withdrawal is recorded reaches the errors module, like a failed request. */
async function report(ctx: Ctx, error: unknown, actorId: string): Promise<void> {
  ctx.log.error({ where: 'consent.onWithdrawn' }, 'a consent.onWithdrawn hook failed');
  await ctx.app.hooks
    .call(
      'server.onError',
      error,
      {
        source: 'api',
        requestId: ctx.requestId,
        actorId,
        where: 'consent.onWithdrawn',
        release: ctx.app.env.APE_RELEASE,
      },
      ctx.app,
    )
    .catch(() => undefined);
}
