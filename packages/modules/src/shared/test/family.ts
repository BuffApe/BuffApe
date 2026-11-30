import { uuidv7 } from '@buffcore/db';
import type { App } from '@buffcore/server';
import {
  Account,
  AccountMember,
  AuthAccount,
  AuthSession,
  AuthTwoFactor,
  Operator,
  User,
} from '../../identity/entities.ts';
import { Profile } from '../../profiles/entities.ts';
import { seedActivity, seedCalls } from './activity.ts';

/**
 * A made-up family with rows in every core module's tables, for the privacy hooks' tests: an
 * account with a member (who goes with it), a staff member who is also a member (who stays), a
 * child and a sibling (profiles), a device, and what they did. Every call makes new IDs, so the
 * families in one database never meet.
 */
export interface Family {
  accountId: string;
  memberId: string;
  staffId: string;
  childId: string;
  siblingId: string;
  deviceId: string;
  /** The child's live session, started by the member. */
  sessionId: string;
  /** The member's sign-in session token. */
  token: string;
  /** A lesson: an ID that is not a person's. */
  lessonId: string;
  /** Every row made, by table and named, as its key. */
  rows: Record<string, Record<string, string>>;
}

/** The key column of each table the family has rows in. */
export const TABLES: Record<string, string> = {
  users: 'id',
  operators: 'user_id',
  accounts: 'id',
  account_members: 'id',
  auth_sessions: 'id',
  auth_accounts: 'id',
  auth_two_factors: 'id',
  profiles: 'id',
  events: 'id',
  audit_log: 'id',
  error_events: 'id',
  ai_calls: 'id',
  rt_sessions: 'id',
  session_log: 'id',
  inbox_items: 'id',
  content_versions: 'id',
  content_sets: 'id',
  generation_runs: 'id',
};

export async function seedFamily(app: App): Promise<Family> {
  const f: Family = {
    accountId: uuidv7(),
    memberId: uuidv7(),
    staffId: uuidv7(),
    childId: uuidv7(),
    siblingId: uuidv7(),
    deviceId: uuidv7(),
    sessionId: uuidv7(),
    token: `token-${uuidv7()}`,
    lessonId: uuidv7(),
    rows: {},
  };
  const row = (table: string, name: string, key = uuidv7()) => {
    f.rows[table] = { ...f.rows[table], [name]: key };
    return key;
  };
  const em = app.orm.em.fork();
  seedPeople(em, f, row);
  seedActivity(em, f, row);
  await em.flush();
  await seedCalls(app, f, row);
  await app.redis.set(`${app.keyPrefix}auth:${f.token}`, '{"session":{}}');
  await app.redis.set(`${app.keyPrefix}auth:active-sessions-${f.memberId}`, '[]');
  return f;
}

export type Em = ReturnType<App['orm']['em']['fork']>;
export type Row = (table: string, name: string, key?: string) => string;

function seedPeople(em: Em, f: Family, row: Row) {
  const now = new Date();
  for (const [name, id] of [
    ['Mia Member', f.memberId],
    ['Sam Staff', f.staffId],
  ] as const) {
    em.create(User, {
      id: row('users', name, id),
      name,
      email: `${id}@example.test`,
      emailVerified: true,
    });
    em.create(AccountMember, {
      id: row('account_members', name),
      accountId: f.accountId,
      userId: id,
      role: 'owner',
    });
  }
  em.create(Operator, { userId: row('operators', 'staff', f.staffId), roles: ['owner'] });
  em.create(Account, {
    id: row('accounts', 'family', f.accountId),
    displayId: `H-${f.accountId}`,
    kind: 'household',
  });
  const member = { userId: f.memberId, createdAt: now, updatedAt: now };
  em.create(AuthSession, {
    ...member,
    id: row('auth_sessions', 'member'),
    token: f.token,
    expiresAt: new Date(Date.now() + 86_400_000),
    ipAddress: '203.0.113.7',
    userAgent: 'Made-up Browser',
  });
  em.create(AuthAccount, {
    ...member,
    id: row('auth_accounts', 'member'),
    accountId: f.memberId,
    providerId: 'credential',
    password: 'not-a-real-hash',
  });
  em.create(AuthTwoFactor, {
    id: row('auth_two_factors', 'member'),
    userId: f.memberId,
    secret: `secret-${f.memberId}`,
    backupCodes: 'made-up-codes',
  });
  for (const [name, id] of [
    ['Ana', f.childId],
    ['Leo', f.siblingId],
  ] as const) {
    em.create(Profile, {
      id: row('profiles', name, id),
      displayId: `P-${id}`,
      accountId: f.accountId,
      displayName: name,
      locale: 'es',
      settings: { grade: 4 },
    });
  }
}

/** Every row the family has, table by table, as stored. */
export async function snapshot(app: App, f: Family) {
  const em = app.orm.em.fork();
  const out: Record<string, unknown[]> = {};
  for (const [table, key] of Object.entries(TABLES)) {
    out[table] = await em.execute(
      `select * from ${table} where ${key}::text = any(array[?]::text[]) order by ${key}`,
      [Object.values(f.rows[table] ?? {})],
    );
  }
  return out;
}
