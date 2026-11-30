// The board: milestones as swim lanes, the stages as columns. Incoming holds what errors, feedback
// and reports became; a Hotfix lane appears when production hurts.
import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import { useStudioLook } from '../../../components/look.ts';
import { Meter } from '../../../components/Meter.tsx';
import { monoText } from '../../../components/styles.ts';
import { D, hairline, Row, small, strong } from './parts.tsx';
import { Card } from './SwimlaneCard.tsx';
import { type BoardLane, type Card as CardData, COLS, type WorkCallbacks } from './types.ts';

// As the design draws it: five even columns that share the room, the board scrolling sideways only
// below 600 px. A phone lists each lane's cards in one column, each card showing its own stage.
const COLUMNS = `repeat(${COLS.length}, minmax(0, 1fr))`;
const BOARD_MIN = '37.5rem';

function LaneHead({
  lane,
  done,
  total,
  closed,
}: {
  lane: BoardLane;
  done: number;
  total: number;
  closed?: boolean;
}) {
  const t = useT();
  const milestone = lane.id !== 'in' && lane.id !== 'hotfix';
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Row>
        <Icon name={closed ? 'chevron-right' : 'chevron-down'} size="var(--icon-sm)" />
        <h3 style={{ ...strong, margin: 0, fontSize: 'var(--font-size-body-sm)' }}>
          {lane.label ? <D>{lane.label}</D> : t(`studio.later.lane.${lane.id}`)}
        </h3>
        {!milestone && <span style={small}>{t(`studio.later.lane.${lane.id}.sub`)}</span>}
      </Row>
      <Row>
        {milestone && (
          <span style={{ width: '6rem' }}>
            <Meter
              value={done}
              max={Math.max(1, total)}
              label={t('studio.later.lane.progress', { done, total })}
            />
          </span>
        )}
        <span style={small}>{milestone ? `${done}/${total}` : total}</span>
      </Row>
    </Row>
  );
}

function Columns({
  cards,
  onMerge,
  onAction,
  onSelect,
}: ({ cards: readonly CardData[] } & WorkCallbacks) & { onAction?: (action: string) => void }) {
  if (useStudioLook()?.narrow)
    return (
      <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
        {COLS.flatMap((col) => cards.filter((c) => c.col === col)).map((c) => (
          <Card onAction={onAction} key={c.id} c={c} onMerge={onMerge} onSelect={onSelect} />
        ))}
      </div>
    );
  return (
    <div style={{ display: 'grid', gridTemplateColumns: COLUMNS, gap: 'var(--space-2)' }}>
      {COLS.map((col) => (
        <div
          key={col}
          style={{ display: 'grid', gap: 'var(--space-2)', alignContent: 'start', minWidth: 0 }}
        >
          {cards
            .filter((c) => c.col === col)
            .map((c) => (
              <Card onAction={onAction} key={c.id} c={c} onMerge={onMerge} onSelect={onSelect} />
            ))}
        </div>
      ))}
    </div>
  );
}

function LaneView({
  lane,
  cards,
  first,
  onMerge,
  onAction,
  onSelect,
}: ({ lane: BoardLane; cards: readonly CardData[]; first: boolean } & WorkCallbacks) & {
  onAction?: (action: string) => void;
}) {
  const t = useT();
  const done = cards.filter((c) => c.col === 'done').length;
  const closed = Boolean(lane.done) && cards.length > 0 && done === cards.length;
  return (
    <section
      aria-label={lane.label ?? t(`studio.later.lane.${lane.id}`)}
      style={{
        display: 'grid',
        gap: 'var(--space-2)',
        padding: 'var(--space-3)',
        minWidth: 0,
        borderBlockStart: first ? undefined : hairline,
        background: lane.id === 'hotfix' ? 'var(--error-tint)' : undefined,
      }}
    >
      <LaneHead lane={lane} done={done} total={cards.length} closed={closed} />
      {closed ? null : cards.length ? (
        <Columns onAction={onAction} cards={cards} onMerge={onMerge} onSelect={onSelect} />
      ) : (
        <p style={{ ...small, margin: 0 }}>{t('studio.later.lane.empty')}</p>
      )}
    </section>
  );
}

/** Each stage and its count. A long stage name wraps; its count always shows. */
function ColumnHeads({ cards }: { cards: readonly CardData[] }) {
  const t = useT();
  const narrow = useStudioLook()?.narrow;
  return (
    <div
      aria-hidden="true"
      style={{
        ...(narrow
          ? { display: 'flex', flexWrap: 'wrap', columnGap: 'var(--space-4)' }
          : { display: 'grid', gridTemplateColumns: COLUMNS }),
        gap: 'var(--space-2)',
        padding: 'var(--space-3)',
        borderBlockEnd: hairline,
      }}
    >
      {COLS.map((col) => (
        <span
          key={col}
          style={{
            ...monoText,
            color: 'var(--text-muted)',
            textTransform: 'uppercase',
            letterSpacing: 'var(--tracking-caps)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            gap: 'var(--space-2)',
            minWidth: 0,
            paddingInline: 'var(--space-1)',
          }}
        >
          <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {t(`studio.later.col.${col}`)}
          </span>
          <span style={{ flex: 'none' }}>{cards.filter((c) => c.col === col).length}</span>
        </span>
      ))}
    </div>
  );
}

export function Board({
  lanes,
  cards,
  onMerge,
  onAction,
  onSelect,
}: ({
  lanes: readonly BoardLane[];
  cards: readonly CardData[];
} & WorkCallbacks) & { onAction?: (action: string) => void }) {
  const t = useT();
  const narrow = useStudioLook()?.narrow;
  return (
    <section
      aria-label={t('studio.later.board')}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a board that scrolls sideways takes focus, so the keyboard can scroll it
      tabIndex={0}
      style={{
        overflowX: 'auto',
        minWidth: 0,
        border: hairline,
        borderRadius: 'var(--radius-panel)',
        background: 'var(--surface-panel)',
      }}
    >
      <div style={{ display: 'grid', minWidth: narrow ? 0 : BOARD_MIN }}>
        <ColumnHeads cards={cards} />
        {lanes.map((lane, i) => (
          <LaneView
            onAction={onAction}
            key={lane.id}
            first={i === 0}
            lane={lane}
            cards={cards.filter((c) => c.lane === lane.id)}
            onMerge={onMerge}
            onSelect={onSelect}
          />
        ))}
      </div>
    </section>
  );
}
