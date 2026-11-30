// An account's managed profiles (only when the product turned `profiles` on): a click opens one.
import { adminListProfiles } from '@buffcore/contracts/profiles';
import { useT } from '@buffcore/i18n/react';
import { useAdmin } from '../../admin-context.ts';
import { Button } from '../../components/Button.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { usePagedRoute } from '../../hooks.ts';
import { PROFILES_PATH, useOpen } from './navigate.ts';
import { ProfileTable } from './ProfileTable.tsx';

export function AccountProfiles({ accountId }: { accountId: string }) {
  const t = useT();
  const { api } = useAdmin();
  const open = useOpen();
  const profiles = usePagedRoute(api, adminListProfiles, { accountId, limit: 50 });
  if (profiles.isPending) return <Loading />;
  if (profiles.error) return <ErrorState error={profiles.error} onRetry={profiles.refetch} />;
  return (
    <>
      <ProfileTable
        profiles={profiles.items}
        label={t('admin.people.accounts.profiles')}
        empty={t('admin.people.accounts.noProfiles')}
        onOpen={(profile) => open(PROFILES_PATH, { profile })}
      />
      {profiles.hasMore && (
        <div>
          <Button variant="secondary" loading={profiles.loadingMore} onClick={profiles.more}>
            {t('admin.common.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}
