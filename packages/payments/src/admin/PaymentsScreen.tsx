// Payments in the console (the Owner): the approved view wired to its reads. It only reads:
// changing a plan, the card or cancelling is the customer's, in Stripe's portal.
import { ErrorState, Loading, useAdmin, usePagedRoute } from '@buffcore/admin-shell';
import { useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { getOverview, listFailedPayments, listSubscriptions } from '../contract.ts';
import { type PaymentsTab, PaymentsView } from './PaymentsView.tsx';

const NONE = { active: 0, pastDue: 0, canceled: 0, failed: 0 };

export function PaymentsScreen() {
  const { api } = useAdmin();
  const [tab, setTab] = useState<PaymentsTab>('subscriptions');
  const overview = useRoute(api, getOverview, {});
  const subscriptions = usePagedRoute(api, listSubscriptions, { limit: 50 });
  const failed = usePagedRoute(api, listFailedPayments, { limit: 50 });
  const list = tab === 'failed' ? failed : subscriptions;
  const error = overview.error ?? subscriptions.error ?? failed.error;
  return (
    <PaymentsView
      mode={overview.data?.mode ?? 'off'}
      counts={overview.data?.counts ?? NONE}
      plans={overview.data?.plans ?? []}
      tab={tab}
      onTab={setTab}
      subscriptions={subscriptions.items}
      failed={failed.items}
      hasMore={list.hasMore}
      loadingMore={list.loadingMore}
      onMore={list.more}
      state={
        error ? (
          <ErrorState
            error={error}
            onRetry={() => {
              void overview.refetch();
              subscriptions.refetch();
              failed.refetch();
            }}
          />
        ) : overview.isPending || subscriptions.isPending || failed.isPending ? (
          <Loading />
        ) : undefined
      }
    />
  );
}
