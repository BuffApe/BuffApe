// Analytics, read from the analytics route: its counts as the server answers them (no one named).
// With `ai` on, a way to AI › Usage and costs, where spend lives.
import { getAnalyticsCounts } from '@buffcore/contracts/analytics';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { useOpen } from '../people/navigate.ts';
import { AnalyticsView } from './AnalyticsView.tsx';
import type { AnalyticsData } from './types.ts';

export const AI_USAGE_PATH = '/ai/usage';

const NOTHING: AnalyticsData = {
  from: '1970-01-01',
  to: '1970-01-01',
  activity: [],
  active: { day: 0, week: 0, month: 0, daily: [] },
  sessions: null,
  languages: [],
};

export function AnalyticsScreen() {
  const { api, product } = useAdmin();
  const go = useOpen();
  const counts = useRoute(api, getAnalyticsCounts, {});
  return (
    <AnalyticsView
      {...(counts.data ?? NOTHING)}
      {...(product.features.includes('ai') ? { onAiUsage: () => go(AI_USAGE_PATH, {}) } : {})}
      {...(counts.isPending
        ? { state: <Loading /> }
        : counts.error
          ? { state: <ErrorState error={counts.error} onRetry={() => void counts.refetch()} /> }
          : {})}
    />
  );
}
