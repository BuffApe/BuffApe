import type { Actor, Ctx } from '@buffcore/server';
import { IDENTITY_SQL, twoStepOperator } from '../identity/index.ts';
import type { AskRow } from './plan-record.ts';

/** Rebuild as a session does, from live identity rows, never queued roles alone. */
export async function asker(ctx: Ctx, row: AskRow): Promise<Actor | null> {
  const operator = await twoStepOperator(ctx.app, row.operatorId);
  if (!operator?.roles.length) return null;
  const before = ctx.actor;
  if (before?.id !== row.operatorId || before.kind !== 'operator') return null;
  if (before.roles?.some((role) => !operator.roles.includes(role))) return null;
  const memberships = await ctx.em.execute<{ account_id: string }[]>(
    `select account_id from ${IDENTITY_SQL.members} as memberships where user_id = ?`,
    [row.operatorId],
  );
  return {
    kind: 'operator',
    id: row.operatorId,
    roles: operator.roles,
    accountIds: memberships.map((m) => m.account_id),
    ...(operator.locale ? { locale: operator.locale } : {}),
  };
}
