import { useT } from '@buffcore/i18n/react';
import { type CSSProperties, type ReactNode, useId } from 'react';
import { Button } from '../../../components/Button.tsx';
import { studioEyebrow } from '../../../components/look.ts';
import { bodyText, captionText } from '../../../components/styles.ts';
import { Place } from '../frame/Place.tsx';
import { RightAction } from '../frame/RightAction.tsx';
import { cardSurface } from './parts.tsx';
import type { WorkCallbacks, WorkChange } from './types.ts';
import { blockerStep, WorkNext } from './WorkNext.tsx';

const wideColumns = 'minmax(0, 1.35fr) minmax(0, .7fr) minmax(0, 1fr)';
const columns: CSSProperties = {
  display: 'grid',
  alignItems: 'baseline',
  padding: 'var(--space-2) var(--space-3)',
  gap: 'var(--space-1) var(--space-3)',
  overflowWrap: 'anywhere',
};
const target: CSSProperties = {
  minInlineSize: 0,
  border: 0,
  borderRadius: 'var(--radius-control)',
  textAlign: 'start',
  justifyContent: 'stretch',
  fontWeight: 'var(--weight-regular)',
};
const ellipsis: CSSProperties = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

type RowProps = WorkCallbacks & {
  narrow: boolean;
  titles: ReadonlyMap<string, string>;
  selected?: string;
  approval?: (change: string, narrow: boolean, version: number) => ReactNode;
  build?: (change: WorkChange) => ReactNode;
};

function Card({
  change,
  narrow,
  titles,
  selected,
  onSelect,
  onMerge,
  approval,
  build,
}: RowProps & { change: WorkChange }) {
  const t = useT();
  const description = useId();
  const { card, state } = change;
  const action =
    state === 'waiting' &&
    change.approvalVersion !== undefined &&
    approval?.(card.id, narrow, change.approvalVersion);
  const newer = card.note?.k === 'behind' ? card.note.count : 0;
  const mergeNote = `${description}-merge`;
  const choice = t('studio.work.choose', { id: card.id, title: card.name });
  const shortened = narrow && state === 'blocked' && !change.next;
  const stateId = `${description}-state`;
  const nextId = `${description}-next`;
  let short: string | undefined;
  if (shortened) {
    const { title, more } = blockerStep(change, titles, t);
    const waits = title ? t('studio.work.waitsFor', { title }) : t('studio.work.waitsUnknown');
    short = more ? `${waits} ${more}` : waits;
  }
  const style = {
    ...columns,
    gridTemplateColumns: narrow ? 'minmax(0, .85fr) minmax(0, 1.15fr)' : wideColumns,
  };
  const ink =
    state === 'waiting'
      ? 'var(--attention-ink)'
      : state === 'blocked'
        ? 'var(--error-ink)'
        : undefined;
  const content = (
    <>
      <strong
        dir="auto"
        translate="no"
        style={{
          ...bodyText,
          gridColumn: narrow ? '1 / -1' : undefined,
          color: 'var(--text-strong)',
          fontWeight: 'var(--weight-semibold)',
          ...(action && ellipsis),
        }}
      >
        {card.name}
      </strong>
      <span
        id={stateId}
        style={{ ...captionText, color: ink ?? captionText.color, ...(action && ellipsis) }}
      >
        {t(`studio.work.state.${state}`)}
      </span>
      <span
        id={nextId}
        data-work-next
        style={{
          ...bodyText,
          color: 'var(--text-muted)',
          // One line in the wide list; the whole step is still this element's text.
          ...((action || !narrow) && ellipsis),
        }}
      >
        <WorkNext change={change} titles={titles} short={short} />
      </span>
    </>
  );
  return (
    <li
      data-work-change={card.id}
      style={{ borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)' }}
    >
      <article aria-label={`${card.id} ${card.name}`}>
        <div
          style={
            action
              ? {
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) auto',
                  alignItems: 'center',
                  paddingInlineEnd: 'var(--space-3)',
                }
              : undefined
          }
        >
          {onSelect ? (
            <Button
              data-work-opener={card.id}
              variant="ghost"
              fullWidth
              style={{ ...style, ...target, minBlockSize: narrow ? 'var(--target)' : 0 }}
              aria-label={short ? `${choice} ${short}` : choice}
              aria-describedby={shortened ? stateId : `${stateId} ${nextId}`}
              aria-pressed={state === 'waiting' ? undefined : selected === card.id}
              onClick={() => onSelect(card.id)}
            >
              {content}
            </Button>
          ) : (
            <div style={style}>{content}</div>
          )}
          {action}
        </div>
        {(change.markBuilt || change.stopped) && build?.(change)}
        {(card.canMerge || card.needsRight) && (
          <div
            style={{
              paddingInline: 'var(--space-3)',
              paddingBlockEnd: 'var(--space-2)',
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 'var(--space-2)',
            }}
          >
            <RightAction
              icon="git-merge"
              needsRight={card.needsRight}
              style={{ minBlockSize: 'var(--target)', minInlineSize: 'var(--target)' }}
              aria-describedby={newer && !card.needsRight ? mergeNote : undefined}
              onClick={() => onMerge?.(card.id)}
            >
              {t('studio.later.card.merge')}
            </RightAction>
            {newer > 0 && (
              <span id={mergeNote} style={{ ...captionText, overflowWrap: 'anywhere' }}>
                {t('studio.work.merge.newer', { count: newer })}
              </span>
            )}
          </div>
        )}
        <Place id="card:change" passed={card} />
      </article>
    </li>
  );
}

export function ChangeRows({
  changes,
  headings,
  ...row
}: RowProps & { changes: readonly WorkChange[]; headings?: boolean }) {
  const t = useT();
  return (
    <div style={{ ...cardSurface, borderRadius: 'var(--radius-panel)', minInlineSize: 0 }}>
      {headings && !row.narrow && (
        <div
          aria-hidden="true"
          style={{
            ...captionText,
            ...studioEyebrow,
            ...columns,
            alignItems: 'center',
            minBlockSize: 'var(--control-sm)',
            gridTemplateColumns: wideColumns,
            background: 'var(--surface-sunken)',
            borderStartStartRadius: 'var(--radius-panel)',
            borderStartEndRadius: 'var(--radius-panel)',
          }}
        >
          <span>{t('studio.work.columns.change')}</span>
          <span>{t('studio.work.columns.state')}</span>
          <span>{t('studio.work.columns.next')}</span>
        </div>
      )}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {changes.map((change) => (
          <Card key={change.card.id} change={change} {...row} />
        ))}
      </ul>
    </div>
  );
}
