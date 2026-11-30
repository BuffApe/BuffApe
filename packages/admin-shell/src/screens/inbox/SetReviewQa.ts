// A generated set's QA report in set review (the `generation` feature), read from the API and read
// again while an item regenerates: the summary, each version's result, and sending one item back
// with a note (asked first). Without the feature, or for a set no run wrote, there is no report.
import { getContentSet, getContentVersion } from '@buffcore/contracts/content';
import { getQaReport, sendBackGenerationItem } from '@buffcore/contracts/generation';
import { getInboxItem, listInbox } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import type { useConfirm } from '../../components/ConfirmDialog.tsx';
import { itemQa, RUN_POLL_MS } from '../content/RunsMap.ts';
import type { useSetConfirms } from './confirms.ts';
import type { QAReportSummary } from './QAReport.tsx';
import type { ReviewVersion, SetVersion } from './types.ts';

export function useSetReviewQa(setId: string, setState: string) {
  const t = useT();
  const { api, product } = useAdmin();
  const report = useRoute(
    api,
    getQaReport,
    { params: { setId } },
    {
      enabled: product.features.includes('generation'),
      // While an item regenerates the set waits in `qa`; read again until it is back.
      refetchInterval: (q) =>
        setState === 'qa' || q.state.data?.report?.items.some((i) => i.result === 'working')
          ? RUN_POLL_MS
          : false,
    },
  );
  const found = report.data?.report;
  const summary: QAReportSummary | undefined = found
    ? {
        runId: found.run.id,
        runDisplayId: found.run.displayId,
        costMicro: found.costMicroUsd,
      }
    : undefined;
  const byVersion = new Map(
    (found?.items ?? []).filter((i) => i.result).map((i) => [i.versionId, itemQa(i, t)]),
  );
  /** The versions with their QA result, for the panels and the publish dialog. */
  const withQa = (versions: readonly ReviewVersion[]): ReviewVersion[] =>
    versions.map((v) => {
      const qa = byVersion.get(v.row.id);
      return qa ? { ...v, qa } : v;
    });
  return { report: summary, withQa };
}

/** Send one generated item back to regenerate with a note, after asking. */
export function useSendBackItem(
  confirm: ReturnType<typeof useConfirm>,
  words: ReturnType<typeof useSetConfirms>,
) {
  const { api } = useAdmin();
  const send = useAction(api, sendBackGenerationItem, [
    getQaReport.path,
    getContentSet.path,
    getContentVersion.path,
    getInboxItem.path,
    listInbox.path,
  ]);
  return (row: SetVersion, note: string) =>
    confirm.ask({
      ...words.sendBackItem(row, note),
      run: () => send.mutateAsync({ params: { versionId: row.id }, body: { note } }),
    });
}
