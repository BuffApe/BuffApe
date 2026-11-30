import { approveCall, listRules, rejectCall, setRules } from '@buffcore/contracts/rules';
import { handle } from '@buffcore/server';
import { approve, reject } from './approvals.ts';
import { ruleRows, saveRules } from './store.ts';

export const routes = [
  handle(listRules, async (_req, ctx) => ({ items: await ruleRows(ctx) })),
  handle(setRules, ({ params, body }, ctx) => saveRules(ctx, params.action, body.rules)),
  handle(approveCall, ({ params, body }, ctx) => approve(ctx, params.itemId, body)),
  handle(rejectCall, async ({ params, body }, ctx) => {
    const { action, caller } = await reject(ctx, params.itemId, body);
    // An approver's route has no roles to audit it by; the decision is still the log's.
    await ctx.app.hooks.call('server.audit', ctx, {
      action: `rules.${rejectCall.name}`,
      objectType: 'item',
      objectId: params.itemId,
      result: 'ok',
      detail: { action, requestedBy: caller },
    });
    return { resolution: 'rejected' as const };
  }),
];
