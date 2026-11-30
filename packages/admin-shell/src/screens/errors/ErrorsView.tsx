// The error groups list, with a tab for each status. Views only: props in, UI out.
import { ERROR_STATUSES } from '@buffcore/contracts/errors';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { Tabs } from '../../components/Tabs.tsx';
import { useFormat } from '../../hooks.ts';
import type { ErrorStatus, Group } from './types.ts';

export interface ErrorsViewProps {
  status: ErrorStatus;
  onStatus: (status: ErrorStatus) => void;
  groups: readonly Group[];
  onOpen: (groupId: string) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or error, shown under the tabs instead of the list. */
  state?: ReactNode;
}

export function ErrorsView({
  status,
  onStatus,
  groups,
  onOpen,
  hasMore,
  loadingMore,
  onMore,
  state,
}: ErrorsViewProps) {
  const t = useT();
  const f = useFormat();
  return (
    <>
      <Tabs
        label={t('admin.errors.byStatus')}
        tabs={ERROR_STATUSES.map((s) => [s, t(`admin.errors.status.${s}`)] as const)}
        value={status}
        onChange={onStatus}
      />
      {state ?? (
        <DataList
          label={t('admin.errors.listLabel')}
          cols={[
            { k: t('admin.errors.cols.error'), w: 'minmax(0,3fr)' },
            { k: t('admin.errors.cols.source') },
            { k: t('admin.errors.cols.count'), end: true, w: 'minmax(0,0.7fr)' },
            { k: t('admin.errors.cols.people'), end: true, w: 'minmax(0,0.7fr)' },
            { k: t('admin.errors.cols.lastSeen'), w: 'minmax(0,1.3fr)' },
            { k: t('admin.errors.cols.release') },
          ]}
          rows={groups.map((g) => ({
            id: g.id,
            cells: [
              {
                v: g.title,
                el: (
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span
                      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {g.title}
                    </span>
                    {g.where && (
                      <span
                        style={{ ...captionText, ...monoText, fontWeight: 'var(--weight-regular)' }}
                      >
                        {g.where}
                      </span>
                    )}
                  </span>
                ),
              },
              { v: t(`admin.errors.sources.${g.source}`) },
              { v: f.number(g.count), sort: g.count },
              { v: f.number(g.people), sort: g.people },
              { v: f.dateTime(g.lastSeenAt), sort: g.lastSeenAt },
              {
                v: g.lastRelease ?? '',
                el: <span style={monoText}>{g.lastRelease ?? t('admin.common.none')}</span>,
              },
            ],
          }))}
          onRow={(r) => onOpen(r.id)}
          empty={t(`admin.errors.empty.${status}`)}
        />
      )}
      {!state && hasMore && onMore && (
        <div>
          <Button variant="secondary" loading={Boolean(loadingMore)} onClick={onMore}>
            {t('admin.common.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}
