// An item in each of its languages: the source first, then its variants, each with what is live,
// whether it has a draft, and whether it is outdated. A row opens that language. A view.
import type { ContentItemRow } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { DataList } from '../../components/DataList.tsx';
import { captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { OutdatedBadge, useItemCells } from './labels.tsx';

export interface ItemLanguagesProps {
  languages: readonly ContentItemRow[];
  /** The item the page shows: its row is marked. */
  current: string;
  onOpen: (itemId: string) => void;
}

export function ItemLanguages({ languages, current, onOpen }: ItemLanguagesProps) {
  const t = useT();
  const f = useFormat();
  const cells = useItemCells();
  const sources = languages.filter((l) => !l.sourceItemId);
  const variants = languages.filter((l) => l.sourceItemId);
  return (
    <DataList
      label={t('admin.content.item.languages')}
      selected={current}
      cols={[
        { k: t('admin.content.field.language'), w: 'minmax(0,2fr)' },
        { k: t('admin.content.field.live') },
        { k: t('admin.content.field.draft') },
      ]}
      rows={[...sources, ...variants].map((l) => ({
        id: l.id,
        cells: [
          {
            v: f.language(l.locale),
            el: (
              <span style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                {f.language(l.locale)}
                {!l.sourceItemId && (
                  <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
                    {t('admin.content.item.source')}
                  </span>
                )}
                {l.outdated && <OutdatedBadge />}
              </span>
            ),
          },
          cells.live(l),
          cells.draft(l),
        ],
      }))}
      onRow={(r) => r.id !== current && onOpen(r.id)}
    />
  );
}
