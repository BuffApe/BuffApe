import type { CheckResult } from '@buffcore/contracts/ops';
import type { Ctx } from '@buffcore/server';
import { statusChecks } from '../ops/index.ts';
import { OPEN_IMAP } from './reader-store.ts';

const CONNECTED = `((imap is null and state = 'connected') or (${OPEN_IMAP}))`;

/**
 * The module's one line on Operations › Status (docs/plans/mailbox-connector.md): off with no
 * mailbox, degraded while any needs attention or is delayed, unknown while still opening.
 * It shows aggregate counts and the oldest active check.
 */
export async function mailboxLine(ctx: Ctx): Promise<CheckResult> {
  const [row] = await ctx.em.execute<
    {
      wanted: number;
      connected: number;
      attention: number;
      retrying: number;
      limited: number;
      oldest: Date | null;
    }[]
  >(
    `select count(*) filter (where state <> 'off')::int as wanted,
            count(*) filter (where ${CONNECTED})::int as connected,
            count(*) filter (where state = 'needs_attention')::int as attention,
            count(*) filter (where state = 'connected' and reason = 'retrying')::int as retrying,
            count(*) filter (where state = 'connected' and reason = 'limit')::int as limited,
            min(checked_at) filter (where ${CONNECTED}) as oldest
       from mailbox_connection`,
  );
  const {
    wanted = 0,
    connected = 0,
    attention = 0,
    retrying = 0,
    limited = 0,
    oldest = null,
  } = row ?? {};
  if (wanted === 0) return { state: 'off' };
  const format = new Intl.NumberFormat(ctx.locale);
  const value = ctx.t('mailboxes.status.value', {
    connected: format.format(connected),
    wanted: format.format(wanted),
    attention: format.format(attention),
    retrying: format.format(retrying),
    limited: format.format(limited),
  });
  const lastSeenAt = oldest ? new Date(oldest).toISOString() : null;
  if (attention + retrying + limited > 0) return { state: 'degraded', value, lastSeenAt };
  return {
    state: lastSeenAt === null || connected < wanted ? 'unknown' : 'healthy',
    value,
    lastSeenAt,
  };
}

export const mailboxStatus = statusChecks.add({
  'mailboxes.connections': { name: 'mailboxes.status.line', check: mailboxLine },
});
