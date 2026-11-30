import {
  type ActionRule,
  APPROVAL,
  type Rule,
  type RuleRow,
  ActionRule as RuleSchema,
} from '@buffcore/contracts/rules';
import type { InferEntity } from '@buffcore/db';
import {
  type App,
  AppError,
  actionTitle,
  type Contribution,
  type Ctx,
  type FoundRoute,
  notFound,
  registry,
} from '@buffcore/server';
import { listItems } from '../inbox/index.ts';
import { OWNERS } from './decide.ts';
import { RuleEdit } from './entities.ts';
import { fieldsOf } from './fields.ts';

/**
 * The rules in force (AUTOMATION.md): each action's default rules, contributed by packages
 * (`defaultRules.add(…)`), unless an Owner changed them; an Owner's rules for an action replace its
 * defaults. Rules and approval decisions take none: nobody may lock them away or hold a reason.
 */

type Edit = InferEntity<typeof RuleEdit>;

/** Actions whose rules can't be set: rules and both doors for approval decisions. */
const ownAction = (action: string) =>
  action.startsWith('rules.') ||
  action === 'automation.approve_draft' ||
  action === 'automation.reject_draft';

/** The owner's check on a contributed action's defaults, at start. */
function checkDefaults(rules: readonly ActionRule[], action: string): string | undefined {
  if (ownAction(action)) return "the rules package's own actions take no rules";
  for (const rule of rules) {
    const parsed = RuleSchema.safeParse(rule);
    if (!parsed.success)
      return `a rule for "${action}" isn't one: ${parsed.error.issues[0]?.message}`;
  }
  return undefined;
}

const defaults = registry<readonly ActionRule[]>('rules.defaults', { check: checkDefaults });

/**
 * Default rules a package contributes, in order, by action: `contributes: [defaultRules.add({
 * action: 'bookings.book', when: [['body.party', '>', 8]], do: 'approve', approvers: ['staff'] })]`.
 * One package gives an action's defaults; a second stops the start.
 */
export const defaultRules = {
  name: defaults.name,
  add(...rules: Rule[]): Contribution {
    const byAction: Record<string, ActionRule[]> = {};
    for (const { action, ...rule } of rules) {
      byAction[action] = [...(byAction[action] ?? []), rule as ActionRule];
    }
    return defaults.add(byAction);
  },
  /** An action's defaults; none when no package gives any. */
  of: (app: App, action: string): readonly ActionRule[] => defaults.entries(app).get(action) ?? [],
};

/** How long an instance trusts the Owner's rules it read: an edit reaches every instance within this. */
export const RULES_CACHE_MS = 5_000;

const cache = new WeakMap<App, { at: number; edits: Map<string, Edit> }>();

/** Every Owner's change, through the cache, read on its own (never a caller's transaction). */
async function ownersEdits(app: App): Promise<Map<string, Edit>> {
  const hit = cache.get(app);
  if (hit && Date.now() - hit.at < RULES_CACHE_MS) return hit.edits;
  const rows = await app.orm.em.fork().find(RuleEdit, {});
  const edits = new Map(rows.map((e) => [e.action, e]));
  cache.set(app, { at: Date.now(), edits });
  return edits;
}

/**
 * An action's rules in force and the Owner's change, read through a cache of a few seconds, as
 * Services are (not once per call): an Owner's edit takes effect at once on the instance that saved
 * it and within `RULES_CACHE_MS` on the others.
 */
export async function rulesInForce(
  ctx: Ctx,
  action: string,
): Promise<{ rules: readonly ActionRule[]; edit: Edit | null }> {
  // Ignore earlier saved rules too: a decision's private reason must never enter a held call.
  if (ownAction(action)) return { rules: [], edit: null };
  const edit = (await ownersEdits(ctx.app)).get(action) ?? null;
  return { rules: edit?.rules ?? defaultRules.of(ctx.app, action), edit };
}

/** The action in the reader's language (the kernel's, kept here for the packages that read it from rules). */
export { actionTitle };

/** Every action that takes rules, in composition order. */
export const ruledActions = (app: App): FoundRoute[] =>
  [...app.composition.actions.values()].filter((f) => f.route.action && !ownAction(f.key));

/**
 * Whether a rule in force or an open hold names one of these roles among its approvers
 * (identity's `approves`, so the console shows Approvals to them). Holds keep their recorded roles
 * even after their rule changes or no longer applies, and are read fresh so closing one counts.
 */
export async function approvesAny(ctx: Ctx, roles: readonly string[]): Promise<boolean> {
  if (roles.length === 0) return false;
  const edits = await ownersEdits(ctx.app);
  const named = ruledActions(ctx.app).some((f) =>
    (edits.get(f.key)?.rules ?? defaultRules.of(ctx.app, f.key)).some(
      (rule) => rule.do === 'approve' && (rule.approvers ?? OWNERS).some((a) => roles.includes(a)),
    ),
  );
  if (named) return true;
  const pending = await listItems(
    ctx,
    {
      kind: APPROVAL,
      status: 'open',
      limit: 1,
      detailAny: { key: 'approvers', values: roles },
    },
    'oldest',
  );
  return pending.length > 0;
}

function toRow(ctx: Ctx, found: FoundRoute, edit: Edit | null | undefined): RuleRow {
  const mark = found.route.action ?? { risk: 'low' };
  const given = defaultRules.of(ctx.app, found.key);
  return {
    action: found.key,
    title: actionTitle(ctx.t, found.key),
    risk: mark.risk,
    alwaysHuman: Boolean(mark.alwaysHuman),
    rules: [...(edit?.rules ?? given)],
    defaults: [...given],
    changedAt: edit?.changedAt.toISOString() ?? null,
    changedBy: edit?.changedBy ?? null,
    fields: fieldsOf(found),
  };
}

/** Every action and its rules, for the Owner. */
export async function ruleRows(ctx: Ctx): Promise<RuleRow[]> {
  const edits = new Map((await ctx.em.find(RuleEdit, {})).map((e) => [e.action, e]));
  return ruledActions(ctx.app).map((found) => toRow(ctx, found, edits.get(found.key)));
}

/**
 * Set an action's rules, replacing its defaults, or go back to them (`null`). An always-human
 * Owner action, asked first; its route's audit row is the history.
 */
export async function saveRules(
  ctx: Ctx,
  action: string,
  rules: readonly ActionRule[] | null,
): Promise<RuleRow> {
  const found = ruledActions(ctx.app).find((f) => f.key === action);
  if (!found) {
    if (ownAction(action)) throw new AppError('validation_failed', { action: 'takes no rules' });
    throw notFound({ action });
  }
  const edit =
    rules === null
      ? await ctx.em.nativeDelete(RuleEdit, { action }).then(() => null)
      : await ctx.em.upsert(RuleEdit, {
          action,
          rules: [...rules],
          changedAt: new Date(),
          changedBy: ctx.actor?.id ?? 'system',
        });
  // This instance reads the change at once; the others within `RULES_CACHE_MS`.
  cache.delete(ctx.app);
  return toRow(ctx, found, edit);
}
