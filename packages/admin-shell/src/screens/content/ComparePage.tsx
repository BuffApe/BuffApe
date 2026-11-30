// Two versions of an item side by side, read from the API. Without a pick in the address, the end
// is the version the item's page shows (its draft, else what is live) and the start is what is
// live, else the version before.
import {
  type ContentItemDetail,
  type ContentVersionRow,
  getContentVersion,
} from '@buffcore/contracts/content';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { ContentCompareView } from './ContentCompareView.tsx';
import { shownVersion } from './ContentItemView.tsx';
import type { Kinds } from './labels.tsx';

export interface ComparePageProps {
  item: ContentItemDetail;
  kinds: Kinds;
  start?: string | undefined;
  end?: string | undefined;
  onPick: (start: string, end: string) => void;
  onBack: () => void;
}

/** The version to compare `end` with: what is live, else the newest older one, else any other. */
function startFor(item: ContentItemDetail, end: ContentVersionRow | undefined): string {
  const others = item.versions.filter((v) => v.id !== end?.id);
  const live = others.find((v) => v.id === item.liveVersionId);
  const older = others.find((v) => end && v.versionNo < end.versionNo);
  return (live ?? older ?? others[0] ?? end)?.id ?? '';
}

export function ComparePage({ item, kinds, start, end, onPick, onBack }: ComparePageProps) {
  const { api } = useAdmin();
  const endId = end ?? shownVersion(item)?.id ?? '';
  const startId =
    start ??
    startFor(
      item,
      item.versions.find((v) => v.id === endId),
    );
  const read = (versionId: string) => ({ params: { itemId: item.id, versionId } });
  const a = useRoute(api, getContentVersion, read(startId));
  const b = useRoute(api, getContentVersion, read(endId));
  const failed = a.error ?? b.error;
  return (
    <ContentCompareView
      item={item}
      kinds={kinds}
      start={{ versionId: startId, content: a.data?.content }}
      end={{ versionId: endId, content: b.data?.content }}
      onStart={(id) => onPick(id, endId)}
      onEnd={(id) => onPick(startId, id)}
      state={
        failed ? (
          <ErrorState
            error={failed}
            onRetry={() => {
              void a.refetch();
              void b.refetch();
            }}
          />
        ) : a.isPending || b.isPending ? (
          <Loading />
        ) : undefined
      }
      onBack={onBack}
    />
  );
}
