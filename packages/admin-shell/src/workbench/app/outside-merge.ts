import {
  type OutsideMergeReply,
  outsideMergeReplySchema,
  type StudioState,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useCallback, useRef, useState } from 'react';

/** Longer than the host's longest `act` (30 s), so the server's own timeout answers first. */
const MERGE_LIMIT = 35_000;
type T = ReturnType<typeof useT>;
/** `unreachable`: no answer reached the page (offline, an error page, or no reply in time). */
export type OutsideMergeOutcome = OutsideMergeReply | { status: 'unreachable' };

/** Merge shows on an outside change only when the host registered `act` and the viewer may build. */
export function canMergeOutside(state: Pick<StudioState, 'outside' | 'viewer'> | null): boolean {
  const rights = state?.viewer?.rights;
  return (
    state?.outside?.merges === true &&
    (rights === 'all' || (Array.isArray(rights) && rights.includes('build')))
  );
}

/** One POST; a failure is never a silent success. */
export async function postOutsideMerge(
  change: string,
  token: string,
  fetch: (url: string, init?: RequestInit) => Promise<Response> = globalThis.fetch,
): Promise<OutsideMergeOutcome> {
  try {
    const response = await fetch(workbenchApi.outsideMerge, {
      method: 'POST',
      headers: { [workbenchApi.tokenHeader]: token, 'content-type': 'application/json' },
      body: JSON.stringify({ change }),
      signal: AbortSignal.timeout(MERGE_LIMIT),
    });
    if (![200, 202, 409].includes(response.status)) return { status: 'unreachable' };
    const parsed = outsideMergeReplySchema.safeParse(await response.json());
    return parsed.success ? parsed.data : { status: 'unreachable' };
  } catch {
    return { status: 'unreachable' };
  }
}

/** The page's own words for each answer; a host's code and receipt are shown as they came. */
export function outsideMergeWords(t: T, outcome: OutsideMergeOutcome): string {
  switch (outcome.status) {
    case 'merged':
      return outcome.receipt
        ? t('studio.outside.merge.mergedReceipt', { receipt: outcome.receipt })
        : t('studio.outside.merge.merged');
    case 'refused':
      return t('studio.outside.merge.refused', { code: outcome.code });
    default:
      return t(`studio.outside.merge.${outcome.status}`);
  }
}

/**
 * Merge for the Work board's outside rows: one merge at a time from this page, the answer as a
 * sentence, and `epoch` raised after every answer so `useOutside` reads the source again.
 */
export function useOutsideMerge(
  token: string,
  fetch?: (url: string, init?: RequestInit) => Promise<Response>,
) {
  const t = useT();
  const [merging, setMerging] = useState<string>();
  const [notice, setNotice] = useState<{ change: string; text: string; ok: boolean }>();
  const [epoch, setEpoch] = useState(0);
  // A ref, not state: two presses in one tick must still send one merge.
  const busy = useRef(false);
  const merge = useCallback(
    async (change: string) => {
      if (busy.current) return;
      busy.current = true;
      setMerging(change);
      setNotice(undefined);
      try {
        const outcome = await postOutsideMerge(change, token, fetch);
        setNotice({
          change,
          text: outsideMergeWords(t, outcome),
          ok: outcome.status === 'merged' || outcome.status === 'pending',
        });
      } finally {
        busy.current = false;
        setMerging(undefined);
        setEpoch((value) => value + 1);
      }
    },
    [token, fetch, t],
  );
  return { merge, merging, notice, epoch };
}
