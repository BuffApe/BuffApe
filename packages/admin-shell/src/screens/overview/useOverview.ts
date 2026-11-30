// What the Overview reads, each only where its feature is on: the open items of each inbox view
// (flags in Safety's order, so high ones come first), status, AI spend today (with `ai`) and the
// latest weekly summary (with `automation`; without it, P1's "no week" state).
import { getAiUsage } from '@buffcore/contracts/ai';
import { getWeeklySummary } from '@buffcore/contracts/automation';
import { listInbox } from '@buffcore/contracts/inbox';
import { getStatus } from '@buffcore/contracts/ops';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { type Counted, NEEDS_PAGE, pinnedOf, servicesOf, spendOf, weekOf } from './overview-map.ts';

/**
 * Read on every visit and each minute, so a flag decided in Safety is gone on the way back and one
 * raised elsewhere shows without a reload.
 */
const FRESH = { staleTime: 0, refetchInterval: 60_000 } as const;

function useOpenItems(kind: string, enabled = true) {
  const { api } = useAdmin();
  const order = kind === 'flag' ? 'severity' : 'newest';
  return useRoute(
    api,
    listInbox,
    { query: { kind, status: 'open', order, limit: NEEDS_PAGE } },
    { ...FRESH, enabled },
  );
}

const counted = (page: { items: Counted['items']; nextCursor: string | null } | undefined) => ({
  items: page?.items ?? [],
  more: Boolean(page?.nextCursor),
});

export function useOverview() {
  const { api, product } = useAdmin();
  const t = useT();
  const automation = product.features.includes('automation');
  const ai = product.features.includes('ai');
  const flags = useOpenItems('flag');
  const reports = useOpenItems('report');
  const drafts = useOpenItems('ai_draft', automation);
  const alerts = useOpenItems('alert');
  const reviews = useOpenItems('set_review');
  const status = useRoute(api, getStatus, {}, FRESH);
  const usage = useRoute(api, getAiUsage, { query: { days: 1 } }, { ...FRESH, enabled: ai });
  const summary = useRoute(api, getWeeklySummary, {}, { ...FRESH, enabled: automation });
  const pending = [
    flags,
    reports,
    alerts,
    reviews,
    status,
    ...(automation ? [drafts, summary] : []),
    ...(ai ? [usage] : []),
  ];
  const failed = pending.find((r) => r.error);
  const ready = pending.every((r) => r.data);
  return {
    error: failed?.error ?? null,
    retry: () => {
      for (const r of pending) if (r.error) void r.refetch();
    },
    data: ready
      ? {
          flags: counted(flags.data),
          pinned: pinnedOf(flags.data?.items ?? []),
          reports: counted(reports.data),
          drafts: automation ? counted(drafts.data) : null,
          alerts: counted(alerts.data),
          reviews: counted(reviews.data),
          status: status.data
            ? servicesOf(status.data, (key) => t(`admin.overview.status.${key}`))
            : [],
          spend: ai && usage.data ? spendOf(usage.data) : null,
          week: automation && summary.data ? weekOf(summary.data.week) : null,
        }
      : null,
  };
}
