import { ACCOUNT_ID, type Ctx } from '@buffcore/server';
import { requireCaller, requireCounter } from './access.ts';
import { MailboxConnection } from './entities.ts';
import { OPEN_IMAP } from './reader-store.ts';
import { refuse } from './refusal.ts';
import { type MailboxView, VIEW_FIELDS, viewOf } from './view.ts';

function checkAccountFilter(account: unknown): void {
  if (account !== null && !(typeof account === 'string' && ACCOUNT_ID.test(account)))
    refuse('name');
}

/** An account's mailboxes (none for the operator's own), oldest first. Never the secret or the login name. */
export async function list(ctx: Ctx, query: { account: string | null }): Promise<MailboxView[]> {
  const account = query.account ?? null;
  requireCaller(ctx, account);
  checkAccountFilter(account);
  try {
    const rows = await ctx.em.find(
      MailboxConnection,
      { account },
      { fields: [...VIEW_FIELDS], orderBy: { id: 'asc' } },
    );
    return rows.map(viewOf);
  } catch {
    return refuse('unavailable');
  }
}

/**
 * What a product meters: `connected` counts the mailboxes with an IMAP side that are connected (each
 * holds a connection open), `total` every mailbox. For one account, or for all when none is given.
 */
export async function counts(
  ctx: Ctx,
  query: { account?: string | null } = {},
): Promise<{ connected: number; total: number }> {
  const { account } = query;
  requireCounter(ctx, account ?? null);
  checkAccountFilter(account ?? null);
  // `account` left out: every mailbox; `null`: the operator's own; an ID: that account's.
  const where =
    account === undefined ? '' : account === null ? 'where account is null' : 'where account = ?';
  try {
    const [row] = await ctx.em.execute<{ connected: number; total: number }[]>(
      `select count(*) filter (where ${OPEN_IMAP})::int as connected,
            count(*)::int as total
       from mailbox_connection ${where}`,
      account ? [account] : [],
    );
    return { connected: row?.connected ?? 0, total: row?.total ?? 0 };
  } catch {
    return refuse('unavailable');
  }
}
