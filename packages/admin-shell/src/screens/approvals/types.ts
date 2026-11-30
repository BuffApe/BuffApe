// Automation › Approvals (E5): calls an action's rule
// held for a person. The wiring reads the rules package's waiting calls (inbox items), putting
// names where they hold IDs and the action's input in words.
import type { ActionRule, RuleField, RuleRole } from '../rules/types.ts';

export type ApprovalsTab = 'waiting' | 'decided';

/** The door a call came through: the app, the console, an API key, an MCP client or an agent. */
export type ApprovalDoor = 'app' | 'console' | 'api-key' | 'mcp' | 'agent';

/** Who asked, by name, and through which door; an MCP client acts for a person (`for`). */
export interface ApprovalCaller {
  name: string;
  door: ApprovalDoor;
  for?: string;
}

/** One input the action takes, in words. */
export interface ApprovalField {
  key: string;
  label: string;
  value: string;
  /** Several lines (a reply's text). */
  long?: boolean;
}

/** Authorized displayed fields of an opened approval; the product reads its own evidence. */
export interface ApprovalEvidenceProps {
  id: string;
  actionKey: string;
  fields: readonly ApprovalField[];
}

export type ApprovalResolution = 'approved' | 'edited' | 'declined';

/** One held call. */
export interface ApprovalRow {
  id: string;
  displayId: string;
  /** The action, in words ("Refund a payment"). */
  action: string;
  /** `<package>.<name>`. */
  actionKey: string;
  caller: ApprovalCaller;
  askedAt: string;
  /** The rule that held it, and the words of the fields its conditions name. */
  rule: ActionRule;
  ruleFields: readonly RuleField[];
  /** The input as asked. */
  fields: readonly ApprovalField[];
  /** What running it changes, one line each, in the action's own words. */
  effects: readonly string[];
  /** Null while it waits. */
  decided: { resolution: ApprovalResolution; by: string; at: string; decisionNote?: string } | null;
}

export interface ApprovalsData {
  tab: ApprovalsTab;
  /** Waiting oldest first, or decided newest first, as the tab says. */
  rows: readonly ApprovalRow[];
  roles: readonly RuleRole[];
}
