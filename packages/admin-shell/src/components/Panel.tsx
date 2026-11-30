// Panel: a surface with an optional title.
import type { CSSProperties, ReactNode } from 'react';
import { useStudioLook } from './look.ts';
import { panelSurface } from './styles.ts';

/** The studio's panel: on the card surface, no shadow, a roomier head and body. */
const studioSurface: CSSProperties = {
  background: 'var(--surface-card)',
  border: 'var(--border-width-hairline) solid var(--border-hairline)',
  borderRadius: 'var(--radius-panel)',
};

export interface PanelProps {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  style?: CSSProperties;
  /** The body has no padding: its rows draw their own, edge to edge. */
  flush?: boolean;
}

/** A surface with an optional title. Never a panel inside a panel. */
export function Panel({ title, action, children, style, flush = false }: PanelProps) {
  const studio = useStudioLook();
  return (
    <section
      style={{
        ...(studio ? studioSurface : panelSurface),
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        ...style,
      }}
    >
      {title && (
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: studio ? 'var(--space-3)' : 'var(--space-2)',
            padding: studio ? 'var(--space-4) var(--space-5)' : 'var(--space-3) var(--space-4)',
            borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
          }}
        >
          <h2
            style={{
              margin: 0,
              flex: 1,
              minWidth: 0,
              fontFamily: 'var(--font-display)',
              fontSize: studio ? 'var(--font-size-body)' : 'var(--font-size-body-sm)',
              lineHeight: studio ? 'var(--line-height-body)' : 'var(--line-height-body-sm)',
              fontWeight: 'var(--weight-heading)',
              color: 'var(--text-strong)',
              overflowWrap: 'anywhere',
            }}
          >
            {title}
          </h2>
          {action}
        </header>
      )}
      <div
        style={{
          padding: flush ? 0 : studio ? 'var(--space-5)' : 'var(--space-4)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-3)',
          minWidth: 0,
        }}
      >
        {children}
      </div>
    </section>
  );
}
