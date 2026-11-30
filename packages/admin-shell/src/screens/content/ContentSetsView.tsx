// Content › Sets: drafts are reviewed and published in sets. The list by state and kind, and the
// one primary action, "New set". A view: props in, UI out.
import { CONTENT_SET_STATES, type ContentSetState } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { Select } from '../../components/Select.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { Tabs } from '../../components/Tabs.tsx';
import { useFormat } from '../../hooks.ts';
import { SetStateBadge } from '../inbox/SetFacts.tsx';
import { type Kinds, useKindName } from './labels.tsx';
import type { SetRow } from './types.ts';

/** Which sets the list shows: every state, or one. */
export type SetFilter = ContentSetState | 'all';

export interface ContentSetsViewProps {
  sets: readonly SetRow[];
  kinds: Kinds;
  show: SetFilter;
  onShow: (show: SetFilter) => void;
  /** The kind shown; empty shows every kind. */
  kind: string;
  onKind: (kind: string) => void;
  onOpen: (setId: string) => void;
  /** Opens the sheet for a new set. */
  onNew: () => void;
  hasMore?: boolean | undefined;
  loadingMore?: boolean | undefined;
  onMore?: (() => void) | undefined;
  /** Loading or error, shown under the filters instead of the list. */
  state?: ReactNode;
  /** What the last write said, and the dialogs it asks in. */
  notice?: ReactNode;
  overlay?: ReactNode;
}

export function ContentSetsView({
  sets,
  kinds,
  show,
  onShow,
  kind,
  onKind,
  onOpen,
  onNew,
  hasMore,
  loadingMore,
  onMore,
  state,
  notice,
  overlay,
}: ContentSetsViewProps) {
  const t = useT();
  const f = useFormat();
  const kindName = useKindName(kinds);
  return (
    <Page
      audit={false}
      title={t('admin.rail.contentSets')}
      sub={t('admin.content.sets.sub')}
      actionBar={
        <ActionBar
          primary={
            <Button icon="plus" onClick={onNew}>
              {t('admin.content.newSet.action')}
            </Button>
          }
        />
      }
    >
      {notice}
      <Tabs
        label={t('admin.content.sets.byState')}
        tabs={[
          ['all', t('admin.content.sets.all')] as const,
          ...CONTENT_SET_STATES.map((s) => [s, t(`admin.inbox.set.state.${s}`)] as const),
        ]}
        value={show}
        onChange={onShow}
      />
      <div>
        <Select
          label={t('admin.content.field.kind')}
          value={kind}
          onChange={onKind}
          style={{ maxWidth: 'calc(var(--width-page) * 0.4)' }}
          options={[
            { value: '', label: t('admin.content.items.kindAll') },
            ...Object.keys(kinds).map((k) => ({ value: k, label: kindName(k) })),
          ]}
        />
      </div>
      {state ?? (
        <DataList
          label={t('admin.content.sets.listLabel')}
          cols={[
            { k: t('admin.content.field.set'), w: 'minmax(0,2.4fr)' },
            { k: t('admin.content.field.kind') },
            { k: t('admin.content.field.language') },
            { k: t('admin.content.field.state') },
            { k: t('admin.content.field.versions'), end: true, w: 'minmax(0,0.8fr)' },
            { k: t('admin.content.field.created'), w: 'minmax(0,1.4fr)' },
          ]}
          rows={sets.map((set) => ({
            id: set.id,
            cells: [
              {
                v: set.title,
                el: (
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span
                      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {set.title}
                    </span>
                    <span
                      style={{ ...captionText, ...monoText, fontWeight: 'var(--weight-regular)' }}
                    >
                      {set.displayId}
                    </span>
                  </span>
                ),
              },
              { v: kindName(set.kind) },
              {
                v: set.locale ? f.language(set.locale) : t('admin.content.sets.anyLanguage'),
              },
              { v: set.state, el: <SetStateBadge state={set.state} /> },
              { v: f.number(set.versionCount), sort: set.versionCount },
              { v: f.dateTime(set.createdAt), sort: set.createdAt },
            ],
          }))}
          onRow={(r) => onOpen(r.id)}
          empty={
            show !== 'all' || kind
              ? t('admin.content.sets.emptyFiltered')
              : t('admin.content.sets.empty')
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
      {overlay}
    </Page>
  );
}
