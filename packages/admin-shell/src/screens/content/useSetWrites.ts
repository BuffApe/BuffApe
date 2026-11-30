// A set's writes from the Content side, each asked before it is sent with the words in
// `confirms.ts`: add drafts, remove one, submit for review, roll back.
import {
  addToContentSet,
  type ContentSetDetail,
  getContentItem,
  getContentSet,
  listContentDrafts,
  listContentItems,
  listContentSets,
  removeFromContentSet,
  rollBackContentSet,
  submitContentSet,
} from '@buffcore/contracts/content';
import { listInbox } from '@buffcore/contracts/inbox';
import { useAction } from '@buffcore/sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import { useAdmin } from '../../admin-context.ts';
import type { useConfirm } from '../../components/ConfirmDialog.tsx';
import type { SetVersion } from '../inbox/types.ts';
import { useContentConfirms } from './confirms.ts';
import type { Kinds } from './labels.tsx';
import type { DraftChoice } from './types.ts';

/** What a set's writes change: the set, the lists, the items' drafts, and the Inbox. */
const REFRESH = [
  getContentSet.path,
  listContentSets.path,
  listContentDrafts.path,
  getContentItem.path,
  listContentItems.path,
  listInbox.path,
];

export function useSetWrites(
  confirm: ReturnType<typeof useConfirm>,
  set: ContentSetDetail,
  kinds: Kinds,
) {
  const { api } = useAdmin();
  const queryClient = useQueryClient();
  const words = useContentConfirms(kinds);
  const remove = useAction(api, removeFromContentSet, REFRESH);
  const submit = useAction(api, submitContentSet, REFRESH);
  const rollBack = useAction(api, rollBackContentSet, REFRESH);
  const params = { setId: set.id };

  /** One call per draft, then one refresh. A draft already in this set is added again harmlessly. */
  const addAll = async (drafts: readonly DraftChoice[]) => {
    try {
      for (const { versionId } of drafts)
        await api.call(addToContentSet, { params, body: { versionId } });
    } finally {
      await Promise.all(
        REFRESH.map((path) => queryClient.invalidateQueries({ queryKey: ['GET', path] })),
      );
    }
  };

  return {
    addDrafts: (drafts: readonly DraftChoice[]) =>
      confirm.ask({ ...words.addDrafts(set, drafts), run: () => addAll(drafts) }),
    remove: (version: SetVersion) =>
      confirm.ask({
        ...words.remove(set, version),
        run: () => remove.mutateAsync({ params: { ...params, versionId: version.id } }),
      }),
    submit: () => confirm.ask({ ...words.submit(set), run: () => submit.mutateAsync({ params }) }),
    rollBack: () =>
      confirm.ask({ ...words.rollBack(set), run: () => rollBack.mutateAsync({ params }) }),
  };
}
