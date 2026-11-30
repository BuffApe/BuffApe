// The draft's replay comparison read from the API, read again every few seconds while it runs;
// publishing the draft asks first.
import { getAiProfileReplay } from '@buffcore/contracts/ai';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { BackButton } from '../content/labels.tsx';
import { comparison, type PurposePage, REPLAY_POLL_MS, useWho } from './ProfilesMap.ts';
import { useProfileWrites } from './ProfilesWrites.ts';
import { ReplayView } from './ReplayView.tsx';

export function ProfilesReplay(page: PurposePage) {
  const { purpose, confirm, go } = page;
  const t = useT();
  const { api } = useAdmin();
  const who = useWho();
  const writes = useProfileWrites(page);
  const replay = useRoute(
    api,
    getAiProfileReplay,
    { params: { purpose } },
    { refetchInterval: (q) => (q.state.data?.status === 'running' ? REPLAY_POLL_MS : false) },
  );

  if (!replay.data)
    return (
      <Page
        audit={false}
        actions={
          <BackButton label={t('admin.ai.profiles.backToDraft')} onBack={() => go('draft')} />
        }
      >
        {replay.error ? (
          <ErrorState error={replay.error} onRetry={() => void replay.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  const c = comparison(replay.data, who);
  return (
    <ReplayView
      comparison={c}
      onBack={() => go('draft')}
      onPublish={() => writes.publish(c.draft, c.published)}
      overlay={confirm.dialog}
    />
  );
}
