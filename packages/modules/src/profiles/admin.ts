import type { AdminProfile } from '@buffcore/contracts/profiles';
import { matchText } from '@buffcore/db';
import { type Ctx, notFound, pageOf } from '@buffcore/server';
import { Profile } from './entities.ts';
import { toProfile, toRow } from './service.ts';

/** Operators search by name or display ID; the trigram indexes keep it fast. Newest first. */
export async function searchProfiles(
  ctx: Ctx,
  query: {
    q?: string | undefined;
    accountId?: string | undefined;
    test?: 'only' | 'exclude' | undefined;
    cursor?: string | undefined;
    limit: number;
  },
) {
  const match = matchText({ columns: ['p.display_name', 'p.display_id'], q: query.q ?? '' });
  const rows = await ctx.em
    .createQueryBuilder(Profile, 'p')
    .where({
      deletedAt: null,
      ...(query.accountId ? { accountId: query.accountId } : {}),
      ...(query.test ? { isTest: query.test === 'only' } : {}),
      ...(query.cursor ? { id: { $lt: query.cursor } } : {}),
    })
    .andWhere(match.sql, match.params)
    .orderBy({ id: 'desc' })
    .limit(query.limit + 1)
    .getResultList();
  return pageOf(rows.map(toRow), query.limit);
}

/**
 * Opening a profile with its settings, and since when it is paused, is a named sensitive read;
 * the server audits the route.
 */
export async function openProfile(ctx: Ctx, profileId: string): Promise<AdminProfile> {
  const profile = await ctx.em.findOne(Profile, { id: profileId, deletedAt: null });
  if (!profile) throw notFound();
  return { ...toProfile(profile), pausedAt: profile.pausedAt?.toISOString() ?? null };
}
