// The "Your turn" card: the one thing to do now on a planning step, with a small count of where it
// is in the step. While the agent works the same card says so; nothing else on the page asks.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { Button } from '../../../../components/Button.tsx';
import { visuallyHidden } from '../../../../components/field.tsx';
import { Icon } from '../../../../components/Icon.tsx';
import { studioEyebrow, useStudioLook } from '../../../../components/look.ts';
import { bodyText, captionText } from '../../../../components/styles.ts';

export const cardHeading: CSSProperties = {
  margin: 0,
  fontFamily: 'var(--font-display)',
  fontSize: 'var(--font-size-title)',
  lineHeight: 'var(--line-height-title)',
  fontWeight: 'var(--weight-heading)',
  color: 'var(--text-strong)',
  overflowWrap: 'anywhere',
};
export const cardLead: CSSProperties = { ...bodyText, margin: 0, color: 'var(--text-muted)' };
export const cardMeta: CSSProperties = { ...captionText, margin: 0 };
export const cardStack: CSSProperties = {
  display: 'grid',
  gap: 'var(--space-2)',
  minInlineSize: 0,
};
/** A button that wraps its words and is never under the 44 px touch target. */
export const tall: CSSProperties = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'max(var(--control-lg), var(--target))',
  paddingBlock: 'var(--space-2)',
};
/** A list in the card: rows split by hairlines. */
export const cardList: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'grid',
};
export const cardRow: CSSProperties = {
  ...bodyText,
  display: 'flex',
  alignItems: 'flex-start',
  gap: 'var(--space-3)',
  paddingBlock: 'var(--space-2)',
  borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
  color: 'var(--text-strong)',
};

/** The card's buttons: one primary, at most one quiet; stacked full width on a phone. */
export function CardActions({ children }: { children: ReactNode }) {
  const narrow = useStudioLook()?.narrow ?? false;
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 'var(--space-3)',
        flexDirection: narrow ? 'column' : 'row',
        alignItems: narrow ? 'stretch' : 'center',
        paddingBlockStart: 'var(--space-1)',
      }}
    >
      {children}
    </div>
  );
}

/** Back to the decision before, to change its answer: quiet, beside the card's own buttons. */
export function DecideBack({ onBack }: { onBack: () => void }) {
  const t = useT();
  return (
    <Button size="lg" variant="ghost" icon="arrow-left" style={tall} onClick={onBack}>
      {t('studio.one.decide.back')}
    </Button>
  );
}

export function TurnCard({
  n,
  total,
  busy,
  children,
}: {
  n: number;
  total: number;
  /** Who is working, when the agent has the turn: the card waits and says so. */
  busy?: string;
  children: ReactNode;
}) {
  const t = useT();
  const narrow = useStudioLook()?.narrow ?? false;
  const label = busy ? t('studio.one.busy', { agent: busy }) : t('studio.one.turn');
  return (
    <section
      aria-label={label}
      data-turn-card={busy ? 'busy' : 'yours'}
      style={{
        display: 'grid',
        gap: 'var(--space-4)',
        minInlineSize: 0,
        padding: narrow ? 'var(--space-5) var(--space-4)' : 'var(--space-6)',
        background: 'var(--surface-card)',
        border: `var(--border-width-hairline) solid ${busy ? 'var(--border-hairline)' : 'var(--brand-border)'}`,
        borderInlineStart: `var(--border-width-selected) solid ${busy ? 'var(--border-default)' : 'var(--brand-solid)'}`,
        borderRadius: 'var(--radius-panel)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-3)',
        }}
      >
        <span
          style={{
            ...studioEyebrow,
            color: busy ? 'var(--text-muted)' : 'var(--brand-ink)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
            lineHeight: 'var(--line-height-caption)',
          }}
        >
          {busy && (
            <span style={{ display: 'inline-flex', animation: 'ac-spin 900ms linear infinite' }}>
              <Icon name="loader-circle" size="var(--icon-sm)" />
            </span>
          )}
          {label}
        </span>
        {total > 1 && (
          <span
            style={{ ...captionText, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}
          >
            <span style={visuallyHidden}>{t('studio.one.count.label', { n, total })}</span>
            <span aria-hidden="true">{t('studio.one.count', { n, total })}</span>
          </span>
        )}
      </div>
      {children}
    </section>
  );
}
