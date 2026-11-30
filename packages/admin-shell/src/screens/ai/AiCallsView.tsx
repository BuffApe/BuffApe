// AI › Calls: every AI call, filtered by purpose, result or a product's reference, with totals for
// the filters. A row opens the call. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { Metrics } from '../../components/Metrics.tsx';
import { Page } from '../../components/Page.tsx';
import { useFormat } from '../../hooks.ts';
import { CallFilters } from './CallFilters.tsx';
import { CallList } from './CallList.tsx';
import type { AiCallFilters, CallRow, CallTotals } from './types.ts';

export interface AiCallsViewProps {
  calls: readonly CallRow[];
  /** Totals over every call the filters match; absent until they are counted. */
  totals?: CallTotals;
  filters: AiCallFilters;
  onFilters: (filters: AiCallFilters) => void;
  onOpen: (callId: string) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

/** The totals for the filters: calls, cost, tokens, and the median and 95th-percentile times. */
function Totals({ totals }: { totals: CallTotals }) {
  const t = useT();
  const f = useFormat();
  const time = (ms: number | null) => (ms === null ? t('admin.common.none') : f.ms(ms));
  return (
    <Metrics
      label={t('admin.ai.totals.label')}
      items={[
        { label: t('admin.ai.totals.calls'), value: f.number(totals.calls) },
        { label: t('admin.ai.cols.cost'), value: f.microUsd(totals.costMicroUsd) },
        {
          label: t('admin.ai.totals.tokens'),
          value: f.number(totals.tokensIn + totals.tokensOut),
          detail: t('admin.ai.tokens', {
            input: f.number(totals.tokensIn),
            output: f.number(totals.tokensOut),
          }),
        },
        { label: t('admin.ai.totals.p50'), value: time(totals.p50Ms) },
        { label: t('admin.ai.totals.p95'), value: time(totals.p95Ms) },
      ]}
    />
  );
}

export function AiCallsView({
  calls,
  totals,
  filters,
  onFilters,
  onOpen,
  hasMore,
  loadingMore,
  onMore,
  state,
}: AiCallsViewProps) {
  const t = useT();
  const filtered = Object.keys(filters).length > 0;
  return (
    <Page audit={false} title={t('admin.rail.aiCalls')} sub={t('admin.ai.sub')}>
      <CallFilters value={filters} onApply={onFilters} />
      {totals && <Totals totals={totals} />}
      {state ?? (
        <CallList
          calls={calls}
          label={t('admin.ai.listLabel')}
          onOpen={onOpen}
          empty={filtered ? t('admin.ai.emptyFiltered') : t('admin.ai.empty')}
        />
      )}
      {!state && hasMore && onMore && (
        <div>
          <Button variant="secondary" loading={Boolean(loadingMore)} onClick={onMore}>
            {t('admin.common.loadMore')}
          </Button>
        </div>
      )}
    </Page>
  );
}
