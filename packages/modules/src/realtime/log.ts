import type { SessionLogEntry } from '@buffcore/contracts/realtime';
import type { EntityManager } from '@buffcore/db';
import type { Ctx } from '@buffcore/server';
import { SessionLog } from './entities.ts';

/**
 * The session log (DATA_MODEL.md): every message on a session's socket but `hello`, in order,
 * as it travelled. Writes come only from this module, one at a time per session on each API
 * instance; with several instances, the `(session_id, seq)` unique key orders them.
 */

export type Message = Record<string, unknown> & { id: string; t: string; seq: number };

/** The last `seq` in a session's log; 0 when it is empty. */
export async function lastSeq(em: EntityManager, sessionId: string): Promise<number> {
  const [row] = await em.execute<{ last: number }[]>(
    'select coalesce(max(seq), 0) as last from session_log where session_id = ?',
    [sessionId],
  );
  return row?.last ?? 0;
}

/**
 * Log a message at `seq`: `added`, a `duplicate` (a message with its `id` is already logged), or
 * `taken` when another API instance logged one at that `seq` first.
 */
export async function append(
  em: EntityManager,
  entry: { sessionId: string; seq: number; sender: 'client' | 'server'; message: Message },
): Promise<'added' | 'duplicate' | 'taken'> {
  const { sessionId, seq, sender, message } = entry;
  const added = await em.execute<{ seq: number }[]>(
    'insert into session_log (id, session_id, seq, sender, at, payload) values (?, ?, ?, ?, ?, ?) on conflict do nothing returning seq',
    [message.id, sessionId, seq, sender, new Date(), JSON.stringify(message)],
  );
  if (added.length > 0) return 'added';
  const [same] = await em.execute('select 1 from session_log where id = ?', [message.id]);
  return same ? 'duplicate' : 'taken';
}

/** What a reconnecting client missed: the server's messages after `after`, without `welcome`s. */
export async function missed(em: EntityManager, sessionId: string, after: number) {
  const rows = await em.execute<{ payload: Message }[]>(
    `select payload from session_log where session_id = ? and sender = 'server' and seq > ? and payload->>'t' <> 'welcome' order by seq`,
    [sessionId, after],
  );
  return rows.map((row) => row.payload);
}

/** The highest client `seq` the session logged (0 if none): `welcome` tells the client. */
export async function lastClientSeq(em: EntityManager, sessionId: string): Promise<number> {
  const [row] = await em.execute<{ last: number }[]>(
    `select coalesce(max((payload->>'seq')::int), 0) as last from session_log where session_id = ? and sender = 'client'`,
    [sessionId],
  );
  return row?.last ?? 0;
}

/**
 * A session's log after `after`, oldest first: to rebuild a session's state (in `onOpen`), to
 * replay it, or to follow it live. `limit` caps a page.
 */
export async function readLog(
  ctx: Ctx,
  sessionId: string,
  after = 0,
  limit?: number,
): Promise<SessionLogEntry[]> {
  const rows = await ctx.em.find(
    SessionLog,
    { sessionId, seq: { $gt: after } },
    { orderBy: { seq: 'asc' }, ...(limit ? { limit } : {}) },
  );
  return rows.map((row) => ({
    seq: row.seq,
    sender: row.sender,
    at: row.at.toISOString(),
    message: row.payload,
  }));
}
