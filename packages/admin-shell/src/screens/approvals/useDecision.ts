import { type Draft, getDraft, listDrafts } from '@buffcore/contracts/automation';
import { approveCall, rejectCall } from '@buffcore/contracts/rules';
import { useT } from '@buffcore/i18n/react';
import { useAction } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { useDescribeError } from '../../components/states.tsx';
import { editedBody } from '../inbox/queue-map.ts';
import type { ApprovalRow } from './types.ts';

interface Decision {
  row: ApprovalRow;
  draft: Draft;
  editing: Readonly<Record<string, string>> | null;
  decisionNote: string;
  onClose: () => void;
}

const AFTER = [listDrafts.path, getDraft.path];

/** The existing confirmation and routes; the reason never enters the held action's body. */
export function useDecision({ row, draft, editing, decisionNote, onClose }: Decision) {
  const { api } = useAdmin();
  const t = useT();
  const confirm = useConfirm(useDescribeError());
  const approve = useAction(api, approveCall, AFTER);
  const reject = useAction(api, rejectCall, AFTER);
  const params = { itemId: row.id };
  const note = decisionNote.trim();
  const decision = note ? { decisionNote: note } : {};
  const onApprove = () => {
    const body = editing ? editedBody(draft, editing) : undefined;
    confirm.ask({
      title: t('admin.approvals.ask.title', { action: row.action }),
      changes: [
        ...row.effects,
        t('admin.approvals.runsAs', { name: row.caller.name }),
        ...(body ? [t('admin.approvals.ask.edited')] : []),
      ],
      undo: t('admin.approvals.ask.undo'),
      ok: t(body ? 'admin.approvals.approveEdited' : 'admin.approvals.approve'),
      run: async () => {
        await approve.mutateAsync({ params, body: { ...(body ? { body } : {}), ...decision } });
        onClose();
      },
    });
  };
  const onDecline = () =>
    confirm.ask({
      title: t('admin.approvals.askDecline.title', { action: row.action }),
      changes: [t('admin.approvals.askDecline.change')],
      undo: t('admin.approvals.askDecline.undo'),
      ok: t('admin.approvals.decline'),
      danger: true,
      run: async () => {
        await reject.mutateAsync({ params, ...(note ? { body: decision } : {}) });
        onClose();
      },
    });
  return { onApprove, onDecline, dialog: confirm.dialog };
}
