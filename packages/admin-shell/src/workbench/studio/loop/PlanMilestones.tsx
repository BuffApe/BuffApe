// The plan's milestones as one list: each milestone a row that opens to its changes, the current one
// (the first not yet done) open. A change is one line; it opens read-only, one at a time (UX-039).
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Chip } from '../../../components/Chip.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { captionText, monoText } from '../../../components/styles.ts';
import type { PlanChange, PlanExtension, PlanMilestone } from '../types.ts';
import { type ChangeDetail, ChangeDetailView } from './ChangeDetail.tsx';
import { Seal } from './parts.tsx';

export interface Opening {
  open?: ChangeDetail;
  onOpen?: (id: string) => void;
  readable?: readonly string[];
}

const plain = {
  appearance: 'none',
  border: 0,
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'start',
  inlineSize: '100%',
  minBlockSize: 'var(--control-lg)',
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-3)',
  paddingBlock: 'var(--space-2)',
  paddingInline: 'var(--space-4)',
  cursor: 'pointer',
  minInlineSize: 0,
} as const;

const meta = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;

/** "M2 A title for every note" draws its id quietly before the name. */
function split(name: string) {
  const at = /^(M\d+)[\s·.:-]+(.+)$/.exec(name);
  return at ? { id: at[1], name: at[2] ?? name } : { id: undefined, name };
}

function ChangeRow({
  c,
  uses,
  open,
  onOpen,
  readable,
}: { c: PlanChange; uses: ReadonlyMap<string, PlanExtension> } & Opening) {
  const t = useT();
  const opened = open?.id === c.id;
  const can = !!onOpen && (!readable || readable.includes(c.id));
  const line = (
    <>
      <span translate="no" style={{ ...monoText, color: 'var(--text-muted)', flex: 'none' }}>
        {c.id}
      </span>
      <span
        style={{
          flex: 1,
          minInlineSize: 0,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 'var(--space-2)',
        }}
      >
        <span
          translate="no"
          style={{ color: c.state === 'merged' ? 'var(--text-muted)' : 'var(--text-strong)' }}
        >
          {c.name}
        </span>
        {c.money && <Seal>{t('studio.loop.money')}</Seal>}
        {c.origin && (
          <Chip tone="brand" size="sm">
            {t('studio.loop.plan.new', { origin: c.origin })}
          </Chip>
        )}
        {(c.uses ?? []).map((u) => (
          <Chip key={u} size="sm" icon="layers" tone="info">
            {uses.get(u)?.name ?? u}
          </Chip>
        ))}
      </span>
      <span translate="no" style={{ ...meta, flex: 'none', textAlign: 'end' }}>
        {c.touches.join(' · ')}
      </span>
      {c.state === 'merged' && (
        <span
          style={{
            ...meta,
            flex: 'none',
            display: 'inline-flex',
            gap: 'var(--space-1)',
            alignItems: 'center',
          }}
        >
          <Icon name="check" size="var(--icon-sm)" />
          {t('studio.loop.plan.merged')}
        </span>
      )}
      {can && <Icon name={opened ? 'chevron-up' : 'chevron-down'} size="var(--icon-sm)" />}
    </>
  );
  return (
    <li style={{ borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)' }}>
      {can ? (
        <button
          type="button"
          aria-expanded={opened}
          aria-label={t(`studio.loop.planning.change.${opened ? 'close' : 'open'}`, { id: c.id })}
          onClick={() => onOpen?.(c.id)}
          style={plain}
        >
          {line}
        </button>
      ) : (
        <span style={{ ...plain, cursor: 'default' }}>{line}</span>
      )}
      {opened && open && (
        <div style={{ padding: '0 var(--space-4) var(--space-4)' }}>
          <ChangeDetailView detail={open} />
        </div>
      )}
    </li>
  );
}

const list = { listStyle: 'none', margin: 0, padding: 0 } as const;

/** One milestone: a row with its progress, and its changes when open. */
function MilestoneRow({
  m,
  start,
  first,
  uses,
  ...opening
}: {
  m: PlanMilestone;
  start: boolean;
  first: boolean;
  uses: ReadonlyMap<string, PlanExtension>;
} & Opening) {
  const t = useT();
  const [open, setOpen] = useState(start);
  const { id, name } = split(m.name);
  const done = m.changes.filter((c) => c.state === 'merged').length;
  const known = m.changes.some((c) => c.state !== undefined);
  return (
    <li
      style={{
        borderBlockStart: first ? 0 : 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <h3 style={{ margin: 0, fontSize: 'inherit', fontWeight: 'inherit' }}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          style={{ ...plain, minBlockSize: 'var(--control-lg)', paddingBlock: 'var(--space-3)' }}
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size="var(--icon-sm)" />
          {id && (
            <span translate="no" style={{ ...meta, flex: 'none', inlineSize: 'var(--space-8)' }}>
              {id}
            </span>
          )}
          <span
            translate="no"
            style={{
              flex: 1,
              minInlineSize: 0,
              color: 'var(--text-strong)',
              fontWeight: 'var(--weight-semibold)',
            }}
          >
            {name}
          </span>
          <span style={{ ...meta, flex: 'none' }}>
            {known
              ? t('studio.loop.plan.progress', { done, count: m.changes.length })
              : t('studio.loop.plan.count', { count: m.changes.length })}
          </span>
        </button>
      </h3>
      {open && (
        <>
          <ol style={list}>
            {m.changes.map((c) => (
              <ChangeRow key={c.id} c={c} uses={uses} {...opening} />
            ))}
          </ol>
          {m.done && (
            <p style={{ ...meta, margin: 0, padding: 'var(--space-2) var(--space-4)' }}>{m.done}</p>
          )}
        </>
      )}
    </li>
  );
}

/** Every milestone in order; the first one not done starts open. */
export function Milestones({
  milestones,
  uses,
  ...opening
}: {
  milestones: readonly PlanMilestone[];
  uses: ReadonlyMap<string, PlanExtension>;
} & Opening) {
  const current = Math.max(
    0,
    milestones.findIndex((m) => m.changes.some((c) => c.state !== 'merged')),
  );
  return (
    <ol
      style={{
        ...list,
        background: 'var(--surface-card)',
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
        borderRadius: 'var(--radius-panel)',
        overflow: 'hidden',
      }}
    >
      {milestones.map((m, i) => (
        <MilestoneRow
          key={m.id}
          m={m}
          start={i === current}
          first={i === 0}
          uses={uses}
          {...opening}
        />
      ))}
    </ol>
  );
}
