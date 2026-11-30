// Assign an inbox item to you, to nobody, or take it over: asks first, like every write.
import { assignInboxItem, getInboxItem, type InboxRow, listInbox } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { useAction } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import type { useConfirm } from '../../components/ConfirmDialog.tsx';
import { type Names, useAssigneeLabel } from './labels.ts';

/** `assign(item, userId)` puts the item on that person; `assign(item, null)` on nobody. */
export function useAssign(confirm: ReturnType<typeof useConfirm>, names: Names) {
  const t = useT();
  const { api, me } = useAdmin();
  const label = useAssigneeLabel();
  const action = useAction(api, assignInboxItem, [getInboxItem.path, listInbox.path]);
  return (item: InboxRow, assigneeId: string | null) => {
    const id = item.displayId;
    const from = label(item.assigneeId, me.user.id, names);
    const unassign = assigneeId === null;
    confirm.ask({
      title: t(unassign ? 'admin.inbox.unassign.title' : 'admin.inbox.assign.title', { id }),
      changes: [
        unassign
          ? t('admin.inbox.unassign.change', { id })
          : item.assigneeId
            ? t('admin.inbox.assign.changeTakeOver', { id, from })
            : t('admin.inbox.assign.change', { id }),
      ],
      undo: t(unassign ? 'admin.inbox.unassign.undo' : 'admin.inbox.assign.undo'),
      ok: t(unassign ? 'admin.inbox.unassign.ok' : 'admin.inbox.assign.ok'),
      done: t(unassign ? 'admin.inbox.unassign.done' : 'admin.inbox.assign.done', { id }),
      run: () => action.mutateAsync({ params: { itemId: item.id }, body: { assigneeId } }),
    });
  };
}
