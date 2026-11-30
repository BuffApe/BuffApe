import type { ActionMark } from '@buffcore/contracts';
import {
  AI_DRAFT,
  DIALS,
  type Dial,
  type DialRecords,
  type DialRow,
  DRAFT_RESOLUTIONS,
  listDials,
  setDial,
} from '@buffcore/contracts/automation';
import type { ActionRule, RuleRow, RuleWho } from '@buffcore/contracts/rules';
import type { T } from '@buffcore/i18n';
import {
  type Actor,
  type App,
  AppError,
  type Ctx,
  type FoundRoute,
  handle,
  notFound,
  reachableRoutes,
} from '@buffcore/server';
import { countResolved } from '../inbox/index.ts';
import { actionTitle, ruleRows, rulesInForce, saveRules } from '../rules/index.ts';

/**
 * Dials (AUTOMATION.md), on the `rules` package's rules: an action's dial is its rule for machines
 * and agents on every input (`{ who: ['machines', 'agents'], do }`), which Automation › Dials
 * shows and sets. Off refuses their calls; Draft and Ask first make them wait for a person as AI
 * drafts. An action without such a rule has the dial its risk gives; one whose rules run machines'
 * calls has no dial, so it isn't listed (its rules are, by `GET /v1/admin/rules`).
 */

/** How far back the dials' records count. */
export const RECORD_DAYS = 30;

/** Draft for a high-risk action, Ask first for a low-risk one: what a machine meets with no rule. */
export const defaultDial = (mark: ActionMark): Dial =>
  mark.risk === 'high' ? 'draft' : 'ask_first';

/** The dials an action may have, in order: an always-human one never goes past Ask first. */
export const allowedDials = (mark: ActionMark): readonly Dial[] =>
  mark.alwaysHuman ? DIALS.slice(0, DIALS.indexOf('ask_first') + 1) : DIALS;

/** Who a dial is about. */
const MACHINES: readonly RuleWho[] = ['machines', 'agents'];

/** The rule a dial is. */
const dialRule = (dial: Dial): ActionRule =>
  dial === 'off'
    ? { who: [...MACHINES], do: 'refuse' }
    : { who: [...MACHINES], do: 'approve', ...(dial === 'draft' ? { edit: true } : {}) };

const isDialRule = (rule: ActionRule) =>
  !rule.when &&
  rule.who?.length === MACHINES.length &&
  MACHINES.every((w) => rule.who?.includes(w));

/** A rule a machine's call meets on every input, unless a rule with a condition matches first. */
const forMachines = (rule: ActionRule) =>
  !rule.when && (!rule.who || rule.who.includes('machines'));

/**
 * The dial a machine's call meets under an action's rules; null when a rule runs it, which no dial
 * says (an always-human action never runs for a machine: it waits as its risk says).
 */
export function dialOf(rules: readonly ActionRule[], mark: ActionMark): Dial | null {
  const rule = rules.find(forMachines);
  if (!rule) return defaultDial(mark);
  if (rule.do === 'refuse') return 'off';
  if (rule.do === 'approve') return rule.edit ? 'draft' : 'ask_first';
  return mark.alwaysHuman ? defaultDial(mark) : null;
}

/** The rules with this dial: its rule replaces the old one, before the first that would shadow it. */
export function withDial(rules: readonly ActionRule[], dial: Dial): ActionRule[] {
  const kept = rules.filter((rule) => !isDialRule(rule));
  const at = kept.findIndex(forMachines);
  return at < 0
    ? [...kept, dialRule(dial)]
    : [...kept.slice(0, at), dialRule(dial), ...kept.slice(at)];
}

/** An action a machine or an agent can reach, with its key (`<module>.<name>`). */
export interface DialAction extends FoundRoute {
  mark: ActionMark;
}

/** Door rules only: an agent has no roles, so this reaches every route the doors let through. */
const MACHINE: Actor = { kind: 'agent', id: 'automation' };

/** Every action machines and agents can reach, in module order: offered and carrying only kinds let out. */
export function dialActions(app: App): DialAction[] {
  return reachableRoutes(app, MACHINE).flatMap((found) =>
    found.route.action ? [{ ...found, mark: found.route.action }] : [],
  );
}

const none = (): DialRecords => ({ approved: 0, edited: 0, rejected: 0 });

/**
 * What people did with each action's drafts since `since`, by its key: the drafts' resolutions are
 * the dials' record (each approval and rejection is also in the audit log).
 */
export async function dialRecords(ctx: Ctx, since: Date): Promise<Map<string, DialRecords>> {
  const counts = await countResolved(ctx, {
    kind: AI_DRAFT,
    by: 'action',
    since,
    resolutions: DRAFT_RESOLUTIONS,
  });
  return new Map([...counts].map(([action, n]) => [action, { ...none(), ...n }]));
}

function toRow(
  t: T,
  action: DialAction,
  dial: Dial,
  rules: RuleRow,
  records: DialRecords,
): DialRow {
  return {
    action: action.key,
    title: actionTitle(t, action.key),
    risk: action.mark.risk,
    alwaysHuman: Boolean(action.mark.alwaysHuman),
    dial,
    defaultDial: defaultDial(action.mark),
    dials: [...allowedDials(action.mark)],
    changedAt: rules.changedAt,
    changedBy: rules.changedBy,
    records,
  };
}

const recordsSince = () => new Date(Date.now() - RECORD_DAYS * 86_400_000);

/** Every dial, for Automation › Dials. */
export async function dialRows(ctx: Ctx): Promise<DialRow[]> {
  const ruled = new Map((await ruleRows(ctx)).map((row) => [row.action, row]));
  const records = await dialRecords(ctx, recordsSince());
  return dialActions(ctx.app).flatMap((a) => {
    const rules = ruled.get(a.key);
    const dial = rules && dialOf(rules.rules, a.mark);
    return rules && dial ? [toRow(ctx.t, a, dial, rules, records.get(a.key) ?? none())] : [];
  });
}

/** Set an action's dial (an always-human Owner action, asked first; the server audits the route). */
export async function changeDial(ctx: Ctx, key: string, dial: Dial): Promise<DialRow> {
  const action = dialActions(ctx.app).find((a) => a.key === key);
  if (!action) throw notFound({ action: key });
  if (!allowedDials(action.mark).includes(dial)) {
    throw new AppError('validation_failed', { dials: allowedDials(action.mark) });
  }
  const { rules } = await rulesInForce(ctx, key);
  const row = await saveRules(ctx, key, withDial(rules, dial));
  const records = (await dialRecords(ctx, recordsSince())).get(key) ?? none();
  return toRow(ctx.t, action, dial, row, records);
}

export const dialRoutes = [
  handle(listDials, async (_req, ctx) => ({ items: await dialRows(ctx) })),
  handle(setDial, ({ params, body }, ctx) => changeDial(ctx, params.action, body.dial)),
];
