import type { App } from '@buffcore/server';
import type { ChannelCounts } from '../ops/index.ts';
import { noService } from './delivery-log.ts';

/**
 * Operations › Status's channel lines (ops' `ops.channelCounts`): sent or failed messages per
 * channel in the window. A failure for want of a service isn't the provider's.
 */
export async function channelCounts(app: App, since: Date): Promise<ChannelCounts> {
  const counts: ChannelCounts = new Map();
  const rows = await app.orm.em
    .fork()
    .execute<{ channel: string; status: string; reason: string | null; n: number }[]>(
      `select channel, status, reason, count(*)::int as n from notifications
      where channel in ('email', 'push') and updated_at >= ?
        and status in ('sent', 'delivered', 'bounced', 'failed')
      group by channel, status, reason`,
      [since],
    );
  for (const r of rows) {
    // No service on, or a person with no push token: nothing reached a provider, so it says
    // nothing about one.
    if (r.status === 'failed' && (noService(r.reason) || r.reason === 'no_push_token')) continue;
    const c = counts.get(r.channel) ?? { messages: 0, failed: 0 };
    c.messages += r.n;
    if (r.status === 'failed') c.failed += r.n;
    counts.set(r.channel, c);
  }
  return counts;
}
