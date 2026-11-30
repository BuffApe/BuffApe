import type { ActionMark } from '@buffcore/contracts';
import type { ActionRule, RuleCondition, RuleWho } from '@buffcore/contracts/rules';
import {
  type ActionCall,
  type Actor,
  type ActorKindDef,
  isAddedKind,
  throughDoor,
} from '@buffcore/server';

/**
 * What a call to an action does (AUTOMATION.md): the first of the action's rules that matches the
 * caller and the input decides; with none, a person's call runs, and a machine's or an agent's
 * waits for a person (a high-risk one as a draft to edit). An always-human action never runs for a
 * machine or an agent, whatever a rule says: it waits for a person instead. Pure: no reads.
 */

export type Decision =
  | { do: 'run' }
  | { do: 'refuse' }
  | { do: 'approve'; approvers: readonly string[]; edit: boolean };

/** Who approves when a rule doesn't say. */
export const OWNERS: readonly string[] = ['owner'];

/**
 * The caller as rules name it: an agent; a machine, through a door (an API key, an MCP client) or
 * of a kind a package adds whose `kind` (its definition, `addedKindOf`) isn't read as people, an
 * unregistered one included; else a person.
 */
export function whoOf(actor: Actor | null, kind?: ActorKindDef): RuleWho {
  if (actor?.kind === 'agent') return 'agents';
  if (throughDoor(actor)) return 'machines';
  return isAddedKind(actor) && kind?.rulesAs !== 'people' ? 'machines' : 'people';
}

/** The input's value at `body.amount`; undefined when any step is missing. */
function valueAt(input: ActionCall['input'], field: string): unknown {
  let value: unknown = input;
  for (const step of field.split('.')) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, step))
      return undefined;
    value = (value as Record<string, unknown>)[step];
  }
  return value;
}

/** One condition: `=` and `!=` on equal values; the others on two numbers or two strings. */
function holds([field, comparison, expected]: RuleCondition, input: ActionCall['input']): boolean {
  const value = valueAt(input, field);
  if (value === undefined) return false;
  if (comparison === '=') return value === expected;
  if (comparison === '!=') return value !== expected;
  const comparable =
    (typeof value === 'number' && typeof expected === 'number') ||
    (typeof value === 'string' && typeof expected === 'string');
  if (!comparable) return false;
  const [a, b] = [value, expected] as [number, number];
  if (comparison === '>') return a > b;
  if (comparison === '>=') return a >= b;
  if (comparison === '<') return a < b;
  return a <= b;
}

/** Whether a rule is about this caller and every condition holds for this input. */
export const matches = (rule: ActionRule, who: RuleWho, input: ActionCall['input']): boolean =>
  (rule.who === undefined || rule.who.includes(who)) &&
  (rule.when ?? []).every((condition) => holds(condition, input));

/** A machine's or an agent's call waits for an Owner: a high-risk one as a draft to edit. */
const waitFor = (mark: ActionMark): Decision => ({
  do: 'approve',
  approvers: OWNERS,
  edit: mark.risk === 'high',
});

/** What this call does under these rules (the action's, in order). */
export function decide(
  rules: readonly ActionRule[],
  call: Pick<ActionCall, 'mark' | 'input'>,
  who: RuleWho,
): Decision {
  const rule = rules.find((r) => matches(r, who, call.input));
  if (!rule) return who === 'people' ? { do: 'run' } : waitFor(call.mark);
  if (rule.do === 'approve') {
    return { do: 'approve', approvers: rule.approvers ?? OWNERS, edit: rule.edit ?? false };
  }
  if (rule.do === 'run' && who !== 'people' && call.mark.alwaysHuman) return waitFor(call.mark);
  return { do: rule.do };
}
