// The four writes of a set review, each asked before it is sent: remove an item, send the set
// back, approve and publish it (worded in `confirms.ts`), roll it back. The dialogs say exactly
// what changes and how to undo it.
import {
  type ContentSetDetail,
  getContentSet,
  getContentVersion,
  publishContentSet,
  removeFromContentSet,
  rollBackContentSet,
  sendBackContentSet,
} from '@buffcore/contracts/content';
import { getInboxItem, listInbox } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { useAction } from '@buffcore/sdk/react';
import { type ContentKindView, useAdmin } from '../../admin-context.ts';
import type { useConfirm } from '../../components/ConfirmDialog.tsx';
import { useSetConfirms } from './confirms.ts';
import type { ReviewVersion, SetVersion } from './types.ts';

export function useSetActions(
  confirm: ReturnType<typeof useConfirm>,
  set: ContentSetDetail,
  versions: readonly ReviewVersion[],
  kinds: Readonly<Record<string, ContentKindView>>,
) {
  const t = useT();
  const words = useSetConfirms(set, versions, kinds);
  const { api } = useAdmin();
  const refresh = [getContentSet.path, getContentVersion.path, getInboxItem.path, listInbox.path];
  const removeFrom = useAction(api, removeFromContentSet, refresh);
  const sendBack = useAction(api, sendBackContentSet, refresh);
  const publish = useAction(api, publishContentSet, refresh);
  const rollBack = useAction(api, rollBackContentSet, refresh);
  const params = { setId: set.id };
  const title = set.title;
  const name = words.name;

  return {
    remove: (row: SetVersion) =>
      confirm.ask({
        title: t('admin.inbox.remove.title', { key: row.key }),
        changes: [
          t('admin.inbox.remove.change', { item: name(row), title }),
          t('admin.inbox.remove.kept'),
        ],
        undo: t('admin.inbox.remove.undo'),
        ok: t('admin.inbox.remove.ok'),
        done: t('admin.inbox.remove.done', { key: row.key }),
        run: () => removeFrom.mutateAsync({ params: { ...params, versionId: row.id } }),
      }),

    sendBack: (note: string) =>
      confirm.ask({
        title: t('admin.inbox.sendBack.confirmTitle', { title }),
        changes: [t('admin.inbox.sendBack.change', { note }), t('admin.inbox.sendBack.closes')],
        undo: t('admin.inbox.sendBack.undo'),
        ok: t('admin.inbox.sendBack.ok'),
        done: t('admin.inbox.sendBack.done', { title }),
        run: () => sendBack.mutateAsync({ params, body: { note } }),
      }),

    publish: () => confirm.ask({ ...words.publish(), run: () => publish.mutateAsync({ params }) }),

    rollBack: () =>
      confirm.ask({
        title: t('admin.inbox.rollBack.title', { title }),
        changes: [
          t('admin.inbox.rollBack.count', { count: set.versions.length }),
          t('admin.inbox.rollBack.change'),
        ],
        undo: t('admin.inbox.rollBack.undo'),
        danger: true,
        ok: t('admin.inbox.rollBack.ok'),
        done: t('admin.inbox.rollBack.done', { title }),
        run: () => rollBack.mutateAsync({ params }),
      }),
  };
}
