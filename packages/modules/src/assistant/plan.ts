import type { AssistantAnswer, AssistantOutput } from '@buffcore/contracts/automation';
import { type Ctx, findRoute, reachableRoutes } from '@buffcore/server';
import { toolInput } from '../automation/index.ts';
import { receivesOf } from './purpose.ts';

type Step = NonNullable<AssistantAnswer['plan']>['steps'][number];
/** Check only; never invoke an action while interpreting a model's draft. */
export function checkPlan(ctx: Ctx, plan: AssistantOutput['plan']): AssistantAnswer['plan'] {
  if (!plan) return null;
  const reachable = new Set(ctx.actor ? reachableRoutes(ctx.app, ctx.actor).map((r) => r.key) : []);
  const receives = receivesOf(ctx.app);
  const allowOut = ctx.app.product.connect?.allowOut ?? [];
  return {
    title: plan.title,
    steps: plan.steps.map((step): Step => {
      const found = findRoute(ctx.app, step.actionKey);
      let reason: Step['reason'] = null;
      if (!found || !reachable.has(step.actionKey)) reason = 'unreachable';
      else if (!found.route.action) reason = 'not_action';
      else if (!found.route.mcp) reason = 'closed';
      else if (
        !(found.route.carries ?? []).every(
          (kind) => receives.includes(kind) && allowOut.includes(kind),
        )
      )
        reason = 'carries';
      const parsed = !reason && found ? toolInput(found.route).safeParse(step.input) : null;
      if (parsed && !parsed.success) reason = 'bad_input';
      const field = parsed && !parsed.success ? parsed.error.issues[0]?.path.join('.') : undefined;
      return {
        actionKey: step.actionKey,
        input: step.input,
        summary: step.summary,
        when: step.when,
        state: reason ? 'refused' : 'proposed',
        reason,
        ...(field ? { refusal: { field, reason: 'bad_input' as const } } : {}),
      };
    }),
  };
}
