// People › Profiles (only when the product turned `profiles` on): search, the test filter, a list,
// one profile's detail, and "New test profile". The address keeps the search (`?q=`), the filter
// (`?test=`), the open profile (`?profile=`) and its tab (`?tab=`).
import { adminListProfiles, createTestProfile } from '@buffcore/contracts/profiles';
import { useT } from '@buffcore/i18n/react';
import { useAction } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Button } from '../../components/Button.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { usePagedRoute } from '../../hooks.ts';
import { useSearchParams } from '../../router.ts';
import { NewTestProfileSheet } from './NewTestProfileSheet.tsx';
import { params } from './navigate.ts';
import { ProfileScreen } from './ProfileScreen.tsx';
import { ProfilesView, type TestFilter } from './ProfilesView.tsx';

function ProfileList({
  q,
  test,
  onSearch,
  onTest,
  onOpen,
}: {
  q: string;
  test: TestFilter;
  onSearch: (q: string) => void;
  onTest: (test: TestFilter) => void;
  onOpen: (profileId: string) => void;
}) {
  const t = useT();
  const { api } = useAdmin();
  const describe = useDescribeError();
  const profiles = usePagedRoute(api, adminListProfiles, {
    limit: 25,
    ...(q ? { q } : {}),
    ...(test ? { test } : {}),
  });
  const create = useAction(api, createTestProfile, [adminListProfiles.path]);
  const confirm = useConfirm(describe);
  const [adding, setAdding] = useState(false);

  const onSubmit = (name: string) => {
    setAdding(false);
    confirm.ask({
      title: t('admin.people.newTest.confirm.title', { name }),
      changes: [
        t('admin.people.newTest.confirm.change', { name }),
        t('admin.people.newTest.confirm.noAccount'),
      ],
      undo: t('admin.people.newTest.confirm.undo'),
      ok: t('admin.people.newTest.create'),
      done: t('admin.people.newTest.confirm.done'),
      run: () => create.mutateAsync({ body: { displayName: name } }),
    });
  };

  return (
    <Page
      audit={false}
      sub={t('admin.people.profiles.sub')}
      actionBar={
        <ActionBar
          primary={
            <Button icon="user-plus" onClick={() => setAdding(true)}>
              {t('admin.people.newTest.action')}
            </Button>
          }
        />
      }
    >
      {confirm.notice}
      <ProfilesView
        profiles={profiles.items}
        query={q}
        test={test}
        onSearch={onSearch}
        onTest={onTest}
        onOpen={onOpen}
        hasMore={profiles.hasMore}
        loadingMore={profiles.loadingMore}
        onMore={profiles.more}
        state={
          profiles.isPending ? (
            <Loading />
          ) : profiles.error ? (
            <ErrorState error={profiles.error} onRetry={profiles.refetch} />
          ) : undefined
        }
      />
      {adding && <NewTestProfileSheet onCancel={() => setAdding(false)} onSubmit={onSubmit} />}
      {confirm.dialog}
    </Page>
  );
}

export function ProfilesScreen() {
  const [search, setSearch] = useSearchParams();
  const q = search.q ?? '';
  const test: TestFilter = search.test === 'only' || search.test === 'exclude' ? search.test : '';
  const profile = search.profile;
  if (profile)
    return (
      <ProfileScreen
        profileId={profile}
        tab={search.tab}
        onTab={(tab) => setSearch(params({ q, test, profile, tab }))}
        onBack={() => setSearch(params({ q, test }))}
      />
    );
  return (
    <ProfileList
      q={q}
      test={test}
      onSearch={(next) => setSearch(params({ q: next, test }))}
      onTest={(next) => setSearch(params({ q, test: next }))}
      onOpen={(id) => setSearch(params({ q, test, profile: id }))}
    />
  );
}
