// The board's cards and cells: a change as a small card with one cue, and one lane's changes in
// one column (Planned shows its first few, Done is a count).
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import type { BoardCol, WorkCallbacks, WorkChange, WorkUi } from './types.ts';
import { WorkNext } from './WorkNext.tsx';

const PREVIEW = 4;
const CHECKING: ReadonlySet<string> = new Set(['running', 'failed', 'passed', 'merging', 'host']);
const plainList: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'grid',
  gap: 'var(--space-2)',
  alignContent: 'start',
};
/** A column's cards sit on a quiet band, so the columns read as columns; an empty cell stays bare. */
const band = (filled: boolean): CSSProperties => ({
  display: 'grid',
  gap: 'var(--space-2)',
  alignContent: 'start',
  minInlineSize: 0,
  ...(filled && {
    padding: 'var(--space-2)',
    background: 'var(--surface-sunken)',
    borderRadius: 'var(--radius-panel)',
  }),
});
export const quiet: CSSProperties = { ...captionText, fontWeight: 'var(--weight-regular)' };

/** The column a change sits in, from the state Work already gives it. */
export function columnOf({ state, next }: WorkChange): BoardCol {
  if (state === 'waiting' || state === 'ready' || state === 'done') return state;
  if (state === 'building' || state === 'finished')
    return next && CHECKING.has(next) ? 'checking' : 'building';
  return 'planned';
}
export const moving = (change: WorkChange) => !['planned', 'done'].includes(columnOf(change));
export const inColumn = (items: readonly WorkChange[], col: BoardCol) =>
  items.filter((change) => columnOf(change) === col);

export type CardProps = WorkCallbacks & {
  ui: WorkUi;
  onUi: (ui: WorkUi) => void;
  titles: ReadonlyMap<string, string>;
  selected?: string;
};

function Line({ icon, ink, children }: { icon: IconName; ink?: string; children: ReactNode }) {
  return (
    <span style={{ ...quiet, display: 'flex', gap: 'var(--space-1)', color: ink ?? quiet.color }}>
      <Icon name={icon} size="var(--icon-sm)" style={{ marginBlockStart: '0.15em' }} />
      <span style={{ minInlineSize: 0, overflowWrap: 'anywhere' }}>{children}</span>
    </span>
  );
}

/** A card's one small cue: what it waits on, who is on it, how its checks are going. */
function Cue({ change, titles }: { change: WorkChange; titles: ReadonlyMap<string, string> }) {
  const t = useT();
  const col = columnOf(change);
  const next = <WorkNext change={change} titles={titles} />;
  const agent = change.card.agent && (
    <Line icon="sparkles">
      <span translate="no">{change.card.agent}</span>
    </Line>
  );
  if (col === 'waiting')
    return (
      <Line icon="user" ink="var(--attention-ink)">
        {next}
      </Line>
    );
  if (col === 'checking') {
    const failed = change.next === 'failed';
    const icon = failed
      ? 'circle-alert'
      : change.next === 'passed'
        ? 'circle-check'
        : change.next === 'running'
          ? 'loader-circle'
          : 'git-merge';
    return (
      <>
        <Line icon={icon} ink={failed ? 'var(--error-ink)' : undefined}>
          {next}
        </Line>
        {agent}
      </>
    );
  }
  if (col === 'building')
    return (
      <>
        {agent}
        {change.state === 'finished' && (
          <Line icon="circle-check">{t('studio.work.state.finished')}</Line>
        )}
      </>
    );
  return change.state === 'blocked' ? <Line icon="clock">{next}</Line> : null;
}

function BoardCard({
  change,
  titles,
  selected,
  onSelect,
}: Pick<CardProps, 'titles' | 'selected' | 'onSelect'> & { change: WorkChange }) {
  const { card } = change;
  const box: CSSProperties = {
    display: 'grid',
    gap: 'var(--space-1)',
    inlineSize: '100%',
    minInlineSize: 0,
    blockSize: 'auto',
    padding: 'var(--space-3)',
    textAlign: 'start',
    justifyContent: 'stretch',
    fontWeight: 'var(--weight-regular)',
    background: 'var(--surface-panel)',
    border: 'var(--border-width-hairline) solid var(--border-hairline)',
    borderRadius: 'var(--radius-control)',
  };
  const body = (
    <>
      <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
        {card.id}
      </span>
      <strong
        dir="auto"
        translate="no"
        style={{ ...bodyText, fontWeight: 'var(--weight-semibold)', color: 'var(--text-strong)' }}
      >
        {card.name}
      </strong>
      <Cue change={change} titles={titles} />
    </>
  );
  return (
    <li data-work-change={card.id} style={{ minInlineSize: 0 }}>
      {onSelect ? (
        <Button
          variant="ghost"
          aria-pressed={selected === card.id}
          onClick={() => onSelect(card.id)}
          style={box}
        >
          {body}
        </Button>
      ) : (
        <div style={box}>{body}</div>
      )}
    </li>
  );
}

/** One lane's changes in one column: cards, Planned's first few, Done as a count. */
export function Cell({
  col,
  items,
  lane,
  ui,
  onUi,
  ...cards
}: CardProps & {
  col: BoardCol;
  items: readonly WorkChange[];
  lane: string;
}) {
  const t = useT();
  const label = t('studio.work.board.cell', {
    column: t(`studio.work.board.col.${col}`),
    count: items.length,
  });
  if (col === 'done')
    return (
      <div style={band(items.length > 0)}>
        {items.length > 0 && (
          <Line icon="check">{t('studio.work.count.done', { count: items.length })}</Line>
        )}
      </div>
    );
  const key = `board:${lane}:${col}`;
  const full = ui.full[key] ?? false;
  const capped = col === 'planned' && items.length > PREVIEW && !full;
  return (
    <div style={band(items.length > 0)}>
      {items.length > 0 && (
        <ul aria-label={label} style={plainList}>
          {(capped ? items.slice(0, PREVIEW) : items).map((change) => (
            <BoardCard key={change.card.id} change={change} {...cards} />
          ))}
        </ul>
      )}
      {col === 'planned' && items.length > PREVIEW && (
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={full}
          onClick={() => onUi({ ...ui, full: { ...ui.full, [key]: !full } })}
        >
          {full ? t('studio.work.showFewer') : t('studio.work.showAll', { count: items.length })}
        </Button>
      )}
    </div>
  );
}
