// Content › Items: every item in every language, filtered by kind, language and key. A language
// variant whose source has published something newer is marked outdated. A view: props in, UI out.
import type { ContentItemRow } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { Select } from '../../components/Select.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { SearchForm } from '../people/SearchForm.tsx';
import { type Kinds, OutdatedBadge, useItemCells, useKindName } from './labels.tsx';

export interface ContentItemsViewProps {
  items: readonly ContentItemRow[];
  kinds: Kinds;
  /** The languages to filter by: the product's. */
  locales: readonly string[];
  /** The filters now: a kind and a language (empty: all), and what keys are searched for. */
  kind: string;
  locale: string;
  query: string;
  onKind: (kind: string) => void;
  onLocale: (locale: string) => void;
  onSearch: (q: string) => void;
  onOpen: (itemId: string) => void;
  hasMore?: boolean | undefined;
  loadingMore?: boolean | undefined;
  onMore?: (() => void) | undefined;
  /** Loading or error, shown under the filters instead of the list. */
  state?: ReactNode;
}

export function ContentItemsView({
  items,
  kinds,
  locales,
  kind,
  locale,
  query,
  onKind,
  onLocale,
  onSearch,
  onOpen,
  hasMore,
  loadingMore,
  onMore,
  state,
}: ContentItemsViewProps) {
  const t = useT();
  const f = useFormat();
  const kindName = useKindName(kinds);
  const cells = useItemCells();
  const filtered = Boolean(kind || locale || query);
  return (
    <Page audit={false} title={t('admin.rail.contentItems')} sub={t('admin.content.items.sub')}>
      <SearchForm
        key={query}
        label={t('admin.content.items.searchLabel')}
        field={t('admin.content.items.searchField')}
        value={query}
        onSearch={onSearch}
      >
        <Select
          label={t('admin.content.field.kind')}
          value={kind}
          onChange={onKind}
          options={[
            { value: '', label: t('admin.content.items.kindAll') },
            ...Object.keys(kinds).map((k) => ({ value: k, label: kindName(k) })),
          ]}
        />
        <Select
          label={t('admin.content.field.language')}
          value={locale}
          onChange={onLocale}
          options={[
            { value: '', label: t('admin.content.items.languageAll') },
            ...locales.map((l) => ({ value: l, label: f.language(l) })),
          ]}
        />
      </SearchForm>
      {state ?? (
        <DataList
          label={t('admin.content.items.listLabel')}
          cols={[
            { k: t('admin.content.field.key'), w: 'minmax(0,2fr)' },
            { k: t('admin.content.field.kind') },
            { k: t('admin.content.field.language') },
            { k: t('admin.content.field.live') },
            { k: t('admin.content.field.draft') },
          ]}
          rows={items.map((item) => ({
            id: item.id,
            cells: [
              {
                v: item.key,
                el: (
                  <span style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                    <span
                      style={{
                        ...monoText,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.key}
                    </span>
                    {item.outdated && <OutdatedBadge />}
                  </span>
                ),
              },
              { v: kindName(item.kind) },
              {
                v: f.language(item.locale),
                el: (
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span>{f.language(item.locale)}</span>
                    {item.sourceItemId && (
                      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
                        {t('admin.content.items.translation')}
                      </span>
                    )}
                  </span>
                ),
              },
              cells.live(item),
              cells.draft(item),
            ],
          }))}
          onRow={(r) => onOpen(r.id)}
          empty={filtered ? t('admin.content.items.emptyFiltered') : t('admin.content.items.empty')}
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
