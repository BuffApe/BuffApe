import { signInSettings } from '@buffcore/config';
import type { EntityManager } from '@buffcore/db';
import type { App } from '@buffcore/server';
import { Account, AccountMember, Operator, User } from './entities.ts';

/**
 * What other packages read and set of identity's people, accounts and staff (kernel contract §7):
 * plain rows, never the entities. In SQL, they join `IDENTITY_SQL`'s relations, never the tables.
 */

export interface PersonRow {
  id: string;
  name: string;
  email: string;
  locale: string | null;
}

/** People (members and operators alike) by ID; an ID not found is left out. */
export async function findPeople(em: EntityManager, ids: readonly string[]): Promise<PersonRow[]> {
  if (!ids.length) return [];
  const users = await em.find(User, { id: { $in: [...ids] } });
  return users.map(({ id, name, email, locale }) => ({ id, name, email, locale: locale ?? null }));
}

export interface AccountRow {
  id: string;
  displayId: string;
  kind: string;
  timeZone: string | null;
  defaultLocale: string | null;
  deletedAt: Date | null;
}

/** An account, or null; with `live`, null too while it waits to be deleted. */
export async function findAccount(
  em: EntityManager,
  id: string,
  { live = false }: { live?: boolean } = {},
): Promise<AccountRow | null> {
  const a = await em.findOne(Account, live ? { id, deletedAt: null } : { id });
  if (!a) return null;
  const { displayId, kind, timeZone, defaultLocale, deletedAt } = a;
  return {
    id,
    displayId,
    kind,
    timeZone: timeZone ?? null,
    defaultLocale: defaultLocale ?? null,
    deletedAt: deletedAt ?? null,
  };
}

/** Hold a live account through a dependent insert in the same transaction. */
export async function lockLiveAccount(em: EntityManager, id: string): Promise<boolean> {
  const [account] = await em.execute<{ id: string }[]>(
    'select id from accounts where id = ? and deleted_at is null for share',
    [id],
  );
  return account !== undefined;
}

/** Mark an account deleted while its deletion waits, or (`null`) in use again. */
export async function setAccountDeleted(em: EntityManager, id: string, at: Date | null) {
  await em.nativeUpdate(Account, { id }, { deletedAt: at });
}

/**
 * An account's members with an account role, the first to join first: those who hear about the
 * whole account. Single rights with none (an invitation to one part) are left out, as in
 * `IDENTITY_SQL.members`.
 */
export async function accountMembers(
  em: EntityManager,
  accountId: string,
): Promise<{ userId: string; role: string; isPrimary: boolean }[]> {
  const rows = await em.find(
    AccountMember,
    { accountId, role: { $ne: '' } },
    { orderBy: { createdAt: 'asc' } },
  );
  return rows.map(({ userId, role, isPrimary }) => ({ userId, role, isPrimary }));
}

/** A person's account: their primary one, else their first; null when they have none. */
export async function homeAccountId(em: EntityManager, userId: string): Promise<string | null> {
  const membership = await em.findOne(
    AccountMember,
    { userId },
    { orderBy: { isPrimary: 'desc', createdAt: 'asc' } },
  );
  return membership?.accountId ?? null;
}

/** Active operators: those with these user IDs, or (with `role`) those holding it. */
export async function activeOperators(
  em: EntityManager,
  filter: { userIds?: readonly string[]; role?: string },
): Promise<{ userId: string; roles: string[] }[]> {
  const rows = await em.find(Operator, {
    status: 'active',
    ...(filter.userIds ? { userId: { $in: [...new Set(filter.userIds)] } } : {}),
    ...(filter.role ? { roles: { $contains: [filter.role] } } : {}),
  });
  return rows.map((o) => ({ userId: o.userId, roles: [...o.roles] }));
}

/** An active operator with two-step sign-in on: their roles and language; null for anyone else. */
export async function twoStepOperator(
  app: App,
  userId: string,
): Promise<{ roles: string[]; locale: string | null } | null> {
  const [row] = await app.orm.em.fork().execute<{ roles: string[]; locale: string | null }[]>(
    `select o.roles, u.locale from operators o join users u on u.id = o.user_id
     where o.user_id = ? and o.status = 'active' and u.two_factor_enabled`,
    [userId],
  );
  return row ?? null;
}

/**
 * Whether this sign-in still waits for a passkey (`signIn.operators.passkeys: 'require'`, `passkeys.ts`):
 * what the console's routes hold back meanwhile, so another package that lets a signed-in operator
 * act (connect's MCP consent) holds it back too. A sign-in it can't find waits.
 */
export async function waitsForPasskey(
  app: App,
  session: { userId: string; createdAt: Date },
): Promise<boolean> {
  if (signInSettings(app.product).operators.passkeys !== 'require') return false;
  const [row] = await app.orm.em
    .fork()
    .execute<{ passkey_needed: boolean | null }[]>(
      'select passkey_needed from auth_sessions where user_id = ? and created_at = ?',
      [session.userId, new Date(session.createdAt)],
    );
  return !row || Boolean(row.passkey_needed);
}

/**
 * A contact read for server callers: each account member's ID, address and language, and the
 * account's language and time zone. Only members with an account role, as in `accountMembers`.
 */
export async function memberContacts(
  em: EntityManager,
  accountId: string,
): Promise<
  {
    userId: string;
    email: string;
    locale: string | null;
    defaultLocale: string | null;
    timeZone: string | null;
  }[]
> {
  const rows = await em.execute<
    {
      user_id: string;
      email: string;
      locale: string | null;
      default_locale: string | null;
      time_zone: string | null;
    }[]
  >(
    `select m.user_id, u.email, u.locale, a.default_locale, a.time_zone
       from account_members m join users u on u.id = m.user_id join accounts a on a.id = m.account_id
      where m.account_id = ? and m.role <> '' order by m.created_at, u.email`,
    [accountId],
  );
  return rows.map((r) => ({
    userId: r.user_id,
    email: r.email,
    locale: r.locale,
    defaultLocale: r.default_locale,
    timeZone: r.time_zone,
  }));
}

/**
 * Identity's rows as another package's SQL may join them, keeping its query one round trip (an
 * API key's or a device's check on every request): each a subquery with the columns it offers.
 */
export const IDENTITY_SQL = {
  /** `user_id`, `roles`: active operators. */
  activeOperators: `(select user_id, roles from operators where status = 'active')`,
  /** `id`: accounts in use (not waiting to be deleted). */
  liveAccounts: '(select id from accounts where deleted_at is null)',
  /** `id`: sign-ins that haven't expired. */
  liveSessions: '(select id from auth_sessions where expires_at > now())',
  /**
   * `account_id`, `user_id`: who is a member of which account, with an account role. Single
   * rights with none (an invitation to one part) reach only identity's rights checks, never this.
   */
  members: "(select account_id, user_id from account_members where role <> '')",
} as const;
