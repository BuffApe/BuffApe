import type { Ctx } from '@buffcore/server';
import { ImapCertificateRefused, type ImapFactory, imapError, POLL_MS } from './imap-client.ts';
import { openImap, pause } from './imap-session.ts';
import { checkReader, type Reader, readRound } from './reader.ts';
import { acquireLease, type LeaseTiming, type ReaderLease } from './reader-lease.ts';
import type { permits } from './reader-permits.ts';
import {
  clearOpen,
  confirmReader,
  loadMailbox,
  opened,
  type ReadingMailbox,
  setReaderState,
  type WantedMailbox,
} from './reader-store.ts';
import { refuse } from './refusal.ts';
import type { Deps } from './transport.ts';

export const BACKOFF_MS = [5_000, 30_000, 120_000, 600_000] as const;

export interface ReaderOptions {
  resolver?: Deps['resolver'];
  createImap?: ImapFactory;
  retryWait?: typeof pause;
  leaseTiming?: LeaseTiming;
  renewWait?: typeof pause;
}

type Gate = ReturnType<typeof permits>;

async function drain(reader: Reader, folder: string, lastUid: number, gate: Gate) {
  const { session, cursor } = reader;
  const epoch = cursor.uidValidity;
  while (!session.signal.aborted) {
    if (reader.cursor.lastUid < lastUid) {
      if ((await gate(session.signal, () => readRound(reader, lastUid))) === 'reopen') return;
      continue;
    }
    await confirmReader(reader.ctx.em, reader.row);
    reader.lease.assertLive();
    await session.wait();
    const status = await session.status(folder);
    if (status.uidValidity !== epoch) return; // Verify the new epoch with EXAMINE on a fresh client.
    if (status.lastUid < reader.cursor.lastUid) return refuse('unavailable');
    lastUid = status.lastUid;
    await checkReader(reader);
  }
  return refuse('unavailable');
}

export interface ReaderWork {
  opens: Gate;
  reads: Gate;
  handoffEm: Reader['handoffEm'];
  maxBytes: number;
  options: ReaderOptions;
}

async function openReader(ctx: Ctx, row: ReadingMailbox, work: ReaderWork, lease: ReaderLease) {
  const { imap, login, address, uidValidity, lastUid, reason } = await loadMailbox(ctx, row);
  const { session, cursor: current } = await openImap(work.options, imap, login, {
    ...lease,
    confirm: () => confirmReader(ctx.em, row),
  });
  try {
    const cursor =
      uidValidity === current.uidValidity && lastUid != null ? { uidValidity, lastUid } : current;
    const changed = uidValidity != null && uidValidity !== current.uidValidity;
    const nextReason = changed
      ? 'uid_validity'
      : reason === 'uid_validity' || reason === 'size'
        ? reason
        : null;
    if (cursor.lastUid > current.lastUid || session.signal.aborted) return refuse('unavailable');
    await opened(ctx.em, row, cursor, nextReason);
    const reader: Reader = {
      ctx,
      handoffEm: work.handoffEm,
      cursor,
      address,
      session,
      row,
      maxBytes: work.maxBytes,
      lease,
    };
    return { reader, folder: imap.folder, horizon: current.lastUid };
  } catch (error) {
    session.close();
    throw error;
  }
}

async function readUntilClosed(active: Awaited<ReturnType<typeof openReader>>, reads: Gate) {
  const { reader, folder, horizon } = active;
  try {
    await drain(reader, folder, horizon, reads);
  } finally {
    reader.session.close();
    if (!reader.lease.signal.aborted) await clearOpen(reader.ctx.em, reader.row);
  }
}

async function reportFailure(ctx: Ctx, row: ReadingMailbox, error: unknown) {
  const refusal = imapError(error);
  const { reason } = refusal;
  const attention =
    reason === 'login' ||
    reason === 'private' ||
    reason === 'name' ||
    reason === 'port' ||
    refusal instanceof ImapCertificateRefused;
  await setReaderState(ctx.em, row, attention ? reason : 'retrying', attention);
  ctx.log.warn({ mailbox: { id: row.id, reason } }, 'mailbox reader stopped');
  return attention;
}

/** Keeps the database lease through open, IDLE, read and retry. */
export async function watchMailbox(
  ctx: Ctx,
  wanted: WantedMailbox,
  stop: AbortSignal,
  work: ReaderWork,
): Promise<void> {
  const { opens, reads, options } = work;
  const lease = await opens(stop, () =>
    acquireLease(ctx.em.fork(), wanted.id, stop, options.leaseTiming, options.renewWait),
  );
  if (!lease) return;
  const { signal, holder } = lease;
  const row = { ...wanted, holder };
  let failures = 0;
  try {
    while (!signal.aborted) {
      let activeSince = 0;
      try {
        const active = await opens(signal, () => openReader(ctx, row, work, lease));
        if (!active) return;
        activeSince = Date.now();
        await readUntilClosed(active, reads);
      } catch (error) {
        if (signal.aborted || (await reportFailure(ctx, row, error))) return;
        if (activeSince && Date.now() - activeSince >= POLL_MS) failures = 0;
        const ms = BACKOFF_MS[Math.min(failures++, BACKOFF_MS.length - 1)] ?? 600_000;
        await (options.retryWait ?? pause)(ms, signal);
      }
    }
  } finally {
    await lease.close();
  }
}
