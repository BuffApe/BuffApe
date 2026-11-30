import type { EntityManager } from '@buffcore/db';

/**
 * The rank rule, in one place. Those waiting are the confirmed who aren't invited yet. They go by
 * referrals, most first (a referral counts once the friend confirms their address), then by when
 * they joined, earliest first. So each referral moves a person ahead of everyone with fewer.
 */
export const RANK_ORDER = 'referrals desc, id asc';

const WAITING = 'confirmed_at is not null and invited_at is null';

/** A person's place among those waiting (1 is next), and how many wait. */
export async function placeOf(
  em: EntityManager,
  entry: { id: string; referrals: number },
): Promise<{ place: number; waiting: number }> {
  const [row] = await em.execute<{ ahead: number; waiting: number }[]>(
    `select count(*) filter (where referrals > ? or (referrals = ? and id < ?))::int as ahead,
            count(*)::int as waiting
       from waitlist_entries where ${WAITING}`,
    [entry.referrals, entry.referrals, entry.id],
  );
  return { place: (row?.ahead ?? 0) + 1, waiting: row?.waiting ?? 0 };
}

/**
 * Mark the next `count` people invited, in rank order, and answer their IDs. One statement, and
 * rows another batch holds are skipped, so two batches at once never invite anyone twice.
 */
export async function takeNext(em: EntityManager, count: number): Promise<string[]> {
  const rows = await em.execute<{ id: string }[]>(
    `update waitlist_entries set invited_at = now() where id in (
       select id from waitlist_entries where ${WAITING}
        order by ${RANK_ORDER} limit ? for update skip locked)
     returning id`,
    [count],
  );
  return rows.map((r) => r.id);
}
