import type { ActionRule, RuleWho } from '@buffcore/contracts/rules';
import {
  type ActionCall,
  AppError,
  addedKindOf,
  type Ctx,
  hookPoint,
  RULE_STEP,
  type RuleStep,
} from '@buffcore/server';
import { isOwnAsk, REQUESTER, requestApproval } from './approvals.ts';
import { type Decision, decide, matches, whoOf } from './decide.ts';
import { rulesInForce } from './store.ts';

/**
 * The rule step (the kernel contract, §5): the pipeline asks it about every call to an action,
 * through every door, after access and before the handler. It runs the call, holds it for a person
 * (`{ waiting }`), or refuses it (`rule_refused`).
 */

/** The rule step's hook point: only the rules package's answer is read (`doors.ts`). */
export const ruleStepPoint = hookPoint<RuleStep>(RULE_STEP, 'first');

/** What a call by `who` would do now, without doing it (e.g. a job that would propose one). */
export async function ruleFor(ctx: Ctx, call: ActionCall, who: RuleWho): Promise<Decision> {
  const { rules } = await rulesInForce(ctx, call.action);
  return decide(rules, call, who);
}

export const ruleStep: RuleStep = async (ctx, call) => {
  const who = ctx.flow ? 'machines' : whoOf(ctx.actor, addedKindOf(ctx.app, ctx.actor));
  const { rules } = await rulesInForce(ctx, call.action);
  const decision = decide(rules, call, who);
  if (decision.do === 'run') return null;
  if (decision.do === 'refuse') throw new AppError('rule_refused');
  if (ctx.flow)
    throw new AppError({ code: 'ask_first', status: 403, messageKey: 'core.errors.forbidden' });
  const { approvers, edit } = decision;
  // The rule that held it, for Approvals to say why it waits; with none, what holds it unruled.
  const matched = rules.find((r) => matches(r, who, call.input));
  const rule: ActionRule =
    matched?.do === 'approve' ? matched : { who: [who], do: 'approve', ...(edit ? { edit } : {}) };
  // Waiting by default (no rule held it), a member's own AI client or key waits for that member.
  const own = matched?.do !== 'approve' && isOwnAsk(ctx.actor, [REQUESTER]);
  const held = own
    ? { action: call.action, input: call.input, approvers: [REQUESTER], edit: false, rule }
    : { action: call.action, input: call.input, approvers, edit, rule };
  return { waiting: await requestApproval(ctx, held) };
};
