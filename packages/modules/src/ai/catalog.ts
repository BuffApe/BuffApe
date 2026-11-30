// The models a draft may choose from, for one purpose: BuffCore's catalog with the product's prices,
// each model's measured time and what a call of this purpose would cost on it, and why a model
// can't be chosen here (its provider isn't cleared for the class or set up, or it can't do what
// the purpose needs).
import { productionSetup } from '@buffcore/config';
import type { CatalogModel as CatalogEntry } from '@buffcore/contracts/ai';
import type { Ctx, PurposeDef } from '@buffcore/server';
import type { AiConfig } from './config.ts';
import { type CatalogModel, MODELS } from './models.ts';
import { findProvider, missingCredentials } from './providers/index.ts';

type Fit = Pick<CatalogEntry, 'problem' | 'developmentOnly'>;

/** Whether the model can be a candidate for the purpose here, as `profileProblems` would say. */
function fitOf(ctx: Ctx, config: AiConfig, purpose: PurposeDef, model: CatalogModel): Fit {
  const cls = config.classes[purpose.class];
  const production = productionSetup(ctx.app.env.APE_ENV);
  const cleared = cls?.providers.includes(model.provider);
  const development = !production && cls?.developmentProviders?.includes(model.provider);
  if (!cleared && !development) return { problem: 'not_cleared' };
  const provider = findProvider(model.provider);
  // Fixtures answer without the provider; a live call needs its credentials.
  if (
    ctx.app.env.APE_AI_MODE !== 'fixture' &&
    provider &&
    missingCredentials(ctx.app.env, provider)
  )
    return { problem: 'no_credentials' };
  if (purpose.kind === 'agent' && !model.supports.includes('tools')) return { problem: 'no_tools' };
  if (purpose.research && !model.supports.includes('search')) return { problem: 'no_search' };
  return cleared ? {} : { developmentOnly: true };
}

/** p50 of each model's ok calls of the purpose over 24 hours, by `provider/model`. */
async function times(ctx: Ctx, purpose: string): Promise<Map<string, number>> {
  const rows = await ctx.app.orm.em
    .fork()
    .execute<{ provider: string; model: string; p50: number }[]>(
      `select provider, model, percentile_cont(0.5) within group (order by latency_ms) as p50
     from ai_calls where purpose = ? and status = 'ok' and at >= now() - interval '24 hours'
     group by provider, model`,
      [purpose],
    );
  return new Map(rows.map((r) => [`${r.provider}/${r.model}`, Math.round(Number(r.p50))]));
}

/** The purpose's mean tokens in and out over its ok calls of 7 days; null without calls. */
async function meanTokens(ctx: Ctx, purpose: string) {
  const [row] = await ctx.app.orm.em.fork().execute<{ tin: string | null; tout: string | null }[]>(
    `select avg(tokens_in) as tin, avg(tokens_out) as tout from ai_calls
     where purpose = ? and status = 'ok' and at >= now() - interval '7 days'`,
    [purpose],
  );
  return row?.tin == null ? null : { in: Number(row.tin), out: Number(row.tout) };
}

/** BuffCore's catalog for this purpose, in its order. */
export async function catalogFor(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
): Promise<CatalogEntry[]> {
  const p50 = await times(ctx, purpose.key);
  const tokens = await meanTokens(ctx, purpose.key);
  return MODELS.map((m) => {
    const price = config.prices?.[m.model] ?? m.prices;
    return {
      provider: m.provider,
      model: m.model,
      inputUsdPerM: price.input,
      outputUsdPerM: price.output,
      p50Ms: p50.get(`${m.provider}/${m.model}`) ?? null,
      // USD per million tokens is micro-USD per token.
      perCallMicroUsd: tokens && Math.round(tokens.in * price.input + tokens.out * price.output),
      ...fitOf(ctx, config, purpose, m),
    };
  });
}
