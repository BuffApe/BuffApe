// Reads each version of a set, and the version live now for each item, to show them side by side.
import { type ContentSetDetail, getContentVersion } from '@buffcore/contracts/content';
import type { Client } from '@buffcore/sdk';
import { useQueries } from '@tanstack/react-query';
import { ErrorState, Loading } from '../../components/states.tsx';
import type { ReviewVersion } from './types.ts';

/**
 * The set's versions with their content, in the set's order. While the set hasn't gone live,
 * each item that has a live version also gets that one, to compare with. Reads are keyed like
 * `useRoute(api, getContentVersion, …)`, so publishing refreshes them, and then by the version's
 * run and tries: a draft regenerated in place (an item sent back) is read again as soon as the set
 * shows its new try.
 */
export function useVersionContents(api: Client, set: ContentSetDetail): ReviewVersion[] {
  const comparing = set.state === 'drafting' || set.state === 'in_review';
  const liveOf = (v: ContentSetDetail['versions'][number]) =>
    comparing && v.liveVersionId && v.liveVersionId !== v.id ? v.liveVersionId : null;
  const wanted = set.versions.flatMap((v) => {
    const live = liveOf(v);
    return [
      { params: { itemId: v.itemId, versionId: v.id }, tried: JSON.stringify([v.runId, v.qa]) },
      ...(live ? [{ params: { itemId: v.itemId, versionId: live }, tried: '' }] : []),
    ];
  });
  const results = useQueries({
    queries: wanted.map(({ params, tried }) => ({
      queryKey: ['GET', getContentVersion.path, { params }, api.locale(), tried],
      queryFn: () => api.call(getContentVersion, { params }),
    })),
  });
  const read = new Map(wanted.map((w, i) => [w.params.versionId, results[i]]));

  return set.versions.map((row): ReviewVersion => {
    const mine = read.get(row.id);
    const liveId = liveOf(row);
    const live = liveId ? read.get(liveId) : undefined;
    const failed = [mine, live].find((r) => r?.error);
    if (failed)
      return {
        row,
        state: <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />,
      };
    if (!mine?.data || (liveId && !live?.data)) return { row, state: <Loading /> };
    return { row, content: mine.data.content, ...(live?.data ? { live: live.data } : {}) };
  });
}
