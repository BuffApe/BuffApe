// People › Accounts: search, a list, and one account's detail. The address keeps the search
// (`?q=`), the open account (`?account=`) and its tab (`?tab=`), so a link opens the same view.
import { searchAccounts } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import { useAdmin } from '../../admin-context.ts';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { usePagedRoute } from '../../hooks.ts';
import { useSearchParams } from '../../router.ts';
import { AccountScreen } from './AccountScreen.tsx';
import { AccountsView } from './AccountsView.tsx';
import { params } from './navigate.ts';

function AccountList({
  q,
  onSearch,
  onOpen,
}: {
  q: string;
  onSearch: (q: string) => void;
  onOpen: (accountId: string) => void;
}) {
  const t = useT();
  const { api } = useAdmin();
  const accounts = usePagedRoute(api, searchAccounts, { limit: 25, ...(q ? { q } : {}) });
  return (
    <Page audit={false} sub={t('admin.people.accounts.sub')}>
      <AccountsView
        accounts={accounts.items}
        query={q}
        onSearch={onSearch}
        onOpen={onOpen}
        hasMore={accounts.hasMore}
        loadingMore={accounts.loadingMore}
        onMore={accounts.more}
        state={
          accounts.isPending ? (
            <Loading />
          ) : accounts.error ? (
            <ErrorState error={accounts.error} onRetry={accounts.refetch} />
          ) : undefined
        }
      />
    </Page>
  );
}

export function AccountsScreen() {
  const [search, setSearch] = useSearchParams();
  const q = search.q ?? '';
  const account = search.account;
  if (account)
    return (
      <AccountScreen
        accountId={account}
        tab={search.tab}
        onTab={(tab) => setSearch(params({ q, account, tab }))}
        onBack={() => setSearch(params({ q }))}
      />
    );
  return (
    <AccountList
      q={q}
      onSearch={(next) => setSearch(params({ q: next }))}
      onOpen={(id) => setSearch(params({ q, account: id }))}
    />
  );
}
