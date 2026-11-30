// AI › Usage and costs read from the API: the last 30 days, this month's groups and today's spend
// by purpose (UsageMap.ts). The grouping stays in the address (`?by=model`).
import { getAiUsage } from '@buffcore/contracts/ai';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { useSearchParams } from '../../router.ts';
import { AiUsageView } from './AiUsageView.tsx';
import { USAGE_BY, type UsageBy, type UsageSummary } from './profile-types.ts';
import { daysThisMonth, USAGE_DAYS, usageSummary } from './UsageMap.ts';

/** Shown behind the loading and error states: nothing yet. */
const EMPTY: UsageSummary = {
  today: { calls: 0, costMicroUsd: 0 },
  month: { calls: 0, costMicroUsd: 0, tokensIn: 0, tokensOut: 0 },
  days: [],
  groups: { purpose: [], class: [], provider: [], model: [] },
  purposes: [],
};

export function UsageScreen() {
  const t = useT();
  const { api } = useAdmin();
  const [search, setSearch] = useSearchParams();
  const by: UsageBy = (USAGE_BY as readonly string[]).includes(search.by ?? '')
    ? (search.by as UsageBy)
    : 'purpose';
  const period = useRoute(api, getAiUsage, { query: { days: USAGE_DAYS } });
  const days = period.data ? daysThisMonth(period.data) : 0;
  const month = useRoute(api, getAiUsage, { query: { days } }, { enabled: days > 0 });
  const today = useRoute(api, getAiUsage, { query: { days: 1 } });
  const reads = [period, month, today];
  const failed = reads.find((r) => r.error);
  const usage =
    period.data && month.data && today.data
      ? usageSummary(period.data, month.data, today.data, t('admin.common.none'))
      : null;
  return (
    <AiUsageView
      usage={usage ?? EMPTY}
      by={by}
      onBy={(next) => setSearch(next === 'purpose' ? {} : { by: next })}
      state={
        failed?.error ? (
          <ErrorState
            error={failed.error}
            onRetry={() => {
              for (const r of reads) if (r.error) void r.refetch();
            }}
          />
        ) : usage ? undefined : (
          <Loading />
        )
      }
    />
  );
}
