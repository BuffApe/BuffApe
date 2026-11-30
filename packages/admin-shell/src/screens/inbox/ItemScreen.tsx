// One inbox item, read from the API: a set review for a `set_review`, a flag's or a report's page
// for those, a plain view for the rest, with the product's panel for its kind when it gives one.
import { getInboxItem, type InboxItem } from '@buffcore/contracts/inbox';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { BackButton } from './BackButton.tsx';
import { FlagPage } from './FlagScreen.tsx';
import { ItemView } from './ItemView.tsx';
import { ReportPage } from './ReportScreen.tsx';
import { SetReviewScreen } from './SetReviewScreen.tsx';
import { useAssign } from './useAssign.ts';
import { useNames } from './useNames.ts';

const SET_REF = 'content_set:';

/** The content set a review item is about, from its `content_set:<id>` reference. */
function reviewedSet(item: InboxItem): string | undefined {
  return item.kind === 'set_review' && item.ref.startsWith(SET_REF)
    ? item.ref.slice(SET_REF.length)
    : undefined;
}

function PlainItemScreen({ item, onBack }: { item: InboxItem; onBack: () => void }) {
  const { me, inboxKinds } = useAdmin();
  const ProductPanel = inboxKinds[item.kind]?.Panel;
  const names = useNames();
  const confirm = useConfirm(useDescribeError());
  const assign = useAssign(confirm, names);
  return (
    <ItemView
      item={item}
      meId={me.user.id}
      names={names}
      onBack={onBack}
      onAssign={(assigneeId) => assign(item, assigneeId)}
      panel={ProductPanel && <ProductPanel item={item} />}
      notice={confirm.notice}
      overlay={confirm.dialog}
    />
  );
}

export function ItemScreen({ itemId, onBack }: { itemId: string; onBack: () => void }) {
  const { api } = useAdmin();
  const item = useRoute(api, getInboxItem, { params: { itemId } });
  if (!item.data)
    return (
      <Page audit={false} actions={<BackButton onBack={onBack} />}>
        {item.error ? (
          <ErrorState error={item.error} onRetry={() => void item.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  const { report } = item.data;
  if (item.data.kind === 'flag') return <FlagPage item={item.data} onBack={onBack} />;
  if (report) return <ReportPage item={{ ...item.data, report }} onBack={onBack} />;
  const setId = reviewedSet(item.data);
  return setId ? (
    <SetReviewScreen item={item.data} setId={setId} onBack={onBack} />
  ) : (
    <PlainItemScreen item={item.data} onBack={onBack} />
  );
}
