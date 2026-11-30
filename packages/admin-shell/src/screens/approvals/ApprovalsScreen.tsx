// Automation › Approvals: the held calls (waiting oldest first, decided newest first), each with
// the rule that held it; open one to read its input (an audited read when its action carries a
// sensitive kind), edit it when its rule lets you, approve it (it runs as who asked) or decline
// it, each asked first. Approving and declining are the rules package's actions. The address keeps
// the tab and the open call (`?item=<id>`), as Support's link to an agent's reply opens it. It
// lists the calls the signed-in person decides: an Owner every one, a rule's approvers theirs.
import { type Draft, type DraftRow, getDraft, listDrafts } from '@buffcore/contracts/automation';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { type AdminContextValue, useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { usePagedRoute } from '../../hooks.ts';
import { useQueueAddress } from '../inbox/queue-address.tsx';
import { useKeyNames, useLookup } from '../inbox/queue-lookup.ts';
import type { Lookup } from '../inbox/queue-map.ts';
import { useRuleRoles } from '../rules/useRuleRoles.ts';
import { ApprovalSheet } from './ApprovalSheet.tsx';
import { ApprovalsView } from './ApprovalsView.tsx';
import { approvalRow, callerOf, editableKeys, heldFieldsOf, openedRow } from './map.ts';
import type { ApprovalRow } from './types.ts';
import { useDecision } from './useDecision.ts';

/** A held call as the list and the sheet show it: names, and the words of its rule's fields. */
function useRowOf(l: Lookup) {
  const { me } = useAdmin();
  const t = useT();
  const keys = useKeyNames();
  const words = {
    // Only an Owner reads the keys' names: to an approver who isn't one, a key is just a key.
    keyGone: t(
      me.operator?.roles.includes('owner')
        ? 'admin.inbox.caller.keyGone'
        : 'admin.approvals.door.api-key',
    ),
    mcpClient: t('admin.inbox.caller.mcpClient'),
  };
  return (row: DraftRow): ApprovalRow =>
    approvalRow(row, callerOf(row.caller, l, keys, words), heldFieldsOf(row.heldBy, l), l);
}

interface OpenedSheetProps {
  row: ApprovalRow;
  draft: Draft;
  l: Lookup;
  roles: ReturnType<typeof useRuleRoles>;
  approvalEvidence: AdminContextValue['approvalEvidence'];
  onClose: () => void;
}

/** One opened call: read in full, then the sheet, and the questions asked before deciding it. */
function Opened({ itemId, l, onClose }: { itemId: string; l: Lookup; onClose: () => void }) {
  const { api, approvalEvidence } = useAdmin();
  const roles = useRuleRoles();
  const rowOf = useRowOf(l);
  const read = useRoute(api, getDraft, { params: { itemId } }, { staleTime: 0 });
  const draft = read.data;
  const opened = draft ? openedRow(rowOf(draft), draft, l) : undefined;
  return opened && draft ? (
    <OpenedSheet
      row={opened}
      draft={draft}
      l={l}
      roles={roles}
      approvalEvidence={approvalEvidence}
      onClose={onClose}
    />
  ) : read.error ? (
    <ErrorState error={read.error} />
  ) : null;
}

function OpenedSheet({ row, draft, l, roles, approvalEvidence, onClose }: OpenedSheetProps) {
  const [editing, setEditing] = useState<Record<string, string> | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const confirm = useDecision({ row, draft, editing, decisionNote, onClose });
  const editable = editableKeys(draft, l);
  const shown = editing
    ? { ...row, fields: row.fields.filter((f) => editable.includes(f.key)) }
    : row;
  const Evidence = approvalEvidence?.[row.actionKey];

  return (
    confirm.dialog ?? (
      <ApprovalSheet
        row={shown}
        roles={roles}
        evidence={
          Evidence && <Evidence id={row.id} actionKey={row.actionKey} fields={row.fields} />
        }
        decisionNote={decisionNote}
        onDecisionNote={setDecisionNote}
        editing={editing}
        onEdit={() => setEditing({})}
        onValue={(key, value) => setEditing((v) => ({ ...v, [key]: value }))}
        onApprove={confirm.onApprove}
        onDecline={confirm.onDecline}
        onClose={onClose}
      />
    )
  );
}

export function ApprovalsScreen() {
  const { api } = useAdmin();
  const { item, list, back } = useQueueAddress();
  const status = list.tab === 'open' ? 'open' : 'resolved';
  const calls = usePagedRoute(api, listDrafts, { status, limit: 25 });
  const roles = useRuleRoles();
  const l = useLookup();
  const rowOf = useRowOf(l);
  const state = calls.isPending ? (
    <Loading />
  ) : calls.error ? (
    <ErrorState error={calls.error} onRetry={calls.refetch} />
  ) : undefined;

  return (
    <ApprovalsView
      tab={list.tab === 'open' ? 'waiting' : 'decided'}
      rows={calls.items.map(rowOf)}
      roles={roles}
      onTab={(tab) => list.onTab(tab === 'waiting' ? 'open' : 'closed')}
      onOpen={(row) => list.onOpen(row.id)}
      overlay={item && <Opened key={item} itemId={item} l={l} onClose={back} />}
      {...(state ? { state } : {})}
    />
  );
}
