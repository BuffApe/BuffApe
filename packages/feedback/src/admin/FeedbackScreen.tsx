// The admin section's screen: the view wired to its routes. Closing one reloads the list.
import { ErrorState, Loading, useAdmin, usePagedRoute } from '@buffcore/admin-shell';
import { useAction } from '@buffcore/sdk/react';
import { closeFeedback, listFeedback } from '../contract.ts';
import { FeedbackView } from './FeedbackView.tsx';

export function FeedbackScreen() {
  const { api } = useAdmin();
  const items = usePagedRoute(api, listFeedback, { limit: 50 });
  const close = useAction(api, closeFeedback, [listFeedback.path]);
  return (
    <FeedbackView
      items={items.items}
      onClose={(itemId) => close.mutate({ params: { itemId } })}
      {...(close.isPending && close.variables ? { closing: close.variables.params.itemId } : {})}
      hasMore={items.hasMore}
      loadingMore={items.loadingMore}
      onMore={items.more}
      state={
        items.isPending ? (
          <Loading />
        ) : items.error ? (
          <ErrorState error={items.error} onRetry={items.refetch} />
        ) : undefined
      }
    />
  );
}
