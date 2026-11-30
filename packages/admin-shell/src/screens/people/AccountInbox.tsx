// An account's open inbox items (what is waiting on a person about this account): a click opens one.
import { listInbox } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { useAdmin } from '../../admin-context.ts';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { monoText } from '../../components/styles.ts';
import { useFormat, usePagedRoute } from '../../hooks.ts';
import { useWord } from '../inbox/labels.ts';
import { INBOX_PATH } from '../inbox/navigate.ts';
import { useOpen } from './navigate.ts';

export function AccountInbox({ accountId }: { accountId: string }) {
  const t = useT();
  const f = useFormat();
  const word = useWord();
  const open = useOpen();
  const { api } = useAdmin();
  const items = usePagedRoute(api, listInbox, { accountId, status: 'open', limit: 25 });
  if (items.isPending) return <Loading />;
  if (items.error) return <ErrorState error={items.error} onRetry={items.refetch} />;
  return (
    <>
      <DataList
        label={t('admin.people.accounts.inboxLabel')}
        cols={[
          { k: t('admin.people.field.displayId'), w: 'minmax(0,1fr)' },
          { k: t('admin.inbox.cols.subject'), w: 'minmax(0,2.5fr)' },
          { k: t('admin.inbox.cols.kind'), w: 'minmax(0,1fr)' },
          { k: t('admin.inbox.cols.created'), w: 'minmax(0,1.3fr)' },
        ]}
        rows={items.items.map((item) => ({
          id: item.id,
          cells: [
            { v: item.displayId, el: <span style={monoText}>{item.displayId}</span> },
            {
              v: item.subject,
              el: (
                <span style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.subject}
                  </span>
                  {item.priority === 'high' && (
                    <Badge tone="error" icon="triangle-alert">
                      {t('admin.inbox.priority.high')}
                    </Badge>
                  )}
                </span>
              ),
            },
            { v: word('kinds', item.kind) },
            { v: f.dateTime(item.createdAt), sort: item.createdAt },
          ],
        }))}
        onRow={(r) => open(INBOX_PATH, { item: r.id })}
        empty={t('admin.people.accounts.noInbox')}
      />
      {items.hasMore && (
        <div>
          <Button variant="secondary" loading={items.loadingMore} onClick={items.more}>
            {t('admin.common.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}
