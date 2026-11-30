// ActionBar: the bottom bar of a page. Logical start and end only.
import type { ReactNode } from 'react';
import { bodyText } from './styles.ts';

export interface ActionBarProps {
  secondary?: ReactNode;
  status?: ReactNode;
  primary?: ReactNode;
  /** Put the primary action on its own full-width row. */
  fullWidth?: boolean;
}

/** Secondary actions at the start, a status in the middle, the one primary action at the end. */
export function ActionBar({ secondary, status, primary, fullWidth }: ActionBarProps) {
  const fill = fullWidth && Boolean(primary);
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        minHeight: 'var(--height-action-bar)',
        boxSizing: 'border-box',
        padding: 'var(--space-3) var(--space-6)',
        background: 'var(--surface-page)',
        borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
        flexWrap: 'wrap',
      }}
    >
      {(!fill || secondary != null) && (
        <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
          {secondary}
        </div>
      )}
      {(!fill || status != null) && (
        <div
          style={{
            flex: '1 1 auto',
            minWidth: 0,
            ...bodyText,
            color: 'var(--text-muted)',
            fontWeight: 'var(--weight-semibold)',
          }}
        >
          {status}
        </div>
      )}
      <div
        style={
          fill
            ? { display: 'grid', flexBasis: '100%', minWidth: 0 }
            : { display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }
        }
      >
        {primary}
      </div>
    </div>
  );
}
