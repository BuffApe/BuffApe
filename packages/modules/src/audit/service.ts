import { zId } from '@buffcore/contracts';
import { uuidv7 } from '@buffcore/db';
import { type AuditEntry, type Ctx, viaOf } from '@buffcore/server';
import { AuditLog } from './entities.ts';

/** Record one row. Called by the server for operator writes and sensitive reads, and by modules for agent actions. */
export async function recordAudit(
  ctx: Ctx,
  entry: AuditEntry,
  transaction?: Ctx['em'],
): Promise<void> {
  const actor = ctx.actor ?? { kind: 'system' as const, id: 'system' };
  const { flow } = ctx;
  const systemAccount = actor.kind === 'system' ? actor.accountId : undefined;
  const via = flow ? `flow:${flow.flowId}` : (entry.via ?? viaOf(ctx.actor) ?? null);
  const stop = flow ? entry.flowStop : undefined;
  // A completed flow step and its log commit together. An unexpected error survives rollback.
  const em = transaction ?? (flow && entry.result !== 'error' ? ctx.em : ctx.app.orm.em.fork());
  if (
    via &&
    flow &&
    stop &&
    (await alreadyStopped(ctx, actor.id, via, flow.runId, stop, systemAccount))
  ) {
    return;
  }
  const keepObject = !flow || (Boolean(entry.objectType) && zId.safeParse(entry.objectId).success);
  const objectAccount = entry.objectType === 'account' ? entry.objectId : undefined;
  const accountId = ctx.pathAccountId ?? (objectAccount ? undefined : actor.actingAccountId);
  const detail =
    accountId && accountId !== objectAccount && entry.detail?.accountId === undefined
      ? { ...entry.detail, accountId }
      : entry.detail;
  await em.insert(AuditLog, {
    id: uuidv7(),
    at: new Date(),
    actorKind: actor.kind,
    actorId: actor.id,
    via,
    action: entry.action,
    objectType: keepObject ? (entry.objectType ?? null) : null,
    objectId: keepObject ? (entry.objectId ?? null) : null,
    screen: flow ? null : (ctx.screen ?? null),
    result: entry.result,
    detail: flow
      ? {
          runId: flow.runId,
          activationId: flow.activationId,
          ...(systemAccount ? { accountId: systemAccount } : {}),
          ...(stop ? { reason: stop.reason, stepId: stop.stepId } : {}),
        }
      : (detail ?? null),
  });
}

async function alreadyStopped(
  ctx: Ctx,
  actorId: string,
  via: string,
  runId: string,
  stop: NonNullable<AuditEntry['flowStop']>,
  accountId?: string,
): Promise<boolean> {
  const key = [actorId, via, runId, stop.stepId, stop.reason];
  const lock = accountId ? [...key, accountId] : key;
  await ctx.em.execute('select pg_advisory_xact_lock(hashtextextended(?, 0))', [
    JSON.stringify(lock),
  ]);
  const [row] = await ctx.em.execute(
    `select id from audit_log
     where actor_id = ? and via = ? and detail->>'runId' = ?
       and detail->>'stepId' = ? and detail->>'reason' = ?
       and (?::text is null or detail->>'accountId' = ?) limit 1`,
    [...key, accountId ?? null, accountId ?? null],
  );
  return row !== undefined;
}
