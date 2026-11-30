import { randomUUID } from 'node:crypto';
import type { EntityManager } from '@buffcore/db';
import { pause } from './imap-session.ts';
import { refuse } from './refusal.ts';

export const LEASE_TIMING = { lifetime: 30_000, renew: 10_000, local: 25_000 };
export type LeaseTiming = typeof LEASE_TIMING;

export const LIVE_LEASE = 'expires_at > clock_timestamp()';

export interface ReaderOwner {
  id: string;
  holder: string;
}

/** Serialize the final advance or failure tally with takeover. */
export async function lockLiveLease(em: EntityManager, { id, holder }: ReaderOwner) {
  const rows = await em.execute<{ holder: string }[]>(
    `select holder from mailbox_reader_lease where mailbox = ? and holder = ?
      and ${LIVE_LEASE} for share`,
    [id, holder],
  );
  return rows.length > 0;
}

export async function acquireLease(
  em: EntityManager,
  id: string,
  stop: AbortSignal,
  timing: LeaseTiming = LEASE_TIMING,
  wait = pause,
) {
  const holder = randomUUID();
  const started = performance.now();
  const acquired = await em.execute<{ holder: string }[]>(
    `insert into mailbox_reader_lease (mailbox, holder, expires_at, opened)
      select id, ?, clock_timestamp() + ? * interval '1 millisecond', false
      from mailbox_connection where id = ? and imap is not null and state in ('connecting', 'connected')
      on conflict (mailbox) do update
        set holder = excluded.holder, expires_at = excluded.expires_at, opened = false
      where mailbox_reader_lease.expires_at <= clock_timestamp() returning holder`,
    [holder, timing.lifetime, id],
  );
  if (!acquired.length) return null;
  return holdLease(em, { id, holder }, stop, started, timing, wait);
}

function holdLease(
  em: EntityManager,
  { id, holder }: ReaderOwner,
  stop: AbortSignal,
  started: number,
  timing: LeaseTiming,
  wait: typeof pause,
) {
  const lost = new AbortController();
  const ended = new AbortController();
  const signal = AbortSignal.any([stop, lost.signal, ended.signal]);
  let deadline = started + timing.local;
  let timer: ReturnType<typeof setTimeout>;
  function arm(start: number) {
    deadline = start + timing.local;
    clearTimeout(timer);
    timer = setTimeout(() => lost.abort(), Math.max(0, deadline - performance.now()));
  }
  function assertLive() {
    if (performance.now() >= deadline) lost.abort();
    if (signal.aborted) return refuse('unavailable');
  }
  arm(started);
  const renewing = (async () => {
    try {
      while (!signal.aborted) {
        await wait(timing.renew, signal);
        if (signal.aborted) return;
        assertLive();
        const now = performance.now();
        const changed = await em.execute<{ holder: string }[]>(
          `update mailbox_reader_lease set expires_at = clock_timestamp() + ? * interval '1 millisecond'
            where mailbox = ? and holder = ? and ${LIVE_LEASE} returning holder`,
          [timing.lifetime, id, holder],
        );
        if (!changed.length) {
          lost.abort();
          return;
        }
        if (signal.aborted) return;
        assertLive();
        arm(now);
      }
    } catch {
      lost.abort();
    }
  })();
  return {
    holder,
    signal,
    assertLive,
    async close() {
      ended.abort();
      clearTimeout(timer);
      await renewing;
      // If ownership became uncertain, the database expiry is the last word.
      if (!lost.signal.aborted)
        await em.execute('delete from mailbox_reader_lease where mailbox = ? and holder = ?', [
          id,
          holder,
        ]);
    },
  };
}

export type ReaderLease = NonNullable<Awaited<ReturnType<typeof acquireLease>>>;
