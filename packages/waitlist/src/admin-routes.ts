import { emit } from '@buffcore/modules/events';
import { enqueue, handle, pageOf } from '@buffcore/server';
import { getSummary, inviteNext, listEntries } from './contract.ts';
import { EntryEntity, toEntry } from './entity.ts';
import { SEND_INVITE } from './jobs.ts';
import { takeNext } from './place.ts';

/** The console's routes: the list, the counts by source, and inviting a batch. */
export const adminRoutes = [
  handle(listEntries, async ({ query }, ctx) => {
    const rows = await ctx.em.find(EntryEntity, query.cursor ? { id: { $lt: query.cursor } } : {}, {
      orderBy: { id: 'desc' },
      limit: query.limit + 1,
    });
    return pageOf(rows.map(toEntry), query.limit);
  }),

  handle(getSummary, async (_req, ctx) => {
    const sources = await ctx.em.execute<
      { source: string | null; joined: number; invited: number }[]
    >(
      `select source, count(*)::int as joined, count(invited_at)::int as invited
         from waitlist_entries group by source order by joined desc, source asc nulls last`,
    );
    const [counts] = await ctx.em.execute<
      { waiting: number; unconfirmed: number; invited: number }[]
    >(
      `select count(*) filter (where confirmed_at is not null and invited_at is null)::int as waiting,
              count(*) filter (where confirmed_at is null)::int as unconfirmed,
              count(invited_at)::int as invited
         from waitlist_entries`,
    );
    return { waiting: 0, unconfirmed: 0, invited: 0, ...counts, sources };
  }),

  // Each invited person's mark, event and email job commit together: a batch is all or nothing.
  handle(
    inviteNext,
    async ({ body }, ctx) => {
      const ids = await ctx.em.transactional(async (em) => {
        const inTx = { ...ctx, em };
        const taken = await takeNext(em, body.count);
        for (const id of taken) {
          await emit(inTx, 'waitlist.invited', { subject: { type: 'waitlist_entry', id } });
          await enqueue(inTx, SEND_INVITE, { entryId: id }, { key: id });
        }
        return taken;
      });
      return { invited: ids.length };
    },
    {
      describe: async ({ body }, ctx) => ({
        effects: [ctx.t('waitlist.effects.invite', { count: body.count })],
        undo: ctx.t('waitlist.undo.invite'),
      }),
    },
  ),
];
