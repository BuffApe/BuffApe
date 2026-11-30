import * as contract from '@buffcore/contracts/identity';
import { handle, pageOf } from '@buffcore/server';
import * as offers from './part-offers.ts';

export const partRoutes = [
  handle(
    contract.offerPart,
    ({ params, body }, ctx) =>
      offers.offerPart(ctx, params.accountId, { type: params.type, id: params.id }, body),
    {
      describe: async (_input, ctx) => ({
        effects: [ctx.t('identity.effects.offerPart')],
        undo: ctx.t('identity.undo.offerPart'),
      }),
    },
  ),
  handle(
    contract.revokePartOffer,
    async ({ params }, ctx) => {
      await offers.revokePartOffer(ctx, params.accountId, params.offerId);
      return { ok: true };
    },
    {
      describe: async (_input, ctx) => ({
        effects: [ctx.t('identity.effects.revokePartOffer')],
        undo: null,
      }),
    },
  ),
  handle(
    contract.acceptPart,
    async ({ body }, ctx) => {
      await offers.acceptPart(ctx, body.token, body.toAccountId);
      return { ok: true };
    },
    {
      describe: async (_input, ctx) => ({
        effects: [ctx.t('identity.effects.acceptPart')],
        undo: ctx.t('identity.undo.acceptPart'),
      }),
    },
  ),
  handle(contract.listPartOffers, async ({ params, query }, ctx) =>
    pageOf(await offers.listPartOffers(ctx, params.accountId, query), query.limit),
  ),
];
