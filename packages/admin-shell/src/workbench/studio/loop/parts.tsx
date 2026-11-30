// Small parts the loop's pages share: a seal, a choice the agent can make for the person, a
// two-column page body.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Chip } from '../../../components/Chip.tsx';
import { studioCard } from '../../../components/look.ts';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import type { ChoiceDef } from './types.ts';

/** A seal names who can approve at the current level. */
export function Seal({ children }: { children: ReactNode }) {
  return (
    <Chip tone="brand" icon="shield-check" size="sm">
      {children}
    </Chip>
  );
}

/** A file's path, as the person's repository holds it. */
export function Path({ children }: { children: string }) {
  return (
    <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
      {children}
    </span>
  );
}

/** The page's body with a side column that falls under it when narrow. */
export function TwoColumns({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-4)',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 22rem), 1fr))',
        alignItems: 'start',
      }}
    >
      <div style={{ display: 'grid', gap: 'var(--space-4)', minWidth: 0 }}>{main}</div>
      <div style={{ display: 'grid', gap: 'var(--space-4)', minWidth: 0 }}>{side}</div>
    </div>
  );
}

/**
 * The top of a screen, in the room it has: enough to judge it by, and it keeps the page light
 * (many full-height frames at once crash the headless browser the snapshot drives).
 */
export function Peek({ children, height }: { children: ReactNode; height: string }) {
  return <div style={{ maxHeight: height, overflow: 'hidden' }}>{children}</div>;
}

/** A group of small buttons in a row. */
export const row: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'var(--space-2)',
};

/** A row of controls in a fieldset: a named group with no box of its own. */
export const group: CSSProperties = { ...row, border: 0, margin: 0, padding: 0, minWidth: 0 };

export interface Made {
  id: string;
  by: 'you' | 'agent';
}

/** What was chosen, by whom and why, and the way to change it. */
function MadeChoice({
  def,
  made,
  agent,
  onAction,
}: { def: ChoiceDef; made: Made; agent: string } & { onAction?: (action: string) => void }) {
  const t = useT();
  const got = def.options.find((o) => o.id === made.id);
  const byAgent = made.by === 'agent';
  return (
    <>
      <p style={{ ...row, margin: 0 }}>
        <Chip tone={byAgent ? 'brand' : 'neutral'} icon={byAgent ? 'sparkles' : 'check'} size="sm">
          {t(byAgent ? 'studio.loop.choice.agent' : 'studio.loop.choice.you')}
        </Chip>
        <strong style={{ color: 'var(--text-strong)' }}>{got?.label}</strong>
      </p>
      {byAgent && (
        <p style={{ ...captionText, margin: 0, fontWeight: 'var(--weight-regular)' }}>
          <span translate="no">{agent}</span>: {def.why}
        </p>
      )}
      <div style={row}>
        {def.options
          .filter((o) => o.id !== made.id)
          .map((o) => (
            <Button
              onClick={() => onAction?.('choice.change')}
              disabled={!onAction}
              key={o.id}
              size="sm"
              variant="ghost"
            >
              {t('studio.loop.choice.change', { label: o.label })}
            </Button>
          ))}
      </div>
    </>
  );
}

/** The options, and "Choose for me". */
function OpenChoice({
  def,
  onAction,
}: { def: ChoiceDef } & { onAction?: (action: string) => void }) {
  const t = useT();
  return (
    <div style={row}>
      {def.options.map((o) => (
        <Button
          onClick={() => onAction?.('choice.forMe')}
          disabled={!onAction}
          key={o.id}
          size="sm"
          variant="secondary"
        >
          {o.label}
        </Button>
      ))}
      <Button
        onClick={() => onAction?.('choice.forMe')}
        disabled={!onAction}
        size="sm"
        variant="ghost"
        icon="sparkles"
      >
        {t('studio.loop.choice.forMe')}
      </Button>
    </div>
  );
}

/**
 * A choice in the loop: its options and "Choose for me", or what was chosen, by whom and why, and
 * the way to change it. A choice about money never has "Choose for me".
 */
export function ChoiceCard({
  def,
  made,
  agent,
  onAction,
}: {
  def: ChoiceDef;
  made?: Made;
  /** The agent that chose, for "Claude Code: because…". */
  agent: string;
} & { onAction?: (action: string) => void }) {
  return (
    <div
      style={{
        ...studioCard,
        padding: 'var(--space-3) var(--space-4)',
        display: 'grid',
        gap: 'var(--space-2)',
        background: made?.by === 'agent' ? 'var(--brand-tint)' : 'var(--surface-card)',
      }}
    >
      <p
        style={{
          ...bodyText,
          margin: 0,
          fontWeight: 'var(--weight-semibold)',
          color: 'var(--text-strong)',
        }}
      >
        {def.question}
      </p>
      {made ? (
        <MadeChoice onAction={onAction} def={def} made={made} agent={agent} />
      ) : (
        <OpenChoice onAction={onAction} def={def} />
      )}
    </div>
  );
}
