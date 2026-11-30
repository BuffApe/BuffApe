// The console's three lists: subscriptions with their state, failed payments, and the plans.
import { Badge, DataList, useFormat } from '@buffcore/admin-shell';
import { formatDate, formatMoney } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { FailedRow, Plan, SubscriptionRow } from '../contract.ts';
import { priceText } from '../price.ts';

const mono = { fontFamily: 'var(--font-mono)', fontSize: 'var(--font-size-caption)' } as const;

const planName = (plans: readonly Plan[], key: string) =>
  plans.find((p) => p.key === key)?.name ?? key;

function StateBadge({ row }: { row: SubscriptionRow }) {
  const t = useT();
  if (row.status === 'past_due')
    return (
      <Badge tone="attention" icon="triangle-alert">
        {t('payments.admin.state.past_due')}
      </Badge>
    );
  if (row.status === 'canceled') return <Badge>{t('payments.admin.state.canceled')}</Badge>;
  if (row.ending)
    return (
      <Badge tone="neutral" icon="clock">
        {t('payments.admin.state.ending')}
      </Badge>
    );
  return (
    <Badge tone="success" icon="circle-check">
      {t('payments.admin.state.active')}
    </Badge>
  );
}

export function SubscriptionList(props: {
  rows: readonly SubscriptionRow[];
  plans: readonly Plan[];
}) {
  const t = useT();
  const { locale } = useLocale();
  const when = (row: SubscriptionRow) => {
    if (!row.periodEnd) return '';
    const date = formatDate(locale, row.periodEnd);
    if (row.status === 'canceled') return t('payments.admin.endedOn', { date });
    return t(row.ending ? 'payments.admin.endsOn' : 'payments.admin.renewsOn', { date });
  };
  return (
    <DataList
      label={t('payments.admin.tabs.subscriptions')}
      cols={[
        { k: t('payments.admin.cols.email'), w: 'minmax(0,2.2fr)' },
        { k: t('payments.admin.cols.plan'), w: 'minmax(0,1.2fr)' },
        { k: t('payments.admin.cols.state'), w: 'minmax(0,1.2fr)' },
        { k: t('payments.admin.cols.period'), w: 'minmax(0,1.6fr)' },
      ]}
      rows={props.rows.map((row) => ({
        id: row.id,
        cells: [
          { v: row.email ?? t('payments.admin.noEmail') },
          { v: planName(props.plans, row.plan) },
          { v: row.status, el: <StateBadge row={row} /> },
          { v: when(row), sort: row.periodEnd ?? '' },
        ],
      }))}
      empty={t('payments.admin.emptySubscriptions')}
    />
  );
}

export function FailedList(props: { rows: readonly FailedRow[]; plans: readonly Plan[] }) {
  const t = useT();
  const f = useFormat();
  const { locale } = useLocale();
  return (
    <DataList
      label={t('payments.admin.tabs.failed')}
      cols={[
        { k: t('payments.admin.cols.email'), w: 'minmax(0,2.2fr)' },
        { k: t('payments.admin.cols.plan'), w: 'minmax(0,1.2fr)' },
        { k: t('payments.admin.cols.failedAt'), w: 'minmax(0,1.6fr)' },
        // Last, at the row's end: an amount reads against its column, apart from the date.
        { k: t('payments.admin.cols.amount'), w: 'minmax(0,1fr)', end: true },
      ]}
      rows={props.rows.map((row) => ({
        id: row.id,
        cells: [
          { v: row.email ?? t('payments.admin.noEmail') },
          { v: planName(props.plans, row.plan) },
          { v: f.dateTime(row.at), sort: row.at },
          { v: formatMoney(locale, row.amount, row.currency), sort: row.amount },
        ],
      }))}
      empty={t('payments.admin.emptyFailed')}
    />
  );
}

export function PlanList({ plans }: { plans: readonly Plan[] }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <DataList
      label={t('payments.admin.tabs.plans')}
      cols={[
        { k: t('payments.admin.cols.plan'), w: 'minmax(0,1.4fr)' },
        { k: t('payments.admin.cols.key'), w: 'minmax(0,1.2fr)' },
        { k: t('payments.admin.cols.price'), w: 'minmax(0,1.6fr)' },
        { k: t('payments.admin.cols.kind'), w: 'minmax(0,1fr)' },
      ]}
      rows={plans.map((plan) => ({
        id: plan.key,
        cells: [
          { v: plan.name },
          { v: plan.key, el: <span style={mono}>{plan.key}</span> },
          plan.price
            ? { v: priceText(t, locale, plan.price) }
            : {
                v: t('payments.admin.noPrice'),
                el: (
                  <Badge tone="attention" icon="triangle-alert">
                    {t('payments.admin.noPrice')}
                  </Badge>
                ),
              },
          {
            v: t(
              !plan.price
                ? 'payments.admin.kind.unknown'
                : plan.price.interval
                  ? 'payments.admin.kind.subscription'
                  : 'payments.admin.kind.oneOff',
            ),
          },
        ],
      }))}
      empty={t('payments.admin.emptyPlans')}
    />
  );
}
