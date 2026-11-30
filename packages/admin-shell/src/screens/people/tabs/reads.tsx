// What a tab shows while its reads aren't done: loading, or the first error with a retry. And
// "Load more" under a list read page by page.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { ErrorState, Loading } from '../../../components/states.tsx';
import type { Read } from './names.ts';

/** Loading or the error, in place of the tab's content; nothing once every read is done. */
export function waiting(reads: readonly Read[]): { state?: ReactNode } {
  const failed = reads.find((r) => r.error);
  if (failed) {
    return {
      // Only the failed reads again: the account's own is an audited read.
      state: (
        <ErrorState
          error={failed.error}
          onRetry={() => {
            for (const r of reads) if (r.error) r.refetch();
          }}
        />
      ),
    };
  }
  return reads.some((r) => r.isPending) ? { state: <Loading /> } : {};
}

export function LoadMore({
  list,
}: {
  list: { hasMore: boolean; loadingMore: boolean; more: () => void };
}) {
  const t = useT();
  if (!list.hasMore) return null;
  return (
    <div>
      <Button variant="secondary" loading={list.loadingMore} onClick={list.more}>
        {t('admin.common.loadMore')}
      </Button>
    </div>
  );
}
