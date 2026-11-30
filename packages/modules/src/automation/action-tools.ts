import type { RouteDef } from '@buffcore/contracts';
import { DraftRule } from '@buffcore/contracts/automation';
import {
  type ActionInput,
  type Ctx,
  type FoundRoute,
  findRoute,
  isAppError,
  isWaiting,
  runAction,
  type Waiting,
} from '@buffcore/server';
import { z } from 'zod';
import { type AiTool, aiConfig, defineTool, findPurpose } from '../ai/index.ts';
import { citeRule } from './drafts.ts';

/**
 * Agents act through actions (AUTOMATION.md): the code names an agent's actions, and each call is
 * an agent's call to the action (`runAction`), meeting the doors and the action's rule like an MCP
 * client's. So it waits for a person as an AI draft (with no rule, always), runs where a rule lets
 * agents run it, or is refused. The purpose's class must be able to receive what the action carries.
 */

/** An agent's call to an action. */
export interface ProposedAction {
  /** The agent's purpose: the actor's ID, and its class decides which actions it may call. */
  purpose: string;
  /** `<module>.<name>`. */
  action: string;
  input: ActionInput;
  /** The playbook rule it follows, shown on the draft. */
  rule?: DraftRule;
}

/**
 * The action or read an agent of `purpose` may call: offered to machines and agents, carrying only
 * sensitive kinds the purpose's class receives (`receives` on the `ai` class). Anything else is a
 * mistake in the code that names it, so it throws.
 */
function actionFor(ctx: Ctx, purpose: string, key: string): FoundRoute {
  const found = findRoute(ctx.app, key);
  if (!found?.route.mcp || (!found.route.action && found.route.method !== 'GET')) {
    throw new Error(`"${key}" is not an action offered to machines and agents`);
  }
  // An agent has no roles, and a read has no rule to stop it: a read behind roles is not its tool.
  if (!found.route.action && found.route.roles) {
    throw new Error(`"${key}" is a read behind roles, and an agent has none`);
  }
  const cls = findPurpose(ctx, purpose).class;
  const receives = aiConfig(ctx.app).classes[cls]?.receives ?? [];
  const kept = (found.route.carries ?? []).filter((kind) => !receives.includes(kind));
  if (kept.length > 0) {
    throw new Error(
      `"${key}" carries ${kept.join(', ')}, which "${purpose}" (class "${cls}") may not receive`,
    );
  }
  return found;
}

/** What an agent's call did: it waits for a person, or a rule let it run (`done`, its answer). */
export type Proposed = Waiting | { done: unknown };

/**
 * Propose an action as an agent of `purpose`, e.g. from a job that wrote the text with one call:
 * it waits for a person as an AI draft citing `rule`, runs where a rule lets agents run it, or
 * throws as the route would (`rule_refused`, `forbidden`, `validation_failed`). The agent is the
 * actor of its audit row.
 */
export async function proposeAction(ctx: Ctx, proposed: ProposedAction): Promise<Proposed> {
  const { key } = actionFor(ctx, proposed.purpose, proposed.action);
  const agent: Ctx = { ...ctx, actor: { kind: 'agent', id: proposed.purpose } };
  const answer = await runAction(agent, key, proposed.input);
  if (!isWaiting(answer)) return { done: answer };
  if (proposed.rule) await citeRule(ctx, answer.waiting.itemId, proposed.rule);
  return answer;
}

type ToolInput = { params?: unknown; query?: unknown; body?: unknown; rule?: DraftRule };

/** The route's parts as one tool input, and the rule the model cites. */
export const toolInput = (route: RouteDef) =>
  z.object({
    ...(route.params ? { params: route.params } : {}),
    ...(route.query ? { query: route.query } : {}),
    ...(route.body ? { body: route.body } : {}),
    ...(route.action
      ? { rule: DraftRule.optional().describe('The playbook rule this follows, quoted') }
      : {}),
  }) as unknown as z.ZodType<ToolInput>;

/** Shared by action agents and the operator's read-only assistant. */
export const toolDescription = (route: RouteDef): string =>
  `${route.description ?? `${route.method} ${route.path}`}${route.action ? ' Its rule decides: it may wait for a person to approve it, run, or be refused; the answer says which.' : ''}`;

/**
 * An agent's actions and offered reads as tools for `ai.agent()` or a call with tools, named as
 * MCP names them
 * (`<module>_<name>`): `tools: actionTools(ctx, { purpose, actions: ['inbox.reply_to_report'] })`.
 * A call answers `{ waiting: { displayId } }`, the draft's ID people read (no record ID reaches
 * the model), `{ done: <answer> }` where a rule lets agents run it, or `{ refused: <code>,
 * details? }` so the model can say why. An action that isn't offered, or carries what the class
 * may not receive, throws here, before the model sees any tool.
 */
export function actionTools(
  ctx: Ctx,
  options: { purpose: string; actions: readonly string[] },
): Record<string, AiTool> {
  const tools: Record<string, AiTool> = {};
  for (const action of options.actions) {
    const { module, route } = actionFor(ctx, options.purpose, action);
    tools[`${module}_${route.name}`] = defineTool({
      description: toolDescription(route),
      input: toolInput(route),
      run: async ({ rule, ...input }) => {
        try {
          const proposed = { purpose: options.purpose, action, input, ...(rule ? { rule } : {}) };
          const answer = await proposeAction(ctx, proposed);
          if ('done' in answer) return answer;
          return { waiting: { displayId: answer.waiting.displayId } };
        } catch (error) {
          if (!isAppError(error)) throw error;
          return { refused: error.code, ...(error.details ? { details: error.details } : {}) };
        }
      },
    }) as AiTool;
  }
  return tools;
}
