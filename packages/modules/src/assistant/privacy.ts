import {
  onDeleteAccount,
  onDeleteSubject,
  onExportAccount,
  onRetention,
} from '../privacy/index.ts';
import { daysAgo } from '../shared/privacy.ts';
import { AssistantAskEntity } from './entity.ts';

export const assistantPrivacy = [
  onExportAccount.add(async (ctx, { userIds }) => ({
    json: {
      'assistant/asks.json':
        ctx.actor && userIds.includes(ctx.actor.id)
          ? (await ctx.em.find(AssistantAskEntity, { operatorId: ctx.actor.id })).map((row) => ({
              id: row.id,
              question: row.askText,
              state: row.state,
              createdAt: row.createdAt,
              answeredAt: row.answeredAt,
              ...(row.askPlan
                ? {
                    plan: {
                      approvals: row.askPlan.approvalId
                        ? (row.askPlan.approval?.signatures ?? []).map((s) => ({
                            id: row.askPlan?.approvalId,
                            at: s.at,
                          }))
                        : [],
                      steps: row.askPlan.steps.map(({ actionKey, state }) => ({
                        actionKey,
                        state,
                      })),
                    },
                  }
                : {}),
            }))
          : [],
    },
  })),
  onDeleteAccount.add(async (ctx, { userIds }) => {
    await ctx.em.nativeDelete(AssistantAskEntity, { operatorId: { $in: [...userIds] } });
    return {};
  }),
  onDeleteSubject.add(async (ctx, { id }) => {
    await ctx.em.nativeDelete(AssistantAskEntity, { operatorId: id });
    return {};
  }),
  onRetention.add(async (ctx) => {
    await ctx.em.execute(
      `delete from assistant_asks where created_at < ?
      and coalesce(plan->>'stage', '') not in ('running', 'waiting')`,
      [daysAgo(30)],
    );
  }),
];
