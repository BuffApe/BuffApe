import { GATEWAY_KEY_REF, GATEWAY_PURPOSE, getGatewaySpend } from '@buffcore/contracts/gateway';
import { type Ctx, handle } from '@buffcore/server';
import { AI_SQL } from '../ai/index.ts';

/**
 * Admin › API keys: each gateway key's spend this month (UTC), summed from its `ai_calls` rows,
 * refusals included at no cost. One query over the purpose's rows of the month.
 */
export async function gatewaySpend(ctx: Ctx): Promise<{ spend: Record<string, number> }> {
  const rows = await ctx.em.execute<{ key: string; spent: string }[]>(
    `select refs->>'${GATEWAY_KEY_REF}' as key, sum(cost_micro_usd) as spent from ${AI_SQL.calls} c
     where purpose = ? and at >= date_trunc('month', now())
       and refs->>'${GATEWAY_KEY_REF}' is not null
     group by 1`,
    [GATEWAY_PURPOSE],
  );
  return { spend: Object.fromEntries(rows.map((r) => [r.key, Number(r.spent)])) };
}

export const spendRoutes = [handle(getGatewaySpend, (_req, ctx) => gatewaySpend(ctx))];
