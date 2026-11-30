// Operations › Status: the lines modules and extensions add (worst first), each process by its
// heartbeat, the database and Redis, outside services by their last 15 minutes, and the last
// backup and restore test. Honest: never heard from is
// Unknown, an expired heartbeat is Down, and Unknown is never green. A line shows its age when the
// checks ran ("Last heard 4 seconds ago"), not the clock time. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { BackupsPanel, backupLabel } from './BackupsPanel.tsx';
import { ModuleLines } from './ModuleLines.tsx';
import type { ProcessCheck, StatusViewData, StoreCheck } from './status-types.ts';
import { DETAIL, NAME, STATE, TrafficList } from './TrafficList.tsx';

export interface StatusViewProps extends StatusViewData {
  onRefresh: () => void;
  refreshing?: boolean;
  /** Loading or error, shown instead of the checks. */
  state?: ReactNode;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;

function Processes({ rows, checkedAt }: { rows: readonly ProcessCheck[]; checkedAt: string }) {
  const t = useT();
  const f = useFormat();
  return (
    <DataList
      label={t('admin.ops.status.processes')}
      cols={[
        { k: t('admin.ops.status.processes'), w: NAME },
        { k: t('admin.ops.status.cols.state'), w: STATE },
        { k: t('admin.ops.status.cols.heartbeat'), w: DETAIL },
      ]}
      rows={rows.map((p) => ({
        id: p.key,
        cells: [
          { v: p.name },
          { el: <Badge status={p.status} /> },
          {
            el: (
              <span style={caption}>
                {p.lastSeenAt
                  ? t('admin.ops.status.lastSeen', { date: f.ago(p.lastSeenAt, checkedAt) })
                  : t('admin.ops.status.neverSeen')}
              </span>
            ),
          },
        ],
      }))}
    />
  );
}

/** The database and Redis answer or don't: a state, nothing more. */
function Stores({ rows }: { rows: readonly StoreCheck[] }) {
  const t = useT();
  return (
    <DataList
      label={t('admin.ops.status.stores')}
      cols={[
        { k: t('admin.ops.status.stores'), w: NAME },
        // As wide as State and the detail beside it in the other lists, so the states line up.
        { k: t('admin.ops.status.cols.state'), w: 'minmax(0,3.2fr)' },
      ]}
      rows={rows.map((s) => ({
        id: s.key,
        cells: [{ v: t(`admin.ops.status.store.${s.key}`) }, { el: <Badge status={s.status} /> }],
      }))}
    />
  );
}

/** What needs looking at first: anything Down, then anything Degraded or Unknown. */
function Summary({ data }: { data: StatusViewData }) {
  const t = useT();
  const f = useFormat();
  const all = [
    ...data.processes.map((p) => [p.name, p.status] as const),
    ...data.stores.map((s) => [t(`admin.ops.status.store.${s.key}`), s.status] as const),
    ...data.traffic.map((s) => [s.name, s.status] as const),
    ...data.backups.map((b) => [t(backupLabel(b.kind)), b.status] as const),
    ...(data.modules ?? []).flatMap((g) =>
      g.lines.map(
        (l) =>
          [t('admin.ops.status.module.line', { module: g.name, line: l.name }), l.status] as const,
      ),
    ),
  ];
  const named = (status: string) => all.filter(([, s]) => s === status).map(([name]) => name);
  const down = named('down');
  const unsure = [...named('degraded'), ...named('unknown')];
  if (down.length) {
    return (
      <Banner tone="attention" title={t('admin.ops.status.downTitle', { count: down.length })}>
        {t('admin.ops.status.downBody', { names: f.list(down), count: down.length })}
      </Banner>
    );
  }
  if (unsure.length) {
    return (
      <Banner tone="info" title={t('admin.ops.status.unsureTitle', { count: unsure.length })}>
        {t('admin.ops.status.unsureBody', { names: f.list(unsure), count: unsure.length })}
      </Banner>
    );
  }
  return <Banner tone="success">{t('admin.ops.status.allHealthy')}</Banner>;
}

export function StatusView({ onRefresh, refreshing, state, ...data }: StatusViewProps) {
  const t = useT();
  const f = useFormat();
  return (
    <Page
      audit={false}
      title={t('admin.rail.status')}
      sub={t('admin.ops.status.sub')}
      actions={
        <Button
          size="sm"
          variant="secondary"
          icon="refresh-cw"
          loading={refreshing ?? false}
          onClick={onRefresh}
        >
          {t('admin.ops.status.refresh')}
        </Button>
      }
    >
      {state ?? (
        <>
          <span style={caption}>
            {t('admin.ops.status.checkedAt', { date: f.dateTime(data.checkedAt) })}
          </span>
          <Summary data={data} />
          {/* What the product runs first; BuffCore's own parts after it. */}
          {data.modules && <ModuleLines groups={data.modules} checkedAt={data.checkedAt} />}
          <Processes rows={data.processes} checkedAt={data.checkedAt} />
          <Stores rows={data.stores} />
          <TrafficList rows={data.traffic} checkedAt={data.checkedAt} />
          <BackupsPanel backups={data.backups} checkedAt={data.checkedAt} />
        </>
      )}
    </Page>
  );
}
