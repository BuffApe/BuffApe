import type { ActionMark, RouteDef, RouteRequest } from '@buffcore/contracts';
import type { T } from '@buffcore/i18n';
import { z } from 'zod';
import type { Actor, Ctx } from './module.ts';

// What the pipeline asks about a call to an action (the kernel contract, §5 and §6): the rule
// step, which the `rules` package answers, and an action's effects, which its draft shows.

/** A call to an action that waits for a person in the inbox: HTTP 202. */
export const Waiting = z.object({
  waiting: z.object({ itemId: z.string(), displayId: z.string() }),
});
export type Waiting = z.infer<typeof Waiting>;

/** Whether an answer is a call waiting for a person (`{ waiting }` alone). */
export const isWaiting = (value: unknown): value is Waiting =>
  typeof value === 'object' &&
  value !== null &&
  'waiting' in value &&
  Object.keys(value).length === 1;

/** A call to an action, as the rule step sees it: after access, before the handler. */
export interface ActionCall {
  /** `<package>.<name>`: the action's key. */
  action: string;
  mark: ActionMark;
  /** What the caller sent, as the route checked it: only the parts it declares. */
  input: { params: unknown; query: unknown; body: unknown };
}

/**
 * The rule step: null runs the call; `{ waiting }` holds it for a person (an approval in the
 * inbox); a refusal throws `rule_refused`. The `rules` package answers it, as `rules.step`.
 */
export type RuleStep = (ctx: Ctx, call: ActionCall) => Promise<Waiting | null>;

/** The hook point the rule step is read from: the `rules` package's own answer, and no other. */
export const RULE_STEP = 'rules.step';

/**
 * A call a person approved (`ctx.approval`), running as who asked (`ctx.actor`, as they asked):
 * the rule step lets it through, and its audit row names the approver beside them (BC-D23).
 */
export interface ApprovalRun {
  /** The approval's inbox item. */
  itemId: string;
  /** The action approved: only this action runs past the rule step. */
  action: string;
  /** Who approved it, by ID (an operator, in the console); its audit row's time is when. */
  approvedBy: Actor['id'];
}

/**
 * What running an action changes, one line each, and how to undo it (null when it can't be), in
 * the reader's language (`ctx.t`): a waiting call shows them (AUTOMATION.md).
 */
export interface ActionEffects {
  effects: readonly string[];
  undo: string | null;
}

/**
 * An action's effects for one input, read when a person opens a call waiting for them. An action
 * says what it changes where it is bound: `handle(lendBook, handler, { describe })`.
 */
export type Describe<R extends RouteDef> = (
  req: RouteRequest<R>,
  ctx: Ctx,
) => Promise<ActionEffects>;

/** The action in the reader's language, from its package's `<package>.actions.<name>`; else its key. */
export function actionTitle(t: T, key: string): string {
  return translateOr(t, key.replace('.', '.actions.'), key);
}

/**
 * A message in the reader's language, or `fallback` (shown as given) when no catalog has it: for
 * words a package may or may not translate, such as a kill switch's description.
 */
export function translateOr(t: T, key: string, fallback: string): string {
  const text = t(key);
  return text === key ? fallback : text;
}
