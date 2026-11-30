import { createHash } from 'node:crypto';
import type { EntityManager } from '@buffcore/db';

/**
 * What BuffCore remembers of an inbound mail, so the hook hears of it once (docs/plans/
 * inbound-email.md, rows 12 to 14): a hash of the source, the Message-ID, a hash of the raw bytes
 * and the sorted envelope recipients, and whether the hook has handled it or has failed on it.
 * Never the message.
 */

/** A mail the hook has failed on this many times is dropped. */
export const MAX_TRIES = 5;
/** How long a mail is remembered: longer than any provider keeps retrying. */
export const KEEP_DAYS = 7;

/**
 * One mail is one source, one Message-ID, one body and one list of envelope recipients. The ID
 * alone is the sender's to choose, so it cannot say two mails are one: the same ID on other bytes,
 * or to another recipient (a mail sent separately to two tenants), is another mail. A provider's
 * retry is byte-identical, with the same recipients in any order, so it is still one.
 */
export const seenKey = (
  service: string,
  messageId: string,
  raw: Uint8Array,
  envelopeTo: readonly string[],
): string => {
  const bytes = createHash('sha256').update(raw).digest('hex');
  const to = [...envelopeTo].sort().join('\n');
  return createHash('sha256').update([service, messageId, bytes, to].join('\0')).digest('hex');
};

/** IMAP UIDs identify mail within one mailbox and UIDVALIDITY epoch. */
export const mailboxSeenKey = (id: string, validity: string, uid: number): string =>
  createHash('sha256')
    .update(['mailbox', id, validity, String(uid)].join('\0'))
    .digest('hex');

export type Claim = 'claimed' | 'duplicate' | 'gave_up';

/**
 * Claim a mail, in the transaction that runs the hook. A new mail, or one that failed fewer than
 * `MAX_TRIES` times, is claimed. A mail handled already, or tried too often, is not. Two posts at
 * once meet at the unique key: the second waits for the first's transaction, so it sees whether
 * that one kept the claim or rolled it back.
 */
export async function claim(em: EntityManager, key: string): Promise<Claim> {
  const got = await em.execute<{ key: string }[]>(
    `insert into notification_inbound (key, state, attempts, at) values (?, 'done', 0, now())
     on conflict (key) do update set state = 'done', at = now()
       where notification_inbound.state = 'failed' and notification_inbound.attempts < ?
     returning key`,
    [key, MAX_TRIES],
  );
  if (got.length > 0) return 'claimed';
  const row = await em.execute<{ state: string }[]>(
    'select state from notification_inbound where key = ?',
    [key],
  );
  return row[0]?.state === 'failed' ? 'gave_up' : 'duplicate';
}

/** The hand-off failed and the claim rolled back. Count the try unless the mail is already done. */
export async function failed(em: EntityManager, key: string): Promise<number> {
  const [row] = await em.execute<{ attempts: number }[]>(
    `insert into notification_inbound (key, state, attempts, at) values (?, 'failed', 1, now())
     on conflict (key) do update set attempts = notification_inbound.attempts + 1, at = now()
       where notification_inbound.state = 'failed'
     returning attempts`,
    [key],
  );
  return row?.attempts ?? 0;
}

/** Forget what is older than `KEEP_DAYS`. */
export async function forget(em: EntityManager): Promise<void> {
  await em.execute(
    `delete from notification_inbound where at < now() - interval '${KEEP_DAYS} days'`,
  );
}
