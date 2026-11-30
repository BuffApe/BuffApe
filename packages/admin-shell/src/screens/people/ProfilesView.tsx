// The managed profiles list with its search box and test-profile filter. Views only.
import type { ProfileRow } from '@buffcore/contracts/profiles';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { Select } from '../../components/Select.tsx';
import { ProfileTable } from './ProfileTable.tsx';
import { SearchForm } from './SearchForm.tsx';

/** Which profiles to list: all (''), only the test ones, or none of them. */
export type TestFilter = '' | 'only' | 'exclude';

export interface ProfilesViewProps {
  profiles: readonly ProfileRow[];
  /** What the list is searched for now. */
  query: string;
  test: TestFilter;
  onSearch: (q: string) => void;
  onTest: (test: TestFilter) => void;
  onOpen: (profileId: string) => void;
  hasMore?: boolean | undefined;
  loadingMore?: boolean | undefined;
  onMore?: (() => void) | undefined;
  /** Loading or error, shown under the search box instead of the list. */
  state?: ReactNode;
}

export function ProfilesView({
  profiles,
  query,
  test,
  onSearch,
  onTest,
  onOpen,
  hasMore,
  loadingMore,
  onMore,
  state,
}: ProfilesViewProps) {
  const t = useT();
  return (
    <>
      <SearchForm
        key={query}
        label={t('admin.people.profiles.searchLabel')}
        field={t('admin.people.profiles.searchField')}
        value={query}
        onSearch={onSearch}
      >
        <Select
          label={t('admin.people.profiles.filter')}
          value={test}
          onChange={(value) => onTest(value as TestFilter)}
          options={[
            { value: '', label: t('admin.people.profiles.filterAll') },
            { value: 'only', label: t('admin.people.profiles.filterOnly') },
            { value: 'exclude', label: t('admin.people.profiles.filterExclude') },
          ]}
        />
      </SearchForm>
      {state ?? (
        <ProfileTable
          profiles={profiles}
          label={t('admin.people.profiles.listLabel')}
          empty={
            query || test
              ? t('admin.people.profiles.emptyFiltered')
              : t('admin.people.profiles.empty')
          }
          onOpen={onOpen}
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
