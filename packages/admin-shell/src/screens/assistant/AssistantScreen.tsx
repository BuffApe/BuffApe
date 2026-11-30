import { getAssistantPurpose } from '@buffcore/contracts/automation';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { AssistantView } from './AssistantView.tsx';
import { mapAsk } from './map-ask.ts';
import { planControls } from './plan-controls.tsx';
import { useAsk } from './use-ask.ts';
import { usePlan } from './use-plan.ts';

export function AssistantScreen() {
  const { api } = useAdmin();
  const t = useT();
  const { draft, setDraft, asked, send, read, ask, clear, update } = useAsk(api);
  const current = read.data ?? asked;
  const plans = usePlan(api, current, update);
  const purpose = useRoute(api, getAssistantPurpose, {}, { retry: false });
  if (purpose.isPending) return <Loading />;
  if (purpose.error)
    return <ErrorState error={purpose.error} onRetry={() => void purpose.refetch()} />;
  const data = mapAsk(purpose.data, current, t);
  return (
    <>
      {send.error && <ErrorState error={send.error} onRetry={() => void ask(draft)} />}
      {read.error && <ErrorState error={read.error} onRetry={() => void read.refetch()} />}
      {plans.error && <ErrorState error={plans.error} onRetry={() => void read.refetch()} />}
      <AssistantView
        {...data}
        draft={draft}
        onDraft={setDraft}
        onAsk={(question) => void ask(question)}
        onNew={clear}
        {...planControls(plans, current, data)}
      />
    </>
  );
}
