// Automation › Approvals' rows from the server's answers: the held calls (`listDrafts`, each with
// the rule that held it), one opened (`getDraft`: its input and effects), the rules' fields
// (`listRules`), with names where the routes give IDs. Pure: the screen reads, these map.
import type {
  DraftCaller as CallerAnswer,
  Draft,
  DraftRow as RowAnswer,
} from '@buffcore/contracts/automation';
import type { ActionRule, RuleRow } from '@buffcore/contracts/rules';
import { draftFields, type Lookup } from '../inbox/queue-map.ts';
import type { RuleField } from '../rules/types.ts';
import type { ApprovalCaller, ApprovalDoor, ApprovalField, ApprovalRow } from './types.ts';

/** The door a call came through. */
export function doorOf(caller: CallerAnswer): ApprovalDoor {
  if (caller.via) return caller.via;
  if (caller.kind === 'agent') return 'agent';
  return caller.kind === 'operator' ? 'console' : 'app';
}

/** Who asked, by name: an API key's, an MCP client for its person, an agent's purpose, an operator. */
export function callerOf(
  caller: CallerAnswer,
  l: Lookup,
  keys: Readonly<Record<string, string>>,
  words: { keyGone: string; mcpClient: string },
): ApprovalCaller {
  const door = doorOf(caller);
  if (door === 'mcp') return { name: words.mcpClient, door, for: l.operator(caller.id) };
  if (door === 'api-key') return { name: keys[caller.credentialId ?? ''] ?? words.keyGone, door };
  if (door === 'agent') return { name: caller.id, door };
  if (door === 'console') return { name: l.operator(caller.id), door };
  return { name: l.someone('member'), door };
}

/** A field's key in words (`body.amount` → its catalog's word for `amount`). */
const fieldWord = (key: string, l: Lookup) => l.word('fields', key.split('.').at(-1) ?? key);

/** An action's fields a rule names, in words. */
export function ruleFieldsOf(rule: RuleRow | undefined, l: Lookup): RuleField[] {
  return (rule?.fields ?? []).map((f) => ({
    key: f.key,
    label: fieldWord(f.key, l),
    type: f.type,
  }));
}

/**
 * The fields the rule that held a call names, in words, read from the rule itself: an approver who
 * isn't an Owner can't read the rules list, and Approvals shows only the conditions' words.
 */
export const heldFieldsOf = (rule: ActionRule, l: Lookup): RuleField[] =>
  (rule.when ?? []).map(([key]) => ({ key, label: fieldWord(key, l), type: 'text' }));

const RESOLUTION = { approved: 'approved', edited: 'edited', rejected: 'declined' } as const;

/** A held call as the list shows it; its input and effects come when it is opened. */
export function approvalRow(
  row: RowAnswer,
  caller: ApprovalCaller,
  ruleFields: readonly RuleField[],
  l: Lookup,
): ApprovalRow {
  const resolution = RESOLUTION[row.resolution as keyof typeof RESOLUTION];
  return {
    id: row.id,
    displayId: row.displayId,
    action: row.title,
    actionKey: row.action,
    caller,
    askedAt: row.createdAt,
    rule: row.heldBy,
    ruleFields,
    fields: [],
    effects: [],
    decided:
      resolution && row.resolvedAt
        ? { resolution, by: l.operator(row.resolvedBy ?? ''), at: row.resolvedAt }
        : null,
  };
}

/** The opened call: its input as asked (or as edited and run), and what running it changes. */
export function openedRow(row: ApprovalRow, draft: Draft, l: Lookup): ApprovalRow {
  const fields: ApprovalField[] = draftFields(draft, l).map((f) => ({
    key: f.key,
    label: f.label,
    value: f.value,
    ...(f.long ? { long: true } : {}),
  }));
  return {
    ...row,
    fields,
    effects: draft.effects,
    decided: row.decided
      ? { ...row.decided, ...(draft.decisionNote ? { decisionNote: draft.decisionNote } : {}) }
      : null,
  };
}

/** The fields an approver may edit: the body's text. */
export const editableKeys = (draft: Draft, l: Lookup) =>
  draftFields(draft, l)
    .filter((f) => f.editable)
    .map((f) => f.key);
