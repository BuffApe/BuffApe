// biome-ignore-all lint/a11y/useSemanticElements: DataList's rows keep the table roles when they stack
// biome-ignore-all lint/a11y/useFocusableInteractive: only rows that open a record take focus
// DataList at a narrow width: each row a card, and the sort offered as a select above.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import type { DataColumn, DataRow } from './DataList.tsx';
import { Select } from './Select.tsx';
import { bodyText, captionText } from './styles.ts';

/** What a row that opens its record does: opens on a click or Enter, takes focus. */
export function rowOpening(onRow: ((row: DataRow) => void) | undefined, row: DataRow) {
  if (!onRow) return {};
  return {
    tabIndex: 0,
    onClick: () => onRow(row),
    onKeyDown: (e: { key: string }) => {
      if (e.key === 'Enter') onRow(row);
    },
  };
}

export type Sort = [number, 1 | -1] | null;

/** Sorting as a select above the cards: the column headers are the labels inside them. */
export function SortSelect({
  cols,
  sort,
  onSort,
}: {
  cols: readonly DataColumn[];
  sort: Sort;
  onSort: (sort: Sort) => void;
}) {
  const t = useT();
  const options = [
    { value: '', label: t('admin.dataList.sortNone') },
    ...cols.flatMap((c, i) => [
      { value: `${i}:1`, label: t('admin.dataList.sortAsc', { column: c.k }) },
      { value: `${i}:-1`, label: t('admin.dataList.sortDesc', { column: c.k }) },
    ]),
  ];
  return (
    <Select
      label={t('admin.dataList.sortBy')}
      size="sm"
      value={sort ? `${sort[0]}:${sort[1]}` : ''}
      options={options}
      onChange={(v) => {
        const [i, d] = v.split(':');
        onSort(v ? [Number(i), d === '-1' ? -1 : 1] : null);
      }}
      style={{ marginBlockEnd: 'var(--space-3)' }}
    />
  );
}

/** The rows as cards: the first cell is the title, then one labelled line per other column. */
export function Cards({
  cols,
  rows,
  onRow,
  selected,
  dense,
  empty,
}: {
  cols: readonly DataColumn[];
  rows: readonly DataRow[];
  onRow: ((row: DataRow) => void) | undefined;
  selected: string | undefined;
  dense: boolean;
  empty: ReactNode;
}) {
  const pad = dense ? 'var(--space-2) var(--space-4)' : 'var(--space-3) var(--space-4)';
  return (
    <>
      {rows.length === 0 && empty !== undefined && (
        <div role="row">
          <div
            role="cell"
            style={{
              ...bodyText,
              color: 'var(--text-muted)',
              padding: 'var(--space-6) var(--space-4)',
              textAlign: 'center',
            }}
          >
            {empty}
          </div>
        </div>
      )}
      {rows.map((r, ri) => (
        <div
          key={r.id}
          role="row"
          aria-selected={selected !== undefined ? selected === r.id : undefined}
          {...rowOpening(onRow, r)}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-1)',
            padding: pad,
            borderBlockStart: ri ? 'var(--border-width-hairline) solid var(--border-hairline)' : 0,
            background: selected === r.id ? 'var(--surface-selected)' : 'transparent',
            cursor: onRow ? 'pointer' : 'default',
          }}
        >
          {r.cells.map((c, i) => {
            const shown = c && (c.el ?? c.v);
            if (!shown && shown !== 0) return null;
            if (i === 0) {
              return (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: cells are keyed by their fixed column
                  key={i}
                  role="cell"
                  style={{
                    ...bodyText,
                    minWidth: 0,
                    overflowWrap: 'anywhere',
                    fontWeight: 'var(--weight-semibold)',
                    color: 'var(--text-strong)',
                  }}
                >
                  {shown}
                </div>
              );
            }
            const end = cols[i]?.end === true;
            return (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: cells are keyed by their fixed column
                key={i}
                role="cell"
                style={{
                  ...bodyText,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 'var(--space-3)',
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    ...captionText,
                    flexShrink: 0,
                    maxWidth: '45%',
                    textTransform: 'uppercase',
                    letterSpacing: 'var(--tracking-caps)',
                  }}
                >
                  {cols[i]?.k}
                </span>
                <span
                  style={{
                    minWidth: 0,
                    textAlign: 'end',
                    overflowWrap: 'anywhere',
                    fontVariantNumeric: 'tabular-nums',
                    // A column that ends its row keeps its weight: it is the number to read.
                    fontWeight: end ? 'var(--weight-semibold)' : 'var(--weight-regular)',
                    color: end ? 'var(--text-strong)' : 'var(--text-body)',
                  }}
                >
                  {shown}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
