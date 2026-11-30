// The accounts list with its search box. Views only: props in, UI out.
import type { AccountRow } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { useWord } from './labels.ts';
import { SearchForm } from './SearchForm.tsx';

export interface AccountsViewProps {
  accounts: readonly AccountRow[];
  /** What the list is searched for now. */
  query: string;
  onSearch: (q: string) => void;
  onOpen: (accountId: string) => void;
  hasMore?: boolean | undefined;
  loadingMore?: boolean | undefined;
  onMore?: (() => void) | undefined;
  /** Loading or error, shown under the search box instead of the list. */
  state?: ReactNode;
}

export function AccountsView({
  accounts,
  query,
  onSearch,
  onOpen,
  hasMore,
  loadingMore,
  onMore,
  state,
}: AccountsViewProps) {
  const t = useT();
  const f = useFormat();
  const word = useWord();
  return (
    <>
      <SearchForm
        key={query}
        label={t('admin.people.accounts.searchLabel')}
        field={t('admin.people.accounts.searchField')}
        value={query}
        onSearch={onSearch}
      />
      {state ?? (
        <DataList
          label={t('admin.people.accounts.listLabel')}
          cols={[
            { k: t('admin.people.field.displayId'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.people.field.kind') },
            { k: t('admin.people.field.created'), w: 'minmax(0,1.5fr)' },
            { k: t('admin.people.field.members'), end: true, w: 'minmax(0,0.7fr)' },
          ]}
          rows={accounts.map((a) => ({
            id: a.id,
            cells: [
              { v: a.displayId, el: <span style={monoText}>{a.displayId}</span> },
              { v: word('kinds', a.kind) },
              { v: f.dateTime(a.createdAt), sort: a.createdAt },
              { v: f.number(a.memberCount), sort: a.memberCount },
            ],
          }))}
          onRow={(r) => onOpen(r.id)}
          empty={
            query
              ? t('admin.people.accounts.emptySearch', { q: query })
              : t('admin.people.accounts.empty')
          }
        />
      )}
      {!state && hasMore && onMore && (
        <div>
          <Button variant="secondary" loading={Boolean(loadingMore)} onClick={onMore}>
            {t('admin.common.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}
