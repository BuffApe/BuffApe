import { matchText } from '@buffcore/db';
import { AppError, type Ctx, pageOf } from '@buffcore/server';
import { Account } from './entities.ts';

/**
 * What operators see of accounts: the People search and an account's detail. Search matches
 * by trigram only (display IDs, names, emails), so the trigram indexes of migration
 * 0002-search serve it.
 */

interface AccountRow {
  id: string;
  display_id: string;
  kind: string;
  created_at: Date | string;
  member_count: number;
}

/** Accounts whose display ID, or a member's name or email, contains `q` (all of them when empty); newest first. */
export async function searchAccounts(
  ctx: Ctx,
  input: { q?: string | undefined; cursor?: string | undefined; limit: number },
) {
  const q = input.q ?? '';
  const byId = matchText({ columns: ['s.display_id'], q });
  const byMember = matchText({ columns: ['u.name', 'u.email'], q });
  const rows = await ctx.em.execute<AccountRow[]>(
    `select a.id, a.display_id, a.kind, a.created_at,
       (select count(*)::int from account_members c where c.account_id = a.id) as member_count
     from accounts a
     where ${
       q
         ? `a.id in (
         select s.id from accounts s where ${byId.sql}
         union
         select m.account_id from account_members m join users u on u.id = m.user_id where ${byMember.sql})`
         : 'true'
     }
     ${input.cursor ? 'and a.id < ?' : ''}
     order by a.id desc
     limit ?`,
    [
      ...(q ? [...byId.params, ...byMember.params] : []),
      ...(input.cursor ? [input.cursor] : []),
      input.limit + 1,
    ],
  );
  const items = rows.map((r) => ({
    id: r.id,
    displayId: r.display_id,
    kind: r.kind,
    createdAt: new Date(r.created_at).toISOString(),
    memberCount: r.member_count,
  }));
  return pageOf(items, input.limit);
}

/** An account and its members: a named sensitive read, audited by the route. */
export async function getAccount(ctx: Ctx, accountId: string) {
  const account = await ctx.em.findOne(Account, { id: accountId });
  if (!account) throw new AppError('not_found');
  const members = await ctx.em.execute<
    {
      user_id: string;
      name: string;
      email: string;
      email_verified: boolean;
      role: string;
      is_primary: boolean;
    }[]
  >(
    `select m.user_id, u.name, u.email, u.email_verified, m.role, m.is_primary
     from account_members m join users u on u.id = m.user_id
     where m.account_id = ?
     order by m.is_primary desc, m.created_at, m.id`,
    [accountId],
  );
  return {
    id: account.id,
    displayId: account.displayId,
    kind: account.kind,
    createdAt: account.createdAt.toISOString(),
    timeZone: account.timeZone ?? null,
    defaultLocale: account.defaultLocale ?? null,
    members: members.map((m) => ({
      userId: m.user_id,
      name: m.name,
      email: m.email,
      emailVerified: m.email_verified,
      role: m.role,
      isPrimary: m.is_primary,
    })),
  };
}
