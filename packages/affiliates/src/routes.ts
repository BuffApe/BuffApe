import { randomBytes } from 'node:crypto';
import { findAccount } from '@buffcore/modules/identity';
import { AppError, handle } from '@buffcore/server';
import * as c from './contract.ts';
import { Affiliate, Link, Terms } from './entity.ts';
import { activeAffiliate, countClick } from './links.ts';
import { register } from './sellers.ts';
import { settings } from './settings.ts';
import { approve, payoutCsv, statement } from './statements.ts';

const effects = (key: string) => ({
  describe: async (_input: unknown, ctx: Parameters<typeof countClick>[0]) => ({
    effects: [ctx.t(`affiliates.effects.${key}`)],
    undo: null,
  }),
});

export const routes = [
  handle(c.click, ({ params, query }, ctx) => countClick(ctx, params.code, query.to)),
  handle(
    c.createAffiliate,
    async ({ body }, ctx) => {
      if (body.accountId && !(await findAccount(ctx.em, body.accountId)))
        throw new AppError('not_found');
      const row = ctx.em.create(Affiliate, {
        email: body.email.trim().toLowerCase(),
        accountId: body.accountId ?? null,
      });
      await ctx.em.flush();
      return { id: row.id };
    },
    effects('create_affiliate'),
  ),
  handle(
    c.closeAffiliate,
    async ({ params }, ctx) => {
      const row = await activeAffiliate(ctx, params.affiliateId);
      row.closedAt = new Date();
      await ctx.em.flush();
      return { ok: true as const };
    },
    effects('close_affiliate'),
  ),
  handle(
    c.createLink,
    async ({ params, body }, ctx) => {
      await activeAffiliate(ctx, params.affiliateId);
      const code = randomBytes(12).toString('base64url');
      ctx.em.create(Link, { affiliateId: params.affiliateId, code, placement: body.placement });
      await ctx.em.flush();
      return { code, url: `${ctx.app.env.APE_API_URL}/v1/ext/affiliates/links/${code}` };
    },
    effects('create_link'),
  ),
  handle(
    c.publishTerms,
    async (_req, ctx) => {
      const config = settings(ctx.app);
      const row = ctx.em.create(Terms, {
        rates: config.rates,
        durationMonths: config.durationMonths,
      });
      await ctx.em.flush();
      return { id: row.id };
    },
    effects('publish_terms'),
  ),
  handle(
    c.registerClient,
    async ({ params, body }, ctx) => {
      await register(ctx, body.accountId, params.affiliateId);
      return { ok: true as const };
    },
    effects('register_client'),
  ),
  handle(c.getStatement, async ({ params, query }, ctx) => ({
    rows: await statement(ctx, query.month, params.affiliateId),
  })),
  handle(c.exportPayouts, async ({ query }, ctx) => ({ csv: await payoutCsv(ctx, query.month) })),
  handle(c.approvePayout, async ({ params, body }, ctx) => {
    await approve(ctx, params.affiliateId, body.month, body.currency);
    return { ok: true as const };
  }),
];
