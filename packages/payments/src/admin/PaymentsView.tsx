// Payments in the console, as a view: props in, UI out (wired once the prototype is approved).
// The lists hold the addresses people gave Stripe, a named sensitive read: the page shows the
// audit line.
import { Badge, Banner, Button, KV, Page, Panel, Tabs, useFormat } from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import type { FailedRow, PaymentsMode, Plan, SubscriptionRow } from '../contract.ts';
import { FailedList, PlanList, SubscriptionList } from './PaymentsLists.tsx';

export type PaymentsTab = 'subscriptions' | 'failed' | 'plans';

export interface PaymentsViewProps {
  mode: PaymentsMode;
  counts: { active: number; pastDue: number; canceled: number; failed: number };
  plans: readonly Plan[];
  tab: PaymentsTab;
  onTab: (tab: PaymentsTab) => void;
  subscriptions: readonly SubscriptionRow[];
  failed: readonly FailedRow[];
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or an error, shown instead of the page's content. */
  state?: ReactNode;
}

/** Whether payments work, honestly: never green unless they take real payments. */
function ModeBadge({ mode }: { mode: PaymentsMode }) {
  const t = useT();
  const label = t(`payments.admin.mode.${mode}`);
  if (mode === 'live') return <Badge status="healthy">{label}</Badge>;
  if (mode === 'test')
    return (
      <Badge tone="attention" icon="sliders-horizontal">
        {label}
      </Badge>
    );
  return <Badge status={mode === 'off' ? 'unknown' : 'down'}>{label}</Badge>;
}

export function PaymentsView(props: PaymentsViewProps) {
  const { mode, counts, plans, tab, state } = props;
  const t = useT();
  const f = useFormat();
  return (
    <Page title={t('payments.admin.title')} audit actions={<ModeBadge mode={mode} />}>
      {state ?? (
        <>
          {mode === 'off' || mode === 'refused' ? (
            <Banner tone={mode === 'off' ? 'info' : 'error'} icon="circle-alert">
              {t(`payments.admin.setup.${mode}`)}
            </Banner>
          ) : null}
          <Panel title={t('payments.admin.summary')}>
            <div style={{ padding: 'var(--space-4)' }}>
              <KV
                cols={4}
                items={[
                  [t('payments.admin.state.active'), f.number(counts.active)],
                  [t('payments.admin.state.past_due'), f.number(counts.pastDue)],
                  [t('payments.admin.state.canceled'), f.number(counts.canceled)],
                  [t('payments.admin.failedCount'), f.number(counts.failed)],
                ]}
              />
            </div>
          </Panel>
          <Tabs<PaymentsTab>
            label={t('payments.admin.title')}
            tabs={[
              ['subscriptions', t('payments.admin.tabs.subscriptions')],
              ['failed', t('payments.admin.tabs.failed')],
              ['plans', t('payments.admin.tabs.plans')],
            ]}
            value={tab}
            onChange={props.onTab}
          />
          {tab === 'subscriptions' ? (
            <SubscriptionList rows={props.subscriptions} plans={plans} />
          ) : tab === 'failed' ? (
            <>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                {t('payments.admin.failedHelp')}
              </p>
              <FailedList rows={props.failed} plans={plans} />
            </>
          ) : (
            <>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                {t('payments.admin.plansHelp')}
              </p>
              <PlanList plans={plans} />
            </>
          )}
          {tab !== 'plans' && props.hasMore && props.onMore ? (
            <div>
              <Button
                variant="secondary"
                loading={Boolean(props.loadingMore)}
                onClick={props.onMore}
              >
                {t('admin.common.loadMore')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Page>
  );
}
