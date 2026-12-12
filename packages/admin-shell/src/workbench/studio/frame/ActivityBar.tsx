// The running turn's bar: progress that fills by the agent's own plan (finished steps of all of
// them) or moves without a number when there is no plan, then one plain line of what the agent is
// doing now. No made-up percentage: without steps the bar shows only that work goes on, and how long.
import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import type { Activity } from './activity.ts';
import type { TurnControls } from './panelControls.ts';
import { turnTime } from './panelLines.ts';

const track = {
  position: 'relative',
  overflow: 'hidden',
  blockSize: 'var(--space-1)',
  borderRadius: 'var(--radius-pill)',
  background: 'var(--surface-sunken)',
} as const;
const fill = {
  position: 'absolute',
  insetBlock: 0,
  insetInlineStart: 0,
  borderRadius: 'var(--radius-pill)',
  background: 'var(--brand-solid)',
} as const;

function ProgressBar({ steps, label }: { steps?: TurnControls['steps']; label: string }) {
  const t = useT();
  if (!steps)
    return (
      <div role="progressbar" aria-label={label} style={track}>
        <div className="ac-progress-slide" style={{ ...fill, inlineSize: '40%' }} />
      </div>
    );
  const done = Math.min(steps.done, steps.total);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={steps.total}
      aria-valuenow={done}
      aria-valuetext={t('studio.frame.activity.steps', { done, total: steps.total })}
      style={track}
    >
      <div
        style={{
          ...fill,
          inlineSize: `${(done / steps.total) * 100}%`,
          transition: 'inline-size 300ms ease',
        }}
      />
    </div>
  );
}

/** The bar, the line under it, and Stop: sticky at the end of the chat while the turn runs. */
export function WorkingBar({ turn, activity }: { turn: TurnControls; activity?: Activity }) {
  const t = useT();
  const { locale } = useLocale();
  const time = turnTime(turn.seconds ?? 0, locale);
  const steps = turn.steps;
  const now = activity ?? { key: 'other' };
  return (
    <li
      data-activity={now.key}
      style={{
        position: 'sticky',
        insetBlockEnd: 0,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        alignItems: 'center',
        columnGap: 'var(--space-3)',
        rowGap: 'var(--space-2)',
        padding: 'var(--space-3)',
        background: 'var(--surface-page)',
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
        borderRadius: 'var(--radius-panel)',
      }}
    >
      <ProgressBar steps={steps} label={t('studio.frame.activity.progress')} />
      <Button
        size="sm"
        style={{ flexShrink: 0, gridRow: 'span 2' }}
        variant="secondary"
        aria-label={t('studio.frame.turn.stopLabel')}
        disabled={turn.stopping || !turn.onStop}
        onClick={() => turn.onStop?.()}
      >
        {t('studio.frame.turn.stop')}
      </Button>
      <span
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          columnGap: 'var(--space-2)',
          minInlineSize: 0,
        }}
      >
        <span
          role="status"
          style={{
            ...bodyText,
            color: 'var(--text-strong)',
            minInlineSize: 0,
            overflowWrap: 'anywhere',
          }}
        >
          {t(`studio.frame.activity.${now.key}`, { name: now.name ?? '', count: now.count ?? 0 })}
        </span>
        <span style={{ ...captionText, fontVariantNumeric: 'tabular-nums' }}>
          {steps
            ? t('studio.frame.activity.stepsFor', {
                done: Math.min(steps.done, steps.total),
                total: steps.total,
                time,
              })
            : time}
        </span>
      </span>
    </li>
  );
}
