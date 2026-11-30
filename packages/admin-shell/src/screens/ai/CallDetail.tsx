// One AI call, read from the API: the console's AI › Calls opens it, and products show it too
// (a tutoring app's Lesson Studio opens a turn's call). Reading a call whose class carries personal data
// is recorded; the page says so.
import { getAiCall } from '@buffcore/contracts/ai';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { BackButton } from '../content/labels.tsx';
import { CallDetailView } from './CallDetailView.tsx';

export interface CallDetailProps {
  callId: string;
  /** Back to where the operator came from. */
  onBack: () => void;
  /** Opens another call of the same request; without it, that call shows here in place. */
  onOpen?: (callId: string) => void;
}

export function CallDetail({ callId, onBack, onOpen }: CallDetailProps) {
  const t = useT();
  const { api } = useAdmin();
  // A call opened here, from the one given; a new `callId` shows that one instead.
  const [opened, setOpened] = useState<{ from: string; id: string } | null>(null);
  const shown = opened?.from === callId ? opened.id : callId;
  const detail = useRoute(api, getAiCall, { params: { callId: shown } });
  const back = <BackButton label={t('admin.ai.call.back')} onBack={onBack} />;

  if (!detail.data)
    return (
      <Page audit={false} actions={back}>
        {detail.error ? (
          <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  return (
    <CallDetailView
      call={detail.data.call}
      audited={detail.data.audited}
      sameRequest={detail.data.sameRequest}
      onOpen={onOpen ?? ((id) => setOpened({ from: callId, id }))}
      onBack={onBack}
    />
  );
}
