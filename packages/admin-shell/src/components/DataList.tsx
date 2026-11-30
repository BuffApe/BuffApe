// biome-ignore-all lint/a11y/useSemanticElements: DataList lays rows out with CSS grid; ARIA table roles carry the semantics
// biome-ignore-all lint/a11y/useFocusableInteractive: only rows that open a record take focus
// biome-ignore-all lint/a11y/noNoninteractiveTabindex: a table that scrolls takes focus, so the keyboard can scroll it
// DataList: records as a sortable list. Lists, not spreadsheets: nothing is edited inline.
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Cards, rowOpening, type Sort, SortSelect } from './DataListCards.tsx';
import { Icon } from './Icon.tsx';
import { bodyText, captionText, panelSurface } from './styles.ts';

/** Container width in px below which a DataList stacks (480). */
export const STACK_BELOW = 480;

/** The narrowest a column gets when the table scrolls instead. */
const SCROLL_COLUMN = '9rem';

export interface DataColumn {
  /** The column's heading. */
  k: string;
  /** A CSS grid track, e.g. `minmax(0,2fr)` or `120px`. */
  w?: string;
  /** Align to the end (numbers). */
  end?: boolean;
}

export interface DataCell {
  /** The text shown, also used to sort. */
  v?: string | number;
  /** Rich content shown instead of `v`. */
  el?: ReactNode;
  /** A sort key when `v` doesn't sort well (dates). */
  sort?: string | number;
}

export interface DataRow {
  id: string;
  cells: readonly (DataCell | null)[];
}

export interface DataListProps {
  cols: readonly DataColumn[];
  rows: readonly DataRow[];
  /** A row opens its record. */
  onRow?: (row: DataRow) => void;
  selected?: string;
  dense?: boolean;
  /** What to show when there are no rows: say so plainly. */
  empty?: ReactNode;
  label?: string;
  /**
   * Below `STACK_BELOW` of its own width: `stack` (the default) makes each row a card (the first
   * cell as its title, one labelled line per other column, `end` columns keeping their emphasis,
   * sorting as a select above); `scroll` keeps the table, scrolling inside its panel.
   */
  narrow?: 'stack' | 'scroll';
}

/** The list's own width, measured as it changes (0 until it is known: a table is drawn then). */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return { ref, width };
}

/** The track a column takes when the table scrolls: a fixed one stays, the rest keep a minimum. */
const scrollTrack = (c: DataColumn) =>
  c.w && !c.w.includes('fr') && !c.w.includes('minmax') ? c.w : `minmax(${SCROLL_COLUMN},1fr)`;

/** Records as a sortable list with named columns. A row opens its record. */
export function DataList({
  cols,
  rows,
  onRow,
  selected,
  dense = false,
  empty,
  label,
  narrow = 'stack',
}: DataListProps) {
  const [sort, setSort] = useState<Sort>(null);
  const { ref, width } = useWidth();
  const small = width > 0 && width < STACK_BELOW;
  const stacked = small && narrow === 'stack';
  const scrolls = small && narrow === 'scroll';
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const [i, d] = sort;
    const key = (r: DataRow) => {
      const c = r.cells[i];
      return c ? String(c.sort ?? c.v ?? '') : '';
    };
    return [...rows].sort((a, b) => key(a).localeCompare(key(b), undefined, { numeric: true }) * d);
  }, [rows, sort]);
  const tpl = cols.map((c) => (scrolls ? scrollTrack(c) : (c.w ?? 'minmax(0,1fr)'))).join(' ');
  const pad = dense ? 'var(--space-2) var(--space-4)' : 'var(--space-3) var(--space-4)';
  const n = cols.length;
  return (
    <div ref={ref} style={{ minWidth: 0 }}>
      {stacked && <SortSelect cols={cols} sort={sort} onSort={setSort} />}
      <div
        role="table"
        aria-label={label}
        tabIndex={scrolls ? 0 : undefined}
        style={{ ...panelSurface, overflowX: scrolls ? 'auto' : 'hidden', overflowY: 'hidden' }}
      >
        {stacked ? (
          <Cards
            cols={cols}
            rows={sorted}
            onRow={onRow}
            selected={selected}
            dense={dense}
            empty={empty}
          />
        ) : (
          <div
            style={
              scrolls
                ? {
                    // Every row is its own grid: they line up because they share one width.
                    minWidth: `calc(${n} * ${SCROLL_COLUMN} + ${n - 1} * var(--space-3) + 2 * var(--space-4))`,
                  }
                : undefined
            }
          >
            <div
              role="row"
              style={{
                display: 'grid',
                gridTemplateColumns: tpl,
                gap: 'var(--space-3)',
                paddingBlock: 0,
                paddingInline: 'var(--space-4)',
                background: 'var(--surface-sunken)',
                borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
              }}
            >
              {cols.map((c, i) => {
                const on = sort?.[0] === i;
                return (
                  <div
                    key={c.k}
                    role="columnheader"
                    aria-sort={on ? (sort?.[1] === 1 ? 'ascending' : 'descending') : undefined}
                    style={{
                      display: 'flex',
                      justifyContent: c.end ? 'flex-end' : 'flex-start',
                      minWidth: 0,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSort((s) => (s && s[0] === i ? [i, s[1] === 1 ? -1 : 1] : [i, 1]))
                      }
                      style={{
                        ...captionText,
                        border: 0,
                        background: 'transparent',
                        paddingBlock: 'var(--space-2)',
                        // Meet adjacent targets halfway across the gap; keep text on the column edge.
                        paddingInline: 'calc(var(--space-3) / 2)',
                        marginInline: 'calc(var(--space-3) / -2)',
                        minBlockSize: 'var(--control-lg)',
                        minInlineSize: 'var(--control-lg)',
                        inlineSize: 'calc(100% + var(--space-3))',
                        maxInlineSize: 'calc(100% + var(--space-3))',
                        boxSizing: 'border-box',
                        overflowWrap: 'anywhere',
                        whiteSpace: 'normal',
                        cursor: 'pointer',
                        textAlign: c.end ? 'end' : 'start',
                        textTransform: 'uppercase',
                        letterSpacing: 'var(--tracking-caps)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: c.end ? 'flex-end' : 'flex-start',
                        gap: 'var(--space-1)',
                      }}
                    >
                      {c.k}
                      {on && (
                        <Icon
                          name={sort?.[1] === 1 ? 'chevron-up' : 'chevron-down'}
                          size="var(--icon-sm)"
                        />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
            {sorted.length === 0 && empty !== undefined && (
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
            {sorted.map((r, ri) => (
              <div
                key={r.id}
                role="row"
                aria-selected={selected !== undefined ? selected === r.id : undefined}
                {...rowOpening(onRow, r)}
                style={{
                  display: 'grid',
                  gridTemplateColumns: tpl,
                  gap: 'var(--space-3)',
                  alignItems: 'center',
                  padding: pad,
                  borderBlockStart: ri
                    ? 'var(--border-width-hairline) solid var(--border-hairline)'
                    : 0,
                  background: selected === r.id ? 'var(--surface-selected)' : 'transparent',
                  cursor: onRow ? 'pointer' : 'default',
                }}
              >
                {r.cells.map((c, i) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: cells are keyed by their fixed column
                    key={i}
                    role="cell"
                    style={{
                      ...bodyText,
                      minWidth: 0,
                      textAlign: cols[i]?.end ? 'end' : 'start',
                      fontVariantNumeric: 'tabular-nums',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: c?.el ? undefined : 'nowrap',
                      fontWeight: i === 0 ? 'var(--weight-semibold)' : 'var(--weight-regular)',
                      color: i === 0 ? 'var(--text-strong)' : 'var(--text-body)',
                    }}
                  >
                    {c && (c.el ?? c.v)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
