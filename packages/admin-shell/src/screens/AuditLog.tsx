// Admin › Audit log: operator writes, agent actions and named sensitive reads, newest first.
import type { ActorKind } from '@buffcore/contracts';
import { listAudit } from '@buffcore/contracts/audit';
import { useT } from '@buffcore/i18n/react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { useAdmin } from '../admin-context.ts';
import { Badge } from '../components/Badge.tsx';
import { Button } from '../components/Button.tsx';
import { DataList } from '../components/DataList.tsx';
import { Page } from '../components/Page.tsx';
import { Select } from '../components/Select.tsx';
import { ErrorState, Loading } from '../components/states.tsx';
import { captionText, monoText } from '../components/styles.ts';
import { TextField } from '../components/TextField.tsx';
import { useFormat, usePagedRoute } from '../hooks.ts';
import { AuditActor, type AuditLogRow } from './audit/AuditActor.tsx';
import { useAuditRows } from './audit/useAuditRows.ts';

export interface AuditFilters {
  actorKind?: ActorKind;
  action?: string;
  objectType?: string;
  objectId?: string;
}

const RESULT_TONE = { ok: 'success', denied: 'attention', error: 'error' } as const;

/**
 * The kinds the filter offers: the kernel's five and the two `devices` adds, in the order the
 * screen has always listed them. A fixed list until the console reads the kinds packages add
 * (identity's `actorKinds`), which waits for a prototype.
 */
const KINDS: readonly ActorKind[] = [
  'member',
  'profile',
  'device',
  'operator',
  'agent',
  'client',
  'system',
];

function FilterBar({
  value,
  onApply,
}: {
  value: AuditFilters;
  onApply: (f: AuditFilters) => void;
}) {
  const t = useT();
  const [kind, setKind] = useState<string>(value.actorKind ?? '');
  const [action, setAction] = useState(value.action ?? '');
  const [objectType, setObjectType] = useState(value.objectType ?? '');
  const [objectId, setObjectId] = useState(value.objectId ?? '');
  const apply = (e: FormEvent) => {
    e.preventDefault();
    onApply({
      ...(kind ? { actorKind: kind as ActorKind } : {}),
      ...(action.trim() ? { action: action.trim() } : {}),
      ...(objectType.trim() ? { objectType: objectType.trim() } : {}),
      ...(objectId.trim() ? { objectId: objectId.trim() } : {}),
    });
  };
  const clear = () => {
    setKind('');
    setAction('');
    setObjectType('');
    setObjectId('');
    onApply({});
  };
  return (
    <form
      onSubmit={apply}
      aria-label={t('admin.audit.filters')}
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))',
        gap: 'var(--space-3)',
        alignItems: 'end',
      }}
    >
      <Select
        label={t('admin.audit.cols.actor')}
        value={kind}
        onChange={setKind}
        options={[
          { value: '', label: t('admin.audit.anyActor') },
          ...KINDS.map((k) => ({ value: k, label: t(`admin.actorKinds.${k}`) })),
        ]}
      />
      <TextField
        label={t('admin.audit.cols.action')}
        value={action}
        onChange={setAction}
        placeholder={t('admin.audit.actionExample', { example: 'POST /v1/admin/operators' })}
        mono
      />
      <TextField
        label={t('admin.audit.objectType')}
        value={objectType}
        onChange={setObjectType}
        mono
      />
      <TextField label={t('admin.audit.objectId')} value={objectId} onChange={setObjectId} mono />
      <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
        <Button type="submit" variant="secondary" icon="filter">
          {t('admin.common.apply')}
        </Button>
        <Button variant="ghost" onClick={clear}>
          {t('admin.common.clear')}
        </Button>
      </div>
    </form>
  );
}

export interface AuditLogViewProps {
  /** An approved call's row may carry who asked and who approved, by name (E5). */
  rows: readonly AuditLogRow[];
  filters: AuditFilters;
  onFilters: (filters: AuditFilters) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or error, shown under the filters instead of the list. */
  state?: ReactNode;
}

export function AuditLogView({
  rows,
  filters,
  onFilters,
  hasMore,
  loadingMore,
  onMore,
  state,
}: AuditLogViewProps) {
  const t = useT();
  const f = useFormat();
  const filtered = Object.keys(filters).length > 0;
  return (
    <>
      <FilterBar value={filters} onApply={onFilters} />
      {state ?? (
        <DataList
          label={t('admin.audit.listLabel')}
          dense
          cols={[
            { k: t('admin.audit.cols.when'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.audit.cols.actor'), w: 'minmax(0,1.6fr)' },
            { k: t('admin.audit.cols.action'), w: 'minmax(0,1.6fr)' },
            { k: t('admin.audit.cols.object'), w: 'minmax(0,1.5fr)' },
            { k: t('admin.audit.cols.screen') },
            { k: t('admin.audit.cols.result'), w: 'minmax(0,0.8fr)' },
          ]}
          rows={rows.map((r) => ({
            id: r.id,
            cells: [
              { v: f.dateTime(r.at), sort: r.at },
              {
                v: `${r.actorKind} ${r.actorId}`,
                el: <AuditActor row={r} />,
              },
              { v: r.action, el: <span style={monoText}>{r.action}</span> },
              {
                v: `${r.objectType ?? ''} ${r.objectId ?? ''}`,
                el: r.objectType ? (
                  <span
                    style={{
                      ...monoText,
                      display: 'block',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={r.objectId ?? undefined}
                  >
                    {r.objectType} · {r.objectId}
                  </span>
                ) : (
                  <span style={captionText}>{t('admin.common.none')}</span>
                ),
              },
              {
                v: r.screen ?? '',
                el: r.screen ? (
                  <span style={monoText}>{r.screen}</span>
                ) : (
                  <span style={captionText}>{t('admin.common.none')}</span>
                ),
              },
              {
                v: r.result,
                el: (
                  <Badge tone={RESULT_TONE[r.result]}>{t(`admin.audit.results.${r.result}`)}</Badge>
                ),
              },
            ],
          }))}
          empty={filtered ? t('admin.audit.emptyFiltered') : t('admin.audit.empty')}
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

export function AuditLogScreen() {
  const t = useT();
  const { api } = useAdmin();
  const [filters, setFilters] = useState<AuditFilters>({});
  const audit = usePagedRoute(api, listAudit, { limit: 50, ...filters });
  const rows = useAuditRows(audit.items);
  return (
    <Page sub={t('admin.audit.sub')}>
      <AuditLogView
        rows={rows}
        filters={filters}
        onFilters={setFilters}
        hasMore={audit.hasMore}
        loadingMore={audit.loadingMore}
        onMore={audit.more}
        state={
          audit.isPending ? (
            <Loading />
          ) : audit.error ? (
            <ErrorState error={audit.error} onRetry={audit.refetch} />
          ) : undefined
        }
      />
    </Page>
  );
}
