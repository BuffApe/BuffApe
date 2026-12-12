// A kind's records (P1 "Docs: the list"): title, path, status and when each changed last, with
// search and a status filter. A view: props in, UI out (`ListScreen` wires it).
import { Button, DataList, Page, Select, TextField } from '@buffcore/admin-shell';
import type { ContentRecord } from '@buffcore/contracts/content';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { captionText, Data, monoText, StatusBadge } from '../parts.tsx';

export interface ListFilters {
  search: string;
  status: string;
  kind: string;
}

export interface ListViewProps {
  records: readonly ContentRecord[];
  /** The record kinds; a kind filter shows when there is more than one. */
  kinds: readonly string[];
  filters: ListFilters;
  onFilters: (next: ListFilters) => void;
  onOpen: (itemId: string) => void;
  onNew: () => void;
  /** Loading or an error, instead of the list. */
  state?: ReactNode;
  more?: ReactNode;
  /** A notice above the filters (the starter drafts', once). */
  notice?: ReactNode;
}

/** The records a person's search and status filter leave. */
export function filtered(records: readonly ContentRecord[], filters: ListFilters) {
  const words = filters.search.trim().toLocaleLowerCase();
  return records.filter(
    (r) =>
      (!filters.status || r.status === filters.status) &&
      (!words || `${r.title} ${r.path}`.toLocaleLowerCase().includes(words)),
  );
}

export function ListView(props: ListViewProps) {
  const { filters, onFilters } = props;
  const t = useT();
  const { locale } = useLocale();
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const moment = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const set = (patch: Partial<ListFilters>) => onFilters({ ...filters, ...patch });
  const statuses = ['draft', 'scheduled', 'published', 'unpublished'];
  return (
    <Page
      audit={false}
      title={t('publish.admin.list.title')}
      sub={t('publish.admin.list.sub')}
      actions={
        <Button icon="plus" onClick={props.onNew}>
          {t('publish.admin.list.new')}
        </Button>
      }
    >
      {props.notice}
      <div
        style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', alignItems: 'flex-end' }}
      >
        <div style={{ flex: '1 1 16rem', maxWidth: '28rem' }}>
          <TextField
            label={t('publish.admin.list.search')}
            placeholder={t('publish.admin.list.searchHint')}
            type="search"
            value={filters.search}
            onChange={(search) => set({ search })}
          />
        </div>
        <Select
          label={t('publish.admin.status.label')}
          value={filters.status}
          onChange={(status) => set({ status })}
          options={[
            { value: '', label: t('publish.admin.status.all') },
            ...statuses.map((s) => ({ value: s, label: t(`publish.admin.status.${s}`) })),
          ]}
        />
        {props.kinds.length > 1 && (
          <Select
            label={t('publish.admin.list.kind')}
            value={filters.kind}
            onChange={(kind) => set({ kind })}
            options={[
              { value: '', label: t('publish.admin.list.kindAll') },
              ...props.kinds.map((k) => ({ value: k, label: k })),
            ]}
          />
        )}
      </div>
      {props.state ?? (
        <DataList
          label={t('publish.admin.list.title')}
          empty={t('publish.admin.list.empty')}
          cols={[
            { k: t('publish.admin.col.title'), w: 'minmax(0,2fr)' },
            { k: t('publish.admin.col.path'), w: 'minmax(0,2fr)' },
            { k: t('publish.admin.col.status'), w: 'minmax(0,1.4fr)' },
            { k: t('publish.admin.col.updated'), w: 'minmax(0,1.4fr)' },
          ]}
          rows={filtered(props.records, filters).map((d) => ({
            id: d.itemId,
            cells: [
              { v: d.title, el: <Data>{d.title}</Data> },
              {
                v: d.path,
                el: <Data style={{ ...monoText, overflowWrap: 'anywhere' }}>{d.path}</Data>,
              },
              {
                v: d.status,
                el: (
                  <span style={{ display: 'grid', gap: 'var(--space-1)', justifyItems: 'start' }}>
                    <StatusBadge status={d.status} />
                    {d.status === 'published' && d.draftVersionId && (
                      <span style={captionText}>{t('publish.admin.status.changed')}</span>
                    )}
                    {d.publishAt && (
                      <span style={captionText}>
                        {t('publish.admin.status.at', {
                          at: moment.format(new Date(d.publishAt)),
                        })}
                      </span>
                    )}
                  </span>
                ),
              },
              { v: d.updatedAt, el: <span>{day.format(new Date(d.updatedAt))}</span> },
            ],
          }))}
          onRow={(row) => props.onOpen(row.id)}
        />
      )}
      {props.more}
    </Page>
  );
}
