// The frame: the top bar across the top, the rail and the page below it. Logical start and end only.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { EnvBadge, type Environment } from './EnvBadge.tsx';
import { IconButton } from './IconButton.tsx';
import { MainContentContext } from './main-content-context.ts';

export interface TopBarProps {
  product: string;
  env: Environment;
  railCollapsed: boolean;
  onToggleRail: () => void;
  /** Development switches, the operator menu: at the end. */
  children?: ReactNode;
}

/** Where am I: the product, the environment, and the operator. */
export function TopBar({ product, env, railCollapsed, onToggleRail, children }: TopBarProps) {
  const t = useT();
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        minHeight: 'var(--control-xl)',
        paddingInline: 'var(--space-3)',
        background: 'var(--surface-page)',
        borderBlockEnd: 'var(--border-width-hairline) solid var(--border-hairline)',
        flexWrap: 'wrap',
        // The operator menu opens against the bar, not against its button: a bar that wraps on a
        // phone puts the button anywhere.
        position: 'relative',
      }}
    >
      <IconButton
        id="ac-rail-toggle"
        aria-controls="ac-admin-rail"
        icon="menu"
        label={railCollapsed ? t('admin.frame.expandRail') : t('admin.frame.collapseRail')}
        aria-expanded={!railCollapsed}
        onClick={onToggleRail}
      />
      <span
        translate="no"
        style={{
          fontFamily: 'var(--font-display)',
          fontWeight: 'var(--weight-heading)',
          fontSize: 'var(--font-size-body)',
          color: 'var(--text-strong)',
          minInlineSize: 0,
          overflowWrap: 'anywhere',
        }}
      >
        {product}
      </span>
      <EnvBadge env={env} />
      {children && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            // At the end of the bar, also when a phone wraps them onto a line of their own.
            marginInlineStart: 'auto',
          }}
        >
          {children}
        </div>
      )}
    </header>
  );
}

export interface AdminFrameProps {
  topBar: ReactNode;
  rail?: ReactNode;
  children: ReactNode;
}

/** Top bar across the top; the rail and the page below it. */
export function AdminFrame({ topBar, rail, children }: AdminFrameProps) {
  const t = useT();
  return (
    <div
      className="ac-admin-frame"
      style={{
        display: 'grid',
        gridTemplateRows: 'auto 1fr',
        gridTemplateColumns: rail ? 'auto minmax(0,1fr)' : 'minmax(0,1fr)',
        minBlockSize: '100dvh',
        background: 'var(--surface-canvas)',
        color: 'var(--text-body)',
        fontFamily: 'var(--font-body)',
      }}
    >
      <a className="ac-skip-link" href="#ac-main-content">
        {t('admin.frame.skipToMain')}
      </a>
      <div style={{ gridColumn: '1 / -1' }}>{topBar}</div>
      {rail && <div style={{ minHeight: 0 }}>{rail}</div>}
      <div style={{ minHeight: 0, minWidth: 0 }}>
        <MainContentContext.Provider value>{children}</MainContentContext.Provider>
      </div>
    </div>
  );
}
