// One flag or report read from the inbox. Opening either is an audited read, so it is never served
// from the cache, and the page says it is recorded while it loads too.
import { getInboxItem, type InboxItem, type Report } from '@buffcore/contracts/inbox';
import { useRoute } from '@buffcore/sdk/react';
import type { ReactNode } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { BackButton } from './BackButton.tsx';

export type OpenedItem = InboxItem & { audited: boolean; report?: Report };

export function ItemLoader({
  itemId,
  onBack,
  children,
}: {
  itemId: string;
  onBack: () => void;
  children: (item: OpenedItem) => ReactNode;
}) {
  const { api } = useAdmin();
  const item = useRoute(api, getInboxItem, { params: { itemId } }, { staleTime: 0 });
  if (item.data) return children(item.data);
  return (
    <Page audit actions={<BackButton onBack={onBack} />}>
      {item.error ? (
        <ErrorState error={item.error} onRetry={() => void item.refetch()} />
      ) : (
        <Loading />
      )}
    </Page>
  );
}
