// AI › Profiles: every purpose read from the API; `?purpose=` opens one purpose's history, with
// `&step=draft` its draft and `&step=replay` the draft's comparison, so a link opens each page.
// One confirm per purpose, so "published" still shows after the page changes to the history.
import { listAiProfiles } from '@buffcore/contracts/ai';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { useSearchParams } from '../../router.ts';
import { AiProfilesView } from './AiProfilesView.tsx';
import { ProfilesDraft } from './ProfilesDraft.tsx';
import { ProfilesHistory } from './ProfilesHistory.tsx';
import { purposeRow, type Step, useWho } from './ProfilesMap.ts';
import { ProfilesReplay } from './ProfilesReplay.tsx';

function PurposeList({ onOpen }: { onOpen: (purpose: string) => void }) {
  const { api } = useAdmin();
  const who = useWho();
  const list = useRoute(api, listAiProfiles, {});
  return (
    <AiProfilesView
      purposes={(list.data?.items ?? []).map((row) => purposeRow(row, who))}
      onOpen={onOpen}
      state={
        list.isPending ? (
          <Loading />
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : undefined
      }
    />
  );
}

function Purpose({
  purpose,
  step,
  go,
}: {
  purpose: string;
  step: Step;
  go: (step: Step | null) => void;
}) {
  const confirm = useConfirm(useDescribeError());
  const props = { purpose, confirm, go };
  if (step === 'draft') return <ProfilesDraft {...props} />;
  if (step === 'replay') return <ProfilesReplay {...props} />;
  return <ProfilesHistory {...props} />;
}

export function ProfilesScreen() {
  const [search, setSearch] = useSearchParams();
  const { purpose } = search;
  if (!purpose) return <PurposeList onOpen={(p) => setSearch({ purpose: p })} />;
  const step: Step = search.step === 'draft' || search.step === 'replay' ? search.step : 'history';
  return (
    <Purpose
      key={purpose}
      purpose={purpose}
      step={step}
      go={(next) =>
        setSearch(next === null ? {} : next === 'history' ? { purpose } : { purpose, step: next })
      }
    />
  );
}
