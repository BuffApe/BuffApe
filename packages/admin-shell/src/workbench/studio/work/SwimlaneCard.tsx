// One change on the board: where it is, who works on it, where it came from, and when it waits,
// why and on whom.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Meter } from '../../../components/Meter.tsx';
import { Place } from '../frame/Place.tsx';
import { RightAction } from '../frame/RightAction.tsx';
import { Why } from './CardReason.tsx';
import { cardSurface, D, Mono, Row, small, strong, useTx } from './parts.tsx';
import { type Card as CardData, type CardNote, COLS, type WorkCallbacks } from './types.ts';

function Dot({ busy }: { busy: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{
        flex: 'none',
        width: 'var(--space-2)',
        height: 'var(--space-2)',
        borderRadius: 'var(--radius-pill)',
        background: busy ? 'var(--attention-solid)' : 'var(--success-solid)',
      }}
    />
  );
}

/** The line under the stage: who is on it, or where it stands. */
function StageLine({ c }: { c: CardData }) {
  const t = useT();
  if (c.col === 'done') {
    return c.live ? (
      <Row style={small}>
        <Dot busy={false} />
        {t('studio.later.card.live', { v: c.live })}
      </Row>
    ) : (
      <span style={small}>
        {c.next ? t('studio.later.card.inMainNext') : t('studio.later.card.inMain')}
      </span>
    );
  }
  if (c.paused) {
    return (
      <Row style={small}>
        <Icon name="pause" size="var(--icon-sm)" />
        {t('studio.later.card.paused')}
      </Row>
    );
  }
  if (c.checks === 'failed') return null;
  if (c.agent)
    return (
      <Row style={small}>
        <Dot busy />
        <D>{c.agent}</D>
      </Row>
    );
  // Only a change nobody has started is "Not started"; a change with a branch says nothing it does not know.
  return c.col === 'planned' ? (
    <span style={small}>{t('studio.later.card.notStarted')}</span>
  ) : null;
}

function From({ c }: { c: CardData }) {
  const t = useT();
  const tx = useTx();
  if (!c.from) return null;
  return (
    <span style={{ ...small, display: 'flex', gap: 'var(--space-1)', alignItems: 'center' }}>
      <Icon
        name={c.from === 'back' || c.from === 'reopened' ? 'rotate-ccw' : 'git-branch'}
        size="var(--icon-sm)"
      />
      {c.fromNote
        ? tx(`studio.later.from.${c.from}.with`, { note: c.fromNote })
        : t(`studio.later.from.${c.from}`)}
    </span>
  );
}

function Note({ note }: { note: CardNote }) {
  const tx = useTx();
  return (
    <span style={small}>
      {tx(
        `studio.later.note.${note.k}`,
        { with: 'with' in note ? note.with : '', ref: 'ref' in note ? note.ref : '' },
        {
          batch: 'batch' in note ? note.batch : 0,
          count: 'count' in note ? note.count : 0,
          done: 'done' in note ? note.done : 0,
          total: 'total' in note ? note.total : 0,
          version: 'version' in note ? note.version : '',
        },
      )}
    </span>
  );
}

function Checks({ c }: { c: CardData }) {
  const t = useT();
  return (
    <Row>
      {c.checks === 'passed' && (
        <Badge tone="success" icon="check">
          {t('studio.later.checks.passed')}
        </Badge>
      )}
      {c.checks === 'running' && (
        <Badge icon="loader-circle">{t('studio.later.checks.running')}</Badge>
      )}
      {c.checks === 'failed' && (
        <Badge tone="error" icon="x">
          {t('studio.later.checks.failed')}
        </Badge>
      )}
      {c.merging && (
        <Badge tone="brand" icon="git-merge">
          {t('studio.later.checks.merging')}
        </Badge>
      )}
    </Row>
  );
}

function Actions({
  c,
  onMerge,
  onAction,
}: ({ c: CardData } & WorkCallbacks) & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <>
      {(c.canMerge || c.needsRight) && (
        <Row>
          <RightAction
            size="sm"
            icon="git-merge"
            needsRight={c.needsRight}
            onClick={() => onMerge?.(c.id)}
          >
            {t('studio.later.card.merge')}
          </RightAction>
        </Row>
      )}
      {c.unplanned && (
        <Row>
          <Badge tone="attention">{t('studio.later.card.unplanned')}</Badge>
          <Button
            onClick={() => onAction?.('card.addToPlan')}
            disabled={!onAction}
            variant="secondary"
            size="sm"
            icon="list-checks"
          >
            {t('studio.later.card.addToPlan')}
          </Button>
        </Row>
      )}
      {c.upgrade && (
        <Row>
          <Button
            onClick={() => onAction?.('card.openChange')}
            disabled={!onAction}
            variant="ghost"
            size="sm"
            iconEnd="chevron-right"
          >
            {t('studio.later.card.openChange')}
          </Button>
        </Row>
      )}
    </>
  );
}

function edge(c: CardData): string {
  if (c.lane === 'hotfix') return 'var(--error-solid)';
  return c.clash ? 'var(--attention-solid)' : 'var(--border-hairline)';
}

export function Card({
  c,
  onMerge,
  onAction,
  onSelect,
}: ({ c: CardData } & WorkCallbacks) & { onAction?: (action: string) => void }) {
  const t = useT();
  const stage = t(`studio.later.col.${c.col}`);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the existing select button is the keyboard path; the card adds pointer convenience only.
    <article
      aria-label={`${c.id} ${c.name}`}
      onClick={(event) => {
        if (
          !(event.target instanceof Element) ||
          event.target.closest('button, a, input, select, textarea')
        )
          return;
        onSelect?.(c.id);
      }}
      style={{
        ...cardSurface,
        display: 'grid',
        gap: 'var(--space-2)',
        padding: 'var(--space-3)',
        borderInlineStartWidth: 'var(--border-width-selected)',
        borderInlineStartColor: edge(c),
        opacity: c.col === 'done' ? 0.92 : 1,
        minWidth: 0,
      }}
    >
      <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
        <Mono>{c.id}</Mono>
        {c.money && c.col !== 'done' && (
          <Icon name="shield-check" size="var(--icon-sm)" label={t('studio.later.card.price')} />
        )}
      </Row>
      <strong style={{ ...strong, fontSize: 'var(--font-size-body-sm)' }}>
        <D>{c.name}</D>
      </strong>
      <Meter
        value={COLS.indexOf(c.col) + 1}
        max={COLS.length}
        label={t('studio.later.card.stage', { stage })}
      />
      <span style={small}>{stage}</span>
      <StageLine c={c} />
      <From c={c} />
      {c.note && <Note note={c.note} />}
      {(c.checks || c.merging) && <Checks c={c} />}
      {c.reason && <Why onAction={onAction} id={c.id} r={c.reason} open={c.open} />}
      <Actions onAction={onAction} c={c} onMerge={onMerge} />
      <Place id="card:change" passed={c} />
    </article>
  );
}
