// A purpose's history read from the API: open its draft, or start one from the published version
// (the first save is the published version as it is); roll back after asking.
import { getAiProfileHistory, saveAiProfileDraft } from '@buffcore/contracts/ai';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { Banner } from '../../components/Banner.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { BackButton } from '../content/labels.tsx';
import { ProfileHistoryView } from './ProfileHistoryView.tsx';
import { type PurposePage, specOf, useWho, version } from './ProfilesMap.ts';
import { PROFILE_READS, useProfileWrites } from './ProfilesWrites.ts';

export function ProfilesHistory(page: PurposePage) {
  const { purpose, confirm, go } = page;
  const t = useT();
  const { api } = useAdmin();
  const who = useWho();
  const describe = useDescribeError();
  const writes = useProfileWrites(page);
  const history = useRoute(api, getAiProfileHistory, { params: { purpose } });
  const start = useAction(api, saveAiProfileDraft, PROFILE_READS);
  const [failed, setFailed] = useState<string | null>(null);

  if (!history.data)
    return (
      <Page
        audit={false}
        actions={<BackButton label={t('admin.ai.profiles.back')} onBack={() => go(null)} />}
      >
        {history.error ? (
          <ErrorState error={history.error} onRetry={() => void history.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  const versions = history.data.versions.map((v) => version(v, who));
  const draft = versions.find((v) => v.state === 'draft');
  const published = history.data.versions.find((v) => v.state === 'published');
  const live = versions.find((v) => v.state === 'published');
  const previous = versions.find((v) => v.state === 'previous');
  const openDraft = async () => {
    setFailed(null);
    if (draft || !published) return go('draft');
    try {
      await start.mutateAsync({ params: { purpose }, body: specOf(published) });
      go('draft');
    } catch (e) {
      setFailed(describe(e));
    }
  };
  return (
    <ProfileHistoryView
      purpose={purpose}
      class={history.data.class}
      kind={history.data.kind}
      versions={versions}
      onBack={() => go(null)}
      onDraft={() => void openDraft()}
      onRollBack={() => live && previous && writes.rollBack(live, previous)}
      notice={
        failed ? (
          <Banner tone="error" onDismiss={() => setFailed(null)}>
            {failed}
          </Banner>
        ) : (
          confirm.notice
        )
      }
      overlay={confirm.dialog}
    />
  );
}
