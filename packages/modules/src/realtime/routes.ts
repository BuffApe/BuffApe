import { adminSessionLog, LOG_PAGE, renewTicket } from '@buffcore/contracts/realtime';
import { type Ctx, handle, notFound } from '@buffcore/server';
import { RtSession } from './entities.ts';
import { readLog } from './log.ts';
import { createTicket, toSessionRow } from './sessions.ts';

/**
 * Opening a real person's session log is an audited sensitive read; a preview's is not. The admin
 * follows a live session by asking about once a second, so it is audited once an hour per
 * operator and session, not on every read.
 */
async function openLog(ctx: Ctx, sessionId: string, after: number) {
  const session = await ctx.em.findOne(RtSession, { id: sessionId });
  if (!session) throw notFound();
  if (!session.preview) {
    const key = `${ctx.app.keyPrefix}rt:read:${ctx.actor?.id}:${sessionId}`;
    if ((await ctx.app.redis.set(key, '1', 'EX', 3600, 'NX')) === 'OK')
      await ctx.app.hooks.call('server.audit', ctx, {
        action: `realtime.${adminSessionLog.name}`,
        objectType: 'session',
        objectId: sessionId,
        result: 'ok',
      });
  }
  return { session: toSessionRow(session), items: await readLog(ctx, sessionId, after, LOG_PAGE) };
}

export const routes = [
  handle(renewTicket, async ({ params }, ctx) => ({
    wsTicket: await createTicket(ctx, params.sessionId),
  })),
  handle(adminSessionLog, ({ params, query }, ctx) => openLog(ctx, params.sessionId, query.after)),
];
