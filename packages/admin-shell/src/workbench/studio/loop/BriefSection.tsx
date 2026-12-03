// The Brief's sections share one shape: a heading (with its badge), Read more when the brief has
// the section's whole text, then the short form. And the line under a short list: "30 more".
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';

export const briefText: CSSProperties = {
  margin: 0,
  fontSize: 'var(--font-size-body)',
  lineHeight: 'var(--line-height-body)',
  color: 'var(--text-body)',
  overflowWrap: 'break-word',
};
export const briefMuted: CSSProperties = { ...briefText, color: 'var(--text-muted)' };
export const briefHeading: CSSProperties = {
  margin: 0,
  fontFamily: 'var(--font-display)',
  fontSize: 'var(--font-size-body-lg)',
  lineHeight: 'var(--line-height-body-lg)',
  fontWeight: 'var(--weight-heading)',
  color: 'var(--text-strong)',
};
export const plainList: CSSProperties = {
  margin: 0,
  padding: 0,
  listStyle: 'none',
  display: 'grid',
  gap: 'var(--space-2)',
};
export const hairline = 'var(--border-width-hairline) solid var(--border-hairline)';

/** One section: its heading and badge, Read more when there is more, then the short form. */
export function BriefSection({
  title,
  badge,
  onMore,
  children,
  first,
}: {
  title: string;
  badge?: ReactNode;
  onMore?: () => void;
  children: ReactNode;
  /** The panel's first section: no rule above it, no room before it. */
  first?: boolean;
}) {
  const t = useT();
  return (
    <section
      style={{
        display: 'grid',
        gap: 'var(--space-3)',
        paddingBlock: 'var(--space-5)',
        ...(first ? { paddingBlockStart: 0 } : { borderBlockStart: hairline }),
        minWidth: 0,
      }}
    >
      <header
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-2)' }}
      >
        <h2 style={briefHeading}>{title}</h2>
        {badge}
        {onMore && (
          <Button
            variant="ghost"
            iconEnd="chevron-right"
            aria-label={t('studio.loop.brief.readMoreAbout', { section: title })}
            onClick={onMore}
            style={{ marginInlineStart: 'auto', flexShrink: 0 }}
          >
            {t('studio.loop.brief.readMore')}
          </Button>
        )}
      </header>
      {children}
    </section>
  );
}

/** "30 more", with the button that opens the section; only the button when nothing is left. */
export function RestLine({
  rest,
  action,
  label,
  onClick,
}: {
  rest?: string;
  action: string;
  label: string;
  onClick?: () => void;
}) {
  if (!rest && !onClick) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
      {rest && <span style={captionText}>{rest}</span>}
      {onClick && (
        <Button variant="ghost" iconEnd="chevron-right" aria-label={label} onClick={onClick}>
          {action}
        </Button>
      )}
    </div>
  );
}
