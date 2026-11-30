import type { EntityManager, InferEntity } from '@buffcore/db';
import { ACCOUNT_ID, AppError, type Ctx } from '@buffcore/server';
import { requireCaller } from './access.ts';
import { type ImapSide, MailboxConnection, type MailboxState, type SmtpSide } from './entities.ts';
import { isReason, type MailboxReason, MailboxRefused, refuse } from './refusal.ts';

type Row = InferEntity<typeof MailboxConnection>;

/** What a mailbox shows: never the secret and never the login name. */
export interface MailboxView {
  id: string;
  account: string | null;
  address: string;
  imap: ImapSide | null;
  smtp: SmtpSide | null;
  state: MailboxState;
  reason: MailboxReason | null;
  checkedAt: string | null;
}

/** Every column but the secret and the login name: the reads that never need them leave them in the table. */
export const VIEW_FIELDS = [
  'id',
  'account',
  'mailAddress',
  'imap',
  'smtp',
  'state',
  'reason',
  'checkedAt',
] as const;

export function viewOf(row: Pick<Row, (typeof VIEW_FIELDS)[number]>): MailboxView {
  const { imap, smtp } = row;
  return {
    id: row.id,
    account: row.account ?? null,
    address: row.mailAddress,
    imap: imap ? structuredClone(imap) : null,
    smtp: smtp ? structuredClone(smtp) : null,
    state: row.state,
    reason: isReason(row.reason) ? row.reason : null,
    checkedAt: row.checkedAt?.toISOString() ?? null,
  };
}

/** The side a mailbox has, as an event or a count says it. */
export const sideOf = (row: { imap?: unknown; smtp?: unknown }): 'imap' | 'smtp' | 'both' =>
  row.imap && row.smtp ? 'both' : row.imap ? 'imap' : 'smtp';

/** A mailbox the caller may act on, without its secret; `forbidden` for another account's, null when gone. */
export async function ownedView(ctx: Ctx, id: string): Promise<MailboxView | null> {
  return withOwnedMailbox(ctx, id, async (em) =>
    viewOf(await em.findOneOrFail(MailboxConnection, { id }, { fields: [...VIEW_FIELDS] })),
  );
}

/** Authorize on the account column first and keep reads outside the caller's snapshot and cache. */
export async function withOwnedMailbox<T>(
  ctx: Ctx,
  id: string,
  read: (em: EntityManager) => Promise<T>,
): Promise<T | null> {
  if (typeof id !== 'string' || !ACCOUNT_ID.test(id)) return null;
  try {
    return await ctx.app.orm.em.fork().transactional(
      async (em) => {
        await em.execute("set local lock_timeout = '3s'");
        const [owner] = await em.execute<{ account: string | null }[]>(
          'select account from mailbox_connection where id = ? for share',
          [id],
        );
        if (!owner) return null;
        requireCaller(ctx, owner.account);
        try {
          return await read(em);
        } finally {
          em.clear();
        }
      },
      { isolationLevel: 'read committed' },
    );
  } catch (error) {
    if (error instanceof AppError || error instanceof MailboxRefused) throw error;
    return refuse('unavailable');
  }
}
