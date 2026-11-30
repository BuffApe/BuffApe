// Rules and approvals (the `rules` package, AUTOMATION.md): what a call to an action does, and
// the calls that wait for a person.
import { z } from 'zod';
import { zId } from '../common.ts';
import { route } from '../route.ts';

/**
 * Who a rule is about: people (members and operators, in the app or the console), machines (API
 * keys, MCP clients) and agents. A rule without `who` is about everyone.
 */
export const RULE_WHO = ['people', 'machines', 'agents'] as const;
export type RuleWho = (typeof RULE_WHO)[number];

/** What a call does: runs, waits for a person to approve it, or is refused (`rule_refused`). */
export const RULE_DO = ['run', 'approve', 'refuse'] as const;
export type RuleDo = (typeof RULE_DO)[number];

export const COMPARISONS = ['=', '!=', '>', '>=', '<', '<='] as const;
export type Comparison = (typeof COMPARISONS)[number];

/**
 * `[field, comparison, value]`: a field of the action's input, as its route checked it
 * (`body.amount`, `params.accountId`), compared with a value. `>` and the like compare numbers
 * with numbers and text with text; a missing field never matches.
 */
export const RuleCondition = z.tuple([
  z.string().regex(/^(params|query|body)(\.[A-Za-z0-9_]+)+$/, 'params.…, query.… or body.…'),
  z.enum(COMPARISONS),
  z.union([z.string().max(200), z.number(), z.boolean()]),
]);
export type RuleCondition = z.infer<typeof RuleCondition>;

const ruleFields = {
  who: z.array(z.enum(RULE_WHO)).min(1).optional(),
  /** Every condition must hold; none means every call. */
  when: z.array(RuleCondition).min(1).max(10).optional(),
  do: z.enum(RULE_DO),
  /** `approve`: the roles that may approve it; an Owner always may. Default: the Owners. */
  approvers: z.array(z.string().min(1).max(50)).min(1).max(10).optional(),
  /** `approve`: the approver may change its body before it runs (a draft, today's Draft dial). */
  edit: z.boolean().optional(),
};

const onlyApprove = (rule: { do: RuleDo; approvers?: unknown; edit?: unknown }) =>
  rule.do === 'approve' || (rule.approvers === undefined && rule.edit === undefined);
const onlyApproveMessage = { message: 'approvers and edit go with do: approve' };

/** A rule as stored under its action: the action's rules are a list, and the first that matches wins. */
export const ActionRule = z.strictObject(ruleFields).refine(onlyApprove, onlyApproveMessage);
export type ActionRule = z.infer<typeof ActionRule>;

/** A rule with its action's key (`<package>.<name>`), as a package contributes a default. */
export const Rule = z
  .strictObject({ action: z.string().min(1).max(200), ...ruleFields })
  .refine(onlyApprove, onlyApproveMessage);
export type Rule = z.infer<typeof Rule>;

/** A field of an action's input a condition can name (`body.amount`), and its kind of value. */
export const RuleField = z.object({
  key: z.string(),
  type: z.enum(['number', 'text', 'yes-no']),
});
export type RuleField = z.infer<typeof RuleField>;

/** One action and its rules. */
export const RuleRow = z.object({
  /** `<package>.<name>`. */
  action: z.string(),
  /** The action in the reader's language (its package's `<package>.actions.<name>`), else its key. */
  title: z.string(),
  risk: z.enum(['low', 'high']),
  alwaysHuman: z.boolean(),
  /** The rules in force, first match first: the Owner's when they changed them, else the defaults. */
  rules: z.array(ActionRule),
  /** What its packages contribute; with none, people run and machines and agents wait for a person. */
  defaults: z.array(ActionRule),
  /** The Owner's last change and who made it; null while the defaults stand. */
  changedAt: z.iso.datetime().nullable(),
  changedBy: z.string().nullable(),
  /** The fields of its input a condition can name: its path's, query's and body's plain values. */
  fields: z.array(RuleField),
});
export type RuleRow = z.infer<typeof RuleRow>;

export const listRules = route({
  method: 'GET',
  path: '/v1/admin/rules',
  response: z.object({ items: z.array(RuleRow) }),
  roles: ['owner'],
  name: 'list_rules',
  description:
    "Every action and its rules: who may run it at once, whose call waits for a person, and whose is refused. The first rule that matches a call decides; with none, a person's call runs and a machine's or an agent's waits.",
  closedBecause: "An operator's console action",
});

export const setRules = route({
  method: 'PUT',
  path: '/v1/admin/rules/:action',
  params: z.object({ action: z.string().min(1).max(200) }),
  /** The action's rules in order, replacing its defaults; null goes back to the defaults. */
  body: z.object({ rules: z.array(ActionRule).max(20).nullable() }),
  response: RuleRow,
  roles: ['owner'],
  name: 'set_rules',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "Set an action's rules, replacing its defaults, or null to go back to them. An always-human action never runs at once for a machine or an agent, whatever its rules say.",
  closedBecause: "An operator's console action",
});

/** The inbox kind of a call waiting for a person, as v0.6's AI drafts stored it. */
export const APPROVAL = 'ai_draft';

const approvalParams = z.object({ itemId: zId });

/** A person's optional, plain-text decision reason; never part of the held action's input. */
export const decisionNoteSchema = z
  .string()
  .trim()
  .max(1000)
  .transform((note) => note || undefined)
  .optional();

export const approveCall = route({
  method: 'POST',
  path: '/v1/admin/approvals/:itemId/approve',
  params: approvalParams,
  /** `{}` runs it as asked; `{ body }`, with the body you edited (when its rule lets you edit). */
  body: z.object({ body: z.unknown().optional(), decisionNote: decisionNoteSchema }),
  response: z.object({ resolution: z.enum(['approved', 'edited']) }),
  name: 'approve_call',
  action: { risk: 'high', alwaysHuman: true },
  description:
    'Approve a waiting call: it runs once, as who asked, and the audit log names them and you. Only an operator with an approver role (an Owner always) decides it, in the console. If it fails, it stays open.',
  closedBecause: "An operator's console action",
});

export const rejectCall = route({
  method: 'POST',
  path: '/v1/admin/approvals/:itemId/reject',
  params: approvalParams,
  body: z.object({ decisionNote: decisionNoteSchema }).default({}),
  response: z.object({ resolution: z.literal('rejected') }),
  name: 'reject_call',
  action: { risk: 'low', alwaysHuman: true },
  description: 'Close a waiting call without running it.',
  closedBecause: "An operator's console action",
});
