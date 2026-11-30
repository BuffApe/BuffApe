// Content › Runs (the `generation` feature): every generation run, newest first, with its status,
// items and cost, and the one primary action, "Start a run". A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { Names } from '../inbox/labels.ts';
import type { RunRow } from './generation-types.ts';
import { type Kinds, useKindName } from './labels.tsx';
import { RunStatusBadge } from './RunLabels.tsx';

export interface RunsViewProps {
  runs: readonly RunRow[];
  kinds: Kinds;
  names: Names;
  onOpen: (runId: string) => void;
  /** Opens the sheet for starting a run. */
  onStart: () => void;
  hasMore?: boolean | undefined;
  loadingMore?: boolean | undefined;
  onMore?: (() => void) | undefined;
  /** Loading or error, in place of the list. */
  state?: ReactNode;
  /** What the last write said, and the dialogs it asks in. */
  notice?: ReactNode;
  overlay?: ReactNode;
}

export function RunsView({
  runs,
  kinds,
  names,
  onOpen,
  onStart,
  hasMore,
  loadingMore,
  onMore,
  state,
  notice,
  overlay,
}: RunsViewProps) {
  const t = useT();
  const f = useFormat();
  const kindName = useKindName(kinds);
  return (
    <Page
      audit={false}
      title={t('admin.rail.contentRuns')}
      sub={t('admin.generation.runs.sub')}
      actionBar={
        <ActionBar
          primary={
            <Button icon="sparkles" onClick={onStart}>
              {t('admin.generation.start.action')}
            </Button>
          }
        />
      }
    >
      {notice}
      {state ?? (
        <DataList
          label={t('admin.generation.runs.listLabel')}
          cols={[
            { k: t('admin.generation.field.run'), w: 'minmax(0,2.2fr)' },
            { k: t('admin.content.field.kind') },
            { k: t('admin.generation.field.status') },
            { k: t('admin.generation.field.items'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.generation.field.cost'), end: true },
            { k: t('admin.generation.field.started'), w: 'minmax(0,1.6fr)' },
          ]}
          rows={runs.map((run) => ({
            id: run.id,
            cells: [
              {
                v: run.setTitle,
                el: (
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span
                      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {run.setTitle}
                    </span>
                    <span
                      style={{ ...captionText, ...monoText, fontWeight: 'var(--weight-regular)' }}
                    >
                      {run.displayId}
                    </span>
                  </span>
                ),
              },
              { v: kindName(run.kind) },
              { v: run.status, el: <RunStatusBadge status={run.status} /> },
              {
                v: run.itemCount,
                el: (
                  <span style={{ display: 'flex', flexDirection: 'column' }}>
                    {t('admin.generation.runs.items', { count: run.itemCount })}
                    {run.flaggedCount > 0 && (
                      <span style={{ ...captionText, color: 'var(--attention-ink)' }}>
                        {t('admin.generation.runs.flagged', { count: run.flaggedCount })}
                      </span>
                    )}
                  </span>
                ),
              },
              { v: f.spend(run.costMicro), sort: run.costMicro },
              {
                v: f.dateTime(run.startedAt),
                sort: run.startedAt,
                el: (
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    {f.dateTime(run.startedAt)}
                    <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
                      {names[run.startedBy] ?? run.startedBy}
                    </span>
                  </span>
                ),
              },
            ],
          }))}
          onRow={(r) => onOpen(r.id)}
          empty={t('admin.generation.runs.empty')}
        />
      )}
      {!state && hasMore && onMore && (
        <div>
          <Button variant="secondary" loading={Boolean(loadingMore)} onClick={onMore}>
            {t('admin.common.loadMore')}
          </Button>
        </div>
      )}
      {overlay}
    </Page>
  );
}
