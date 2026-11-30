// One set, read from the API, with the writes its state allows: add drafts and submit while it
// is drafted, roll back while it is live. A set in review opens its review in the Inbox.
import {
  type ContentSetDetail,
  getContentSet,
  listContentDrafts,
} from '@buffcore/contracts/content';
import { listInbox } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { INBOX_PATH } from '../inbox/navigate.ts';
import { useNames } from '../inbox/useNames.ts';
import { useOpen } from '../people/navigate.ts';
import { AddDraftsSheet } from './AddDraftsSheet.tsx';
import { ContentSetView } from './ContentSetView.tsx';
import { BackButton } from './labels.tsx';
import { ITEMS_PATH, useKinds } from './navigate.ts';
import { useSetWrites } from './useSetWrites.ts';

export function SetScreen({ setId, onBack }: { setId: string; onBack: () => void }) {
  const t = useT();
  const { api } = useAdmin();
  const set = useRoute(api, getContentSet, { params: { setId } });
  if (!set.data)
    return (
      <Page
        audit={false}
        actions={<BackButton label={t('admin.content.sets.back')} onBack={onBack} />}
      >
        {set.error ? (
          <ErrorState error={set.error} onRetry={() => void set.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  return <SetPage set={set.data} onBack={onBack} />;
}

/** Once the set has loaded: the drafts it can take, its review, and what the buttons do. */
function SetPage({ set, onBack }: { set: ContentSetDetail; onBack: () => void }) {
  const { api } = useAdmin();
  const kinds = useKinds();
  const names = useNames();
  const open = useOpen();
  const confirm = useConfirm(useDescribeError());
  const writes = useSetWrites(confirm, set, kinds);
  const [adding, setAdding] = useState(false);
  // While drafted: the drafts in no set of the set's kind (and language, for a translation set).
  const drafts = useRoute(
    api,
    listContentDrafts,
    { query: { kind: set.kind, ...(set.locale ? { locale: set.locale } : {}), limit: 100 } },
    { enabled: set.state === 'drafting' },
  );
  // In review: the Inbox item to open.
  const review = useRoute(
    api,
    listInbox,
    { query: { ref: `content_set:${set.id}`, status: 'open', limit: 1 } },
    { enabled: set.state === 'in_review' },
  );
  const reviewId = review.data?.items[0]?.id;

  return (
    <ContentSetView
      set={set}
      kinds={kinds}
      names={names}
      onBack={onBack}
      onOpenItem={(item) => open(ITEMS_PATH, { item })}
      onAddDrafts={() => setAdding(true)}
      onRemove={writes.remove}
      onSubmit={writes.submit}
      onRollBack={writes.rollBack}
      onOpenReview={() => open(INBOX_PATH, reviewId ? { item: reviewId } : { kind: 'set_review' })}
      notice={
        <>
          {confirm.notice}
          {adding && drafts.error && (
            <ErrorState error={drafts.error} onRetry={() => void drafts.refetch()} />
          )}
        </>
      }
      overlay={
        <>
          {adding && drafts.data && (
            <AddDraftsSheet
              title={set.title}
              drafts={drafts.data.items}
              kinds={kinds}
              onCancel={() => setAdding(false)}
              onSubmit={(chosen) => {
                setAdding(false);
                writes.addDrafts(chosen);
              }}
            />
          )}
          {confirm.dialog}
        </>
      }
    />
  );
}
