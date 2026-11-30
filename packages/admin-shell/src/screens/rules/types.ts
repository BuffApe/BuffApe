// Automation › Rules (E5): each action and the rules
// that decide what a call to it does. The wiring reads them from `GET /v1/admin/rules`, with the
// fields of each action's input in words and the person who changed them by name.
import type { ActionRule } from '@buffcore/contracts/rules';

export type { ActionRule, Comparison, RuleDo, RuleWho } from '@buffcore/contracts/rules';

/** A field of an action's input a condition can name, in the reader's words. */
export interface RuleField {
  /** `body.amount`, as the route checks it. */
  key: string;
  label: string;
  type: 'number' | 'text' | 'yes-no';
}

/** One action and its rules, as the list shows it. */
export interface RuleAction {
  /** `<package>.<name>`. */
  key: string;
  /** The action in the reader's language. */
  title: string;
  /** Its package, as people read it ("Billing"). */
  group: string;
  risk: 'low' | 'high';
  /** A machine's or an agent's call never runs at once. */
  alwaysHuman: boolean;
  /** The rules in force, first match first. */
  rules: readonly ActionRule[];
  /** What its package gives; with none, people run it and machines and agents wait. */
  defaults: readonly ActionRule[];
  /** The Owner's last change, by name; null while the package's defaults stand. */
  changed: { by: string; at: string } | null;
  /** The fields a condition can name. */
  fields: readonly RuleField[];
}

/** A role that may approve, in the reader's words. */
export interface RuleRole {
  key: string;
  title: string;
}

export interface RulesData {
  actions: readonly RuleAction[];
  /** Owner first: an Owner may always approve. */
  roles: readonly RuleRole[];
}
