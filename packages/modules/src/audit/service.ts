import { createHash } from 'node:crypto';
import { zId } from '@buffcore/contracts';
import { uuidv7 } from '@buffcore/db';
import { type AuditEntry, auditOnceFor, type Ctx, viaOf } from '@buffcore/server';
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
  const row = {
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
  };
  const once = !flow && entry.result === 'ok' ? auditOnceFor(entry) : undefined;
  if (!once) {
    await em.insert(AuditLog, row);
    return;
  }
  // A refreshed read: one row per actor, door, action, object, account and key within its window.
  // Every API process reads the same table under one lock, so a restart or a second process never
  // drops a first row. The window reads each process's clock: NTP keeps their drift to seconds.
  const hash = createHash('sha256').update(once.key).digest('hex').slice(0, 32);
  await em.transactional(async (tx) => {
    const account = (row.detail as Record<string, unknown> | null)?.accountId;
    const match = [actor.id, actor.kind, via, entry.action, row.objectType, row.objectId];
    const lock = ['audit-once', ...match, account ?? null, hash];
    await tx.execute('select pg_advisory_xact_lock(hashtextextended(?, 0))', [
      JSON.stringify(lock),
    ]);
    const since = new Date(row.at.getTime() - once.seconds * 1000);
    const [seen] = await tx.execute(
      `select id from audit_log
       where actor_id = ? and actor_kind = ? and via is not distinct from ? and action = ?
         and object_type is not distinct from ? and object_id is not distinct from ?
         and detail->>'accountId' is not distinct from ? and result = 'ok'
         and detail->>'once' = ? and at > ? limit 1`,
      [...match, typeof account === 'string' ? account : null, hash, since],
    );
    if (!seen) await tx.insert(AuditLog, { ...row, detail: { ...row.detail, once: hash } });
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
