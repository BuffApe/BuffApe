// Work as a board: a column per state, read-only (a change moves when its work does, never by
// dragging), with a swim lane per milestone or journey. A phone shows one column at a time.
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Button } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';
import { type CardProps, Cell, inColumn, moving, quiet } from './BoardCell.tsx';
import { BOARD_COLS, type BoardCol, type WorkChange, type WorkPlan } from './types.ts';
import { RadioChips } from './WorkToolbar.tsx';

/** Where a phone opens: what needs the person first, then what moves. */
const FIRST: readonly BoardCol[] = ['waiting', 'building', 'checking', 'ready', 'planned', 'done'];
const GRID = 'repeat(5, minmax(9rem, 1fr)) minmax(6rem, .6fr)';

type Props = CardProps & {
  plan: WorkPlan;
  changes: readonly WorkChange[];
  narrow: boolean;
};
/** A swim lane: its words (a milestone's or journey's own name is data), its changes, open or folded. */
type Lane = {
  key: string;
  label?: string;
  data?: boolean;
  items: readonly WorkChange[];
  open: boolean;
};

function lanesOf({ plan, changes, ui }: Pick<Props, 'plan' | 'changes' | 'ui'>, t: T): Lane[] {
  const by = ui.lanes ?? 'milestone';
  if (by === 'none') return [{ key: 'all', items: changes, open: true }];
  const names = by === 'milestone' ? plan.milestones : plan.journeys;
  const searching = Boolean(ui.filters.query.trim());
  return [...names.filter(Boolean), ...names.filter((name) => !name)].flatMap((name) => {
    const items = changes.filter((change) => change[by] === name);
    if (!items.length) return [];
    const key = `lane:${by}:${name}`;
    const current = by === 'milestone' && name === plan.currentMilestone;
    const open = ui.open[key] ?? (searching || current || items.some(moving));
    return [
      { key, label: name || t(`studio.work.unassigned.${by}`), data: Boolean(name), items, open },
    ];
  });
}

function LaneHead({ lane, ui, onUi }: Pick<Props, 'ui' | 'onUi'> & { lane: Lane }) {
  const t = useT();
  const count = lane.items.length;
  const done = inColumn(lane.items, 'done').length;
  const summary =
    done === count
      ? t('studio.work.count.done', { count })
      : done
        ? t('studio.work.progress', { done, total: count })
        : t('studio.work.count.changes', { count });
  return (
    <Button
      variant="ghost"
      fullWidth
      icon={lane.open ? 'chevron-down' : 'chevron-right'}
      aria-expanded={lane.open}
      onClick={() => onUi({ ...ui, open: { ...ui.open, [lane.key]: !lane.open } })}
      style={{ justifyContent: 'flex-start', padding: 'var(--space-2) var(--space-3)' }}
    >
      <span
        translate={lane.data ? 'no' : undefined}
        style={{ flex: 1, textAlign: 'start', overflowWrap: 'anywhere' }}
      >
        {lane.label}
      </span>{' '}
      <span style={{ ...captionText, textAlign: 'end' }}>{summary}</span>
    </Button>
  );
}

function PhoneBoard({ lanes, ...props }: Props & { lanes: Lane[] }) {
  const t = useT();
  const { ui, onUi, changes } = props;
  const count = (col: BoardCol) => inColumn(changes, col).length;
  const column = ui.column ?? FIRST.find((col) => count(col) > 0) ?? 'planned';
  return (
    <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
      <RadioChips
        label={t('studio.work.board.column')}
        value={column}
        columns={3}
        options={BOARD_COLS.map((col) => ({
          value: col,
          label: (
            <>
              {t(`studio.work.board.col.${col}`)} <span style={quiet}>{count(col)}</span>
            </>
          ),
        }))}
        onChange={(column) => onUi({ ...ui, column })}
      />
      {lanes.map((lane) => {
        const items = inColumn(lane.items, column);
        if (!items.length) return null;
        return (
          <section key={lane.key} style={{ display: 'grid', gap: 'var(--space-2)' }}>
            {lane.label && (
              <h3
                translate={lane.data ? 'no' : undefined}
                style={{ ...captionText, margin: 0, overflowWrap: 'anywhere' }}
              >
                {lane.label}
              </h3>
            )}
            <Cell col={column} items={items} lane={lane.key} {...props} />
          </section>
        );
      })}
    </div>
  );
}

export function WorkBoard(props: Props) {
  const t = useT();
  const lanes = lanesOf(props, t);
  if (props.narrow) return <PhoneBoard lanes={lanes} {...props} />;
  const row: CSSProperties = { display: 'grid', gridTemplateColumns: GRID, gap: 'var(--space-3)' };
  return (
    <section aria-label={t('studio.work.board')} style={{ overflowX: 'auto', minInlineSize: 0 }}>
      <div aria-hidden="true" style={{ ...row, paddingBlockEnd: 'var(--space-2)' }}>
        {BOARD_COLS.map((col) => {
          const n = inColumn(props.changes, col).length;
          const ink = col === 'waiting' && n ? 'var(--attention-ink)' : 'var(--text-strong)';
          return (
            <span key={col} style={{ ...captionText, color: ink }}>
              {t(`studio.work.board.col.${col}`)} <span style={quiet}>{n}</span>
            </span>
          );
        })}
      </div>
      {lanes.map((lane) => (
        <div
          key={lane.key}
          style={{ borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)' }}
        >
          {lane.label && <LaneHead lane={lane} ui={props.ui} onUi={props.onUi} />}
          {lane.open && (
            <div style={{ ...row, paddingBlock: 'var(--space-2) var(--space-4)' }}>
              {BOARD_COLS.map((col) => (
                <Cell
                  key={col}
                  col={col}
                  items={inColumn(lane.items, col)}
                  lane={lane.key}
                  {...props}
                />
              ))}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
