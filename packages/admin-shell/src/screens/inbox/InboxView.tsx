// The inbox: what needs a person, filtered by status and kind. A view: props in, UI out.
import { INBOX_STATUSES, type InboxRow } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { Select } from '../../components/Select.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { Tabs } from '../../components/Tabs.tsx';
import { useFormat } from '../../hooks.ts';
import { type Names, useAssigneeLabel, useWord } from './labels.ts';
import { StatusBadge } from './StatusBadge.tsx';

export interface InboxViewProps {
  items: readonly InboxRow[];
  status: InboxRow['status'];
  onStatus: (status: InboxRow['status']) => void;
  /** The kind being shown; empty shows every kind. */
  kind: string;
  /** The kinds to choose from. */
  kinds: readonly string[];
  onKind: (kind: string) => void;
  /** The signed-in operator, and everyone's names, to say who an item is assigned to. */
  meId: string;
  names: Names;
  onOpen: (itemId: string) => void;
  hasMore?: boolean | undefined;
  loadingMore?: boolean | undefined;
  onMore?: (() => void) | undefined;
  /** Loading or error, shown under the filters instead of the list. */
  state?: ReactNode;
}

export function InboxView({
  items,
  status,
  onStatus,
  kind,
  kinds,
  onKind,
  meId,
  names,
  onOpen,
  hasMore,
  loadingMore,
  onMore,
  state,
}: InboxViewProps) {
  const t = useT();
  const f = useFormat();
  const word = useWord();
  const assignee = useAssigneeLabel();
  return (
    <Page audit={false} sub={t('admin.inbox.sub')}>
      <Tabs
        label={t('admin.inbox.byStatus')}
        tabs={INBOX_STATUSES.map((s) => [s, t(`admin.inbox.status.${s}`)] as const)}
        value={status}
        onChange={onStatus}
      />
      <div>
        <Select
          label={t('admin.inbox.kind')}
          value={kind}
          onChange={onKind}
          style={{ maxWidth: 'calc(var(--width-page) * 0.4)' }}
          options={[
            { value: '', label: t('admin.inbox.kindAll') },
            ...kinds.map((k) => ({ value: k, label: word('kinds', k) })),
          ]}
        />
      </div>
      {state ?? (
        <DataList
          label={t('admin.inbox.listLabel')}
          cols={[
            { k: t('admin.inbox.cols.subject'), w: 'minmax(0,2.5fr)' },
            { k: t('admin.inbox.cols.kind'), w: 'minmax(0,1fr)' },
            { k: t('admin.inbox.cols.status'), w: 'minmax(0,1fr)' },
            { k: t('admin.inbox.cols.assignee'), w: 'minmax(0,1fr)' },
            { k: t('admin.inbox.cols.created'), w: 'minmax(0,1.3fr)' },
          ]}
          rows={items.map((item) => ({
            id: item.id,
            cells: [
              {
                v: item.subject,
                el: (
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.subject}
                      </span>
                      {item.priority === 'high' && (
                        <Badge tone="error" icon="triangle-alert">
                          {t('admin.inbox.priority.high')}
                        </Badge>
                      )}
                    </span>
                    <span
                      style={{ ...captionText, ...monoText, fontWeight: 'var(--weight-regular)' }}
                    >
                      {item.displayId}
                    </span>
                  </span>
                ),
              },
              { v: word('kinds', item.kind) },
              { v: item.status, el: <StatusBadge status={item.status} /> },
              { v: assignee(item.assigneeId, meId, names) },
              { v: f.dateTime(item.createdAt), sort: item.createdAt },
            ],
          }))}
          onRow={(r) => onOpen(r.id)}
          empty={
            kind
              ? t('admin.inbox.empty.filtered')
              : status === 'open'
                ? t('admin.inbox.empty.open')
                : t('admin.inbox.empty.resolved')
          }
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
