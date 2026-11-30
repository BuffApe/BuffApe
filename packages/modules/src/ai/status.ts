import type { ProviderStatus } from '@buffcore/contracts/ops';
import type { App } from '@buffcore/server';
import { rate } from '../ops/index.ts';

const iso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

/**
 * Operations › Status's AI lines (ops' `ops.providers`): each provider a published profile names
 * or a recent call used. Calls that never reached a model (switched off, capped, refused) say
 * nothing about it; an error or a timeout is a failure.
 */
export async function providerLines(app: App, since: Date): Promise<ProviderStatus[]> {
  const em = app.orm.em.fork();
  const named = await em.execute<{ provider: string }[]>(
    `select distinct c->>'provider' as provider
       from ai_profiles, jsonb_array_elements(candidates::jsonb) c where state = 'published'`,
  );
  const recent = await em.execute<
    { provider: string; calls: number; failed: number; last: Date | string }[]
  >(
    `select provider, count(*)::int as calls,
            count(*) filter (where status in ('error', 'timeout'))::int as failed, max(at) as last
       from ai_calls where at >= ? and status not in ('killed', 'capped', 'refused')
      group by provider`,
    [since],
  );
  const byProvider = new Map(recent.map((r) => [r.provider, r]));
  const providers = [...new Set([...named.map((r) => r.provider), ...byProvider.keys()])].sort();
  return providers.map((provider) => {
    const r = byProvider.get(provider);
    const calls = r?.calls ?? 0;
    const failed = r?.failed ?? 0;
    return { provider, state: rate(calls, failed), calls, failed, lastCallAt: iso(r?.last) };
  });
}
