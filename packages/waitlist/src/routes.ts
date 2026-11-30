import { uuidv7 } from '@buffcore/db';
import { emit } from '@buffcore/modules/events';
import { type Ctx, enqueue, handle, notFound } from '@buffcore/server';
import { getStatus, joinWaitlist, leaveWaitlist } from './contract.ts';
import { EntryEntity } from './entity.ts';
import { SEND_LINK } from './jobs.ts';
import { entryIdOf, newReferralCode, referralLink, sourceOf } from './links.ts';
import { placeOf } from './place.ts';

/** The entry a status link names; 404 when its check fails or the entry is gone. */
function entryIdOrNotFound(ctx: Ctx, token: string): string {
  const id = entryIdOf(ctx.app, token);
  if (!id) throw notFound();
  return id;
}

/** The public routes: join from the launch page, and the status page from the emailed link. */
export const publicRoutes = [
  // The answer is the same for a new address, one already on the list and a bot, so the form
  // tells nobody who is on the list. An address already there gets its status link again.
  handle(joinWaitlist, async ({ body }, ctx) => {
    if (body.website) return { ok: true as const };
    const email = body.email.trim().toLowerCase();
    await ctx.em.transactional(async (em) => {
      const inTx = { ...ctx, em };
      // One statement, so two clicks of the form at once make one entry.
      const [made] = await em.execute<{ id: string; referred_by: string | null }[]>(
        `insert into waitlist_entries (id, email, referral_code, referred_by, source, locale, referrals, joined_at)
         values (?, ?, ?, (select id from waitlist_entries where referral_code = ?), ?, ?, 0, now())
         on conflict (email) do nothing returning id, referred_by`,
        [
          uuidv7(),
          email,
          newReferralCode(),
          body.ref?.trim().toLowerCase() ?? null,
          sourceOf(body.src),
          ctx.locale,
        ],
      );
      const entryId = made?.id ?? (await em.findOneOrFail(EntryEntity, { email })).id;
      if (made)
        await emit(inTx, 'waitlist.joined', {
          subject: { type: 'waitlist_entry', id: made.id },
          props: { referred: Boolean(made.referred_by) },
        });
      await enqueue(inTx, SEND_LINK, { entryId }, { key: entryId });
    });
    return { ok: true as const };
  }),

  // Opening the link confirms the address, once: then the entry holds a place, and counts for
  // whoever referred it.
  handle(getStatus, async ({ params }, ctx) => {
    const id = entryIdOrNotFound(ctx, params.token);
    const entry = await ctx.em.transactional(async (em) => {
      const [confirmed] = await em.execute<{ referred_by: string | null }[]>(
        'update waitlist_entries set confirmed_at = now() where id = ? and confirmed_at is null returning referred_by',
        [id],
      );
      if (confirmed?.referred_by)
        await em.execute('update waitlist_entries set referrals = referrals + 1 where id = ?', [
          confirmed.referred_by,
        ]);
      return em.findOne(EntryEntity, { id });
    });
    if (!entry) throw notFound();
    const { place, waiting } = await placeOf(ctx.em, entry);
    return {
      place: entry.invitedAt ? null : place,
      waiting,
      referrals: entry.referrals,
      referralCode: entry.referralCode,
      referralLink: referralLink(ctx.app, entry.referralCode),
      invited: Boolean(entry.invitedAt),
    };
  }),

  handle(leaveWaitlist, async ({ params }, ctx) => {
    const id = entryIdOrNotFound(ctx, params.token);
    await ctx.em.nativeDelete(EntryEntity, { id });
    return { ok: true as const };
  }),
];
