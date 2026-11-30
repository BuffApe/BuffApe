import { discardableTransaction, type EntityManager } from '@buffcore/db';
import { AppError, type Ctx } from '@buffcore/server';
import { emit } from '../events/index.ts';
import { readHeaders, syntheticMessageId } from './inbound-headers.ts';
import { callInboundMail, type InboundMail, SensitiveBytes } from './inbound-points.ts';
import { claim, failed, forget, MAX_TRIES, mailboxSeenKey, seenKey } from './inbound-seen.ts';
import { type Arrived, Unacceptable } from './inbound-source.ts';

/** A hook holds a database connection while it runs. Keep this budget shared by every source. */
export const inboundLimits = { hookBudgetMs: 30_000, maxActive: 4 };
let active = 0;

type Source = InboundMail['service'];
export type ProviderSource = Exclude<Source, 'mailbox'>;
type Refusal = 'unsupported' | 'shape' | 'gave_up';

export const unavailable = () =>
  new AppError({
    code: 'unavailable',
    status: 503,
    messageKey: 'notifications.inbound.unavailable',
  });

const sizeClass = (bytes: number) =>
  bytes < 100 * 1024 ? 'small' : bytes < 1024 * 1024 ? 'medium' : 'large';

export async function refuseInbound(ctx: Ctx, service: Source, kind: Refusal) {
  ctx.log.warn({ inbound: { service, refused: kind } }, 'inbound mail refused');
  await emit(ctx, 'inbound_mail_refused', { props: { service, kind } });
}

async function withinBudget(
  work: Promise<unknown>,
  discard: () => void,
  signal?: AbortSignal,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    await Promise.race([
      work,
      new Promise((_, reject) => {
        cancel = () => {
          // The hook can keep running in a savepoint after the outer transaction unwinds.
          discard();
          reject(unavailable());
        };
        timer = setTimeout(cancel, inboundLimits.hookBudgetMs);
        if (signal?.aborted) cancel();
        else signal?.addEventListener('abort', cancel, { once: true });
      }),
    ]);
  } finally {
    clearTimeout(timer);
    if (cancel) signal?.removeEventListener('abort', cancel);
  }
}

/** A reader fences the hand-off and advances its cursor with the claim and the hook's writes. */
export interface InboundCursor {
  key: string;
  owns(em: EntityManager): Promise<boolean>;
  advance(em: EntityManager): Promise<void>;
  /** Only the hand-off transaction uses this manager. The caller's is for reader bookkeeping. */
  reader?: {
    handoffEm(hookBudgetMs: number): Promise<EntityManager>;
    ownsLease(em: EntityManager): Promise<boolean>;
    signal?: AbortSignal;
  };
}

/** Deliver a message from a guarded mailbox reader, fenced by its claim on the folder cursor. */
export function handOverMailbox(
  ctx: Ctx,
  message: {
    mailboxId: string;
    uidValidity: string;
    uid: number;
    address: string;
    raw: Buffer;
    accountId?: string;
  },
  cursor: Omit<InboundCursor, 'key'>,
): Promise<void> {
  const { mailboxId, uidValidity, uid, address, raw, accountId } = message;
  return handOver(
    accountId === undefined ? ctx : { ...ctx, accountId },
    'mailbox',
    {
      envelopeTo: [address],
      verdicts: { spam: 'unknown', virus: 'unknown' },
      raw,
    },
    { ...cursor, key: mailboxSeenKey(mailboxId, uidValidity, uid) },
  );
}

function makeMail(service: Source, arrived: Arrived): InboundMail | undefined {
  const headers = readHeaders(arrived.raw);
  if (!headers) return;
  return {
    service,
    envelopeTo: arrived.envelopeTo,
    messageId: headers.messageId ?? syntheticMessageId(arrived.raw),
    ...(headers.inReplyTo ? { inReplyTo: headers.inReplyTo } : {}),
    ...(headers.references ? { references: headers.references } : {}),
    verdicts: arrived.verdicts,
    receivedAt: new Date(),
    raw: new SensitiveBytes(arrived.raw),
  };
}

async function countFailure(ctx: Ctx, key: string, cursor?: InboundCursor) {
  if (!cursor) return failed(ctx.app.orm.em.fork(), key);
  return ctx.em.fork().transactional(async (inside) => {
    const ownsLease = await (cursor.reader?.ownsLease(inside) ?? cursor.owns(inside));
    return ownsLease ? failed(inside, key) : 0;
  });
}

export async function handOver(
  ctx: Ctx,
  service: Source,
  arrived: Arrived,
  cursor?: InboundCursor,
): Promise<void> {
  const mail = makeMail(service, arrived);
  if (!mail && !cursor) throw new Unacceptable('shape');
  const key =
    cursor?.key ?? seenKey(service, mail?.messageId ?? '', arrived.raw, arrived.envelopeTo);
  let reserved = false;
  function reserve() {
    if (active >= inboundLimits.maxActive) throw unavailable();
    active++;
    reserved = true;
  }
  const stop = cursor?.reader?.signal;
  if (!cursor) reserve();
  let hookStarted = false;
  let outcome: Awaited<ReturnType<typeof claim>> | 'shape' | 'exhausted';
  try {
    const manager = cursor?.reader
      ? await cursor.reader.handoffEm(inboundLimits.hookBudgetMs)
      : ctx.em;
    outcome = await discardableTransaction(manager, async (em, discard) => {
      // Mailbox waiters use a separate pool and only reserve a slot once BEGIN succeeds.
      if (cursor) reserve();
      else
        await em.execute(
          `set local statement_timeout = ${Math.max(1, Math.floor(inboundLimits.hookBudgetMs))}`,
        );
      const inside = { ...ctx, em };
      if (cursor && !(await cursor.owns(em))) throw unavailable();
      const got = mail ? await claim(em, key) : 'shape';
      if (got === 'claimed' && mail) {
        // A claim can wait behind a previous holder's open transaction.
        if (cursor && !(await cursor.owns(em))) throw unavailable();
        stop?.throwIfAborted();
        hookStarted = true;
        await withinBudget(callInboundMail(ctx.app, inside, mail), discard, stop);
        await emit(inside, 'inbound_mail_received', {
          props: { service, size: sizeClass(arrived.raw.length) },
        });
      }
      if (cursor) {
        if (got === 'gave_up' || got === 'shape') await refuseInbound(inside, service, got);
        // Finish buffered hook writes before checking the final cursor fence.
        await em.flush();
        await cursor.advance(em);
      }
      return got;
    });
  } catch {
    if (cursor && (!hookStarted || stop?.aborted)) throw unavailable();
    const attempts = await countFailure(ctx, key, cursor).catch(() => 0);
    if (!cursor || attempts)
      ctx.log.warn({ inbound: { service, error: 'hook' } }, 'inbound hook failed');
    if (!cursor || attempts < MAX_TRIES) throw unavailable();
    outcome = 'exhausted';
  } finally {
    if (reserved) active--;
  }
  // The failed transaction rolled back. A fresh claim observes the fifth attempt and records
  // the refusal with the cursor without running the hook or asking IMAP for the body again.
  if (outcome === 'exhausted') return handOver(ctx, service, arrived, cursor);
  if (outcome === 'gave_up' && !cursor) await refuseInbound(ctx, service, outcome);
  else if (outcome === 'duplicate') ctx.log.info({ inbound: { service } }, 'inbound duplicate');
  else if (outcome === 'claimed') await forget(ctx.em).catch(() => undefined);
}
