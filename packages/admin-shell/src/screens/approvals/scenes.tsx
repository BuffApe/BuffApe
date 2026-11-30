// Automation › Approvals (E5) for prototype scenes: the held calls, one opened (as asked, or
// being edited), the question asked before approving, a decided one and the empty list.
// Exported through `@buffcore/admin-shell/prototype`.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { ApprovalSheet } from './ApprovalSheet.tsx';
import { ApprovalsView } from './ApprovalsView.tsx';
import type { ApprovalRow, ApprovalsData } from './types.ts';

export type * from './types.ts';
export { ApprovalsView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

export interface ApprovalsSceneProps extends ApprovalsData {
  /** The call opened, by ID. */
  open?: string;
  /** Its input being edited, by field key. */
  editing?: Readonly<Record<string, string>>;
  /** Ask before approving it. */
  asking?: boolean;
  evidence?: ReactNode;
  decisionNote?: string;
}

/** What approving says first: what it does, as whom it runs, and that it is recorded. */
function Asking({ row, edited }: { row: ApprovalRow; edited: boolean }) {
  const t = useT();
  return (
    <ConfirmDialog
      title={t('admin.approvals.ask.title', { action: row.action })}
      changes={[
        ...row.effects,
        t('admin.approvals.runsAs', { name: row.caller.name }),
        ...(edited ? [t('admin.approvals.ask.edited')] : []),
      ]}
      undo={t('admin.approvals.ask.undo')}
      ok={t(edited ? 'admin.approvals.approveEdited' : 'admin.approvals.approve')}
      onOk={noop}
      onCancel={noop}
    />
  );
}

function Overlay({ open, editing, asking, evidence, decisionNote, ...data }: ApprovalsSceneProps) {
  const row = open ? data.rows.find((r) => r.id === open) : undefined;
  if (!row) return null;
  if (asking) return <Asking row={row} edited={Boolean(editing)} />;
  return (
    <ApprovalSheet
      row={row}
      roles={data.roles}
      evidence={evidence}
      decisionNote={decisionNote}
      onDecisionNote={noop}
      editing={editing ?? null}
      onEdit={noop}
      onValue={noop}
      onApprove={noop}
      onDecline={noop}
      onClose={noop}
    />
  );
}

/** The held calls, with one opened or a question as the props say. */
export function ApprovalsScene(props: ApprovalsSceneProps) {
  const {
    open: _open,
    editing: _editing,
    asking: _asking,
    evidence: _evidence,
    decisionNote: _note,
    ...data
  } = props;
  return <ApprovalsView {...data} onTab={noop} onOpen={noop} overlay={<Overlay {...props} />} />;
}
