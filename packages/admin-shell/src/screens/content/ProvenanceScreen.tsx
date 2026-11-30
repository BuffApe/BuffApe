// Provenance, read from the API (the `generation` feature): where one version came from, in the
// item's sheet. While it loads, or if it can't be read, the same sheet says so.
import { getProvenance } from '@buffcore/contracts/generation';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { Sheet } from '../../components/Sheet.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { useNames } from '../inbox/useNames.ts';
import { ProvenanceSheet } from './ProvenanceSheet.tsx';
import { provenance } from './RunsMap.ts';

export interface ProvenanceScreenProps {
  versionId: string;
  onOpenRun: (runId: string) => void;
  onClose: () => void;
}

export function ProvenanceScreen({ versionId, onOpenRun, onClose }: ProvenanceScreenProps) {
  const t = useT();
  const { api } = useAdmin();
  const names = useNames();
  const answer = useRoute(api, getProvenance, { params: { versionId } });
  if (!answer.data)
    return (
      <Sheet title={t('admin.generation.provenance.action')} onClose={onClose}>
        {answer.error ? (
          <ErrorState error={answer.error} onRetry={() => void answer.refetch()} />
        ) : (
          <Loading />
        )}
      </Sheet>
    );
  return (
    <ProvenanceSheet
      provenance={provenance(answer.data, t)}
      names={names}
      onOpenRun={onOpenRun}
      onClose={onClose}
    />
  );
}
