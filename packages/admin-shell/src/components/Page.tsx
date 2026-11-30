// Page: breadcrumbs, title, audit line, content, an optional margin and action bar. Logical start and end only.
import { useT } from '@buffcore/i18n/react';
import { createContext, Fragment, type ReactNode, useContext } from 'react';
import { AuditLine } from './AuditLine.tsx';
import { Icon } from './Icon.tsx';
import { studioEyebrow, useStudioLook } from './look.ts';
import { MainContentContext } from './main-content-context.ts';
import { StudioPageHeader } from './StudioPageHeader.tsx';
import { bodyText, captionText } from './styles.ts';

/** The current screen's place in the rail: what `Page` shows when not told otherwise. */
export interface ScreenInfo {
  crumbs: readonly string[];
  title: string;
  audit: boolean;
}

export const ScreenContext = createContext<ScreenInfo | null>(null);

export interface PageProps {
  /** Reserve text slots for the prototype's first-screen layout. */
  boundedHeader?: boolean;
  /** Explicitly leave the canvas visible behind the main content. */
  transparent?: boolean;
  title?: ReactNode;
  crumbs?: readonly string[];
  sub?: ReactNode;
  /** Show the audit line (the screen triggers a named sensitive read). */
  audit?: boolean;
  /** Small actions in the header (filters, refresh). */
  actions?: ReactNode;
  /** Details beside the page. */
  margin?: ReactNode;
  actionBar?: ReactNode;
  children?: ReactNode;
}

/** A console page: breadcrumbs, title, audit line, the content, an optional margin and action bar. */
export function Page({
  boundedHeader = false,
  transparent = false,
  title,
  crumbs,
  sub,
  audit,
  actions,
  margin,
  actionBar,
  children,
}: PageProps) {
  const t = useT();
  const screen = useContext(ScreenContext);
  const inFrame = useContext(MainContentContext);
  const studio = useStudioLook();
  const heading = title ?? screen?.title;
  const trail = crumbs ?? screen?.crumbs;
  const audited = audit ?? screen?.audit ?? false;
  return (
    <div
      style={{
        display: 'grid',
        height: inFrame ? undefined : '100%',
        minBlockSize: inFrame ? '100%' : undefined,
        gridTemplateRows: inFrame ? '1fr auto' : 'minmax(0,1fr) auto',
        gridTemplateColumns: margin ? 'minmax(0,1fr) var(--width-margin)' : 'minmax(0,1fr)',
      }}
    >
      <main
        id={inFrame ? 'ac-main-content' : undefined}
        tabIndex={inFrame ? -1 : undefined}
        style={{
          overflow: inFrame ? undefined : 'auto',
          minHeight: 0,
          background: transparent ? 'transparent' : undefined,
        }}
      >
        <div
          data-page-content={boundedHeader ? '' : undefined}
          style={{
            padding: studio
              ? studioPadding(studio.narrow)
              : 'var(--space-5) var(--space-6) var(--space-6)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-4)',
            maxWidth: 'calc(var(--width-wide) + var(--width-rail))',
          }}
        >
          {studio && !boundedHeader ? (
            <StudioPageHeader {...{ trail, heading, sub, actions, audited }} />
          ) : (
            <header
              data-page-header={boundedHeader ? '' : undefined}
              style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}
            >
              {trail && trail.length > 0 && (
                <nav
                  aria-label={t('admin.frame.breadcrumb')}
                  style={{
                    display: 'flex',
                    gap: 'var(--space-2)',
                    alignItems: 'center',
                    ...(studio ? studioEyebrow : captionText),
                  }}
                >
                  {trail.map((c, i) => (
                    <Fragment key={c}>
                      {i > 0 &&
                        (studio ? (
                          <span aria-hidden="true">·</span>
                        ) : (
                          <Icon name="chevron-right" size="var(--icon-sm)" />
                        ))}
                      <span title={boundedHeader ? c : undefined}>{c}</span>
                    </Fragment>
                  ))}
                </nav>
              )}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-3)',
                  flexWrap: 'wrap',
                }}
              >
                <h1
                  title={boundedHeader && typeof heading === 'string' ? heading : undefined}
                  style={{
                    margin: 0,
                    flex: '1 1 auto',
                    minWidth: 0,
                    fontFamily: 'var(--font-display)',
                    fontSize: 'var(--font-size-heading-3)',
                    lineHeight: 'var(--line-height-heading-3)',
                    fontWeight: 'var(--weight-heading)',
                    letterSpacing: 'var(--tracking-tight)',
                    color: 'var(--text-strong)',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {heading}
                </h1>
                {actions}
              </div>
              {sub && (
                <span
                  title={boundedHeader && typeof sub === 'string' ? sub : undefined}
                  style={{ ...bodyText, color: 'var(--text-muted)' }}
                >
                  {sub}
                </span>
              )}
              {audited && <AuditLine />}
            </header>
          )}
          {children}
        </div>
      </main>
      {margin && (
        <aside
          style={{
            // Placed by row only, it would take the first (wide) column and push the page into it.
            gridColumn: 2,
            gridRow: '1 / 3',
            overflow: 'auto',
            background: 'var(--surface-panel)',
            borderInlineStart: 'var(--border-width-hairline) solid var(--border-hairline)',
            padding: 'var(--space-4)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-3)',
            minHeight: 0,
          }}
        >
          {margin}
        </aside>
      )}
      {actionBar ?? <span />}
    </div>
  );
}

/** The studio's page spacing: roomy on a computer, the phone's 16 px gutter on a phone. */
const studioPadding = (narrow: boolean) =>
  narrow
    ? 'var(--space-5) var(--space-4) var(--space-16)'
    : 'var(--space-8) var(--space-8) var(--space-16)';
