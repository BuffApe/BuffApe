// One managed profile, read from the API. Opening it is a named sensitive read: the page says it's recorded.
// Its access, active or paused, with Pause or Resume, each asked first (v0.6).
import { adminGetProfile, pauseProfile, resumeProfile } from '@buffcore/contracts/profiles';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { Button } from '../../components/Button.tsx';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { usePeopleActions } from './action-confirms.ts';
import { ACCOUNTS_PATH, useOpen } from './navigate.ts';
import { ProfileView } from './ProfileView.tsx';

export interface ProfileScreenProps {
  profileId: string;
  /** The open product tab (`?tab=`). */
  tab: string | undefined;
  onTab: (key: string | undefined) => void;
  onBack: () => void;
}

export function ProfileScreen({ profileId, tab, onTab, onBack }: ProfileScreenProps) {
  const t = useT();
  const { api, people } = useAdmin();
  const open = useOpen();
  // A sensitive read: every opening is recorded, so it's never served from the cache.
  const profile = useRoute(api, adminGetProfile, { params: { profileId } }, { staleTime: 0 });
  // Pausing answers the new access: the page shows it without reading the profile again.
  const pause = useAction(api, pauseProfile, []);
  const resume = useAction(api, resumeProfile, []);
  const [changed, setChanged] = useState<{ profileId: string; pausedAt: string | null }>();
  const confirm = useConfirm(useDescribeError());
  const actions = usePeopleActions();
  const back = (
    <Button variant="ghost" icon="arrow-left" onClick={onBack}>
      {t('admin.people.profiles.back')}
    </Button>
  );
  const ask = (which: 'pause' | 'resume', name: string) => {
    const write = which === 'pause' ? pause : resume;
    confirm.ask({
      ...actions[which](name),
      run: async () => {
        const { pausedAt } = await write.mutateAsync({ params: { profileId } });
        setChanged({ profileId, pausedAt });
      },
    });
  };
  return (
    <Page audit actions={back} {...(profile.data ? { title: profile.data.displayId } : {})}>
      {profile.isPending ? (
        <Loading />
      ) : profile.error ? (
        <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
      ) : (
        <>
          {confirm.notice}
          <ProfileView
            profile={profile.data}
            tabs={people.profileTabs}
            tab={tab}
            onTab={onTab}
            onOpenAccount={(account) => open(ACCOUNTS_PATH, { account })}
            access={{
              pausedAt: (changed?.profileId === profileId ? changed : profile.data).pausedAt,
              onPause: () => ask('pause', profile.data.displayName),
              onResume: () => ask('resume', profile.data.displayName),
            }}
          />
          {confirm.dialog}
        </>
      )}
    </Page>
  );
}
