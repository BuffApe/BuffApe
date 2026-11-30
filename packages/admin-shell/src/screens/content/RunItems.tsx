// A run's items: each one's result, tries, code checks, why its tries failed, and cost; an item
// sent back from review names the run that regenerated it. A row opens the item. A view.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { type DataCell, DataList } from '../../components/DataList.tsx';
import { monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { RunItem } from './generation-types.ts';
import { CheckBadges, QaResultBadge, TryReasons } from './RunLabels.tsx';

export interface RunItemsProps {
  items: readonly RunItem[];
  onOpenItem: (itemId: string) => void;
}

export function RunItems({ items, onOpenItem }: RunItemsProps) {
  const t = useT();
  const f = useFormat();
  return (
    <DataList
      label={t('admin.generation.run.itemsLabel')}
      cols={[
        { k: t('admin.content.field.key'), w: 'minmax(0,1fr)' },
        { k: t('admin.generation.field.result'), w: 'minmax(0,1.8fr)' },
        { k: t('admin.generation.field.tries'), end: true, w: 'minmax(0,0.6fr)' },
        { k: t('admin.generation.field.checks'), w: 'minmax(0,1.3fr)' },
        { k: t('admin.generation.field.reasons'), w: 'minmax(0,2.1fr)' },
        { k: t('admin.generation.field.cost'), end: true, w: 'minmax(0,0.9fr)' },
      ]}
      rows={items.map(({ itemId, key, qa, movedTo }) => ({
        id: itemId,
        cells: [
          {
            v: key,
            el: (
              <span translate="no" style={{ ...monoText, overflowWrap: 'anywhere' }}>
                {key}
              </span>
            ),
          },
          ...(movedTo ? movedCells(movedTo) : qaCells(qa)),
          { v: f.spend(qa.costMicro), sort: qa.costMicro },
        ],
      }))}
      onRow={(r) => onOpenItem(r.id)}
      empty={t('admin.generation.run.noItems')}
    />
  );

  /** An item another run regenerated after it was sent back: that run has its checks and tries. */
  function movedCells(movedTo: string): DataCell[] {
    const sentBack = t('admin.generation.result.sentBack');
    const movedText = t('admin.generation.run.movedTo', { id: movedTo });
    return [
      {
        v: sentBack,
        el: (
          <Badge tone="neutral" icon="undo-2">
            {sentBack}
          </Badge>
        ),
      },
      {},
      {},
      // As rich content, so it wraps rather than cut off.
      { v: movedText, el: <span>{movedText}</span> },
    ];
  }

  function qaCells(qa: RunItem['qa']): DataCell[] {
    return [
      { v: qa.result, el: <QaResultBadge result={qa.result} /> },
      { v: f.number(qa.attempts), sort: qa.attempts },
      { v: qa.checks.length, el: <CheckBadges checks={qa.checks} /> },
      {
        v: qa.reasons.length,
        el: qa.note ? (
          t('admin.generation.qa.regenerating', { note: qa.note })
        ) : qa.reasons.length > 0 ? (
          <TryReasons reasons={qa.reasons} />
        ) : (
          t('admin.common.none')
        ),
      },
    ];
  }
}
