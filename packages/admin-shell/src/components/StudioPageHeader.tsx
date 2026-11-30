// Page's header in the studio's look: the crumbs as one mono line in capitals, the title, a muted lead
// of at most 64 characters a line, and the actions at the top of the end side.
import { useT } from '@buffcore/i18n/react';
import { Fragment, type ReactNode } from 'react';
import { AuditLine } from './AuditLine.tsx';
import { studioEyebrow } from './look.ts';

export function StudioPageHeader({
  trail,
  heading,
  sub,
  actions,
  audited,
}: {
  trail?: readonly string[];
  heading: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  audited: boolean;
}) {
  const t = useT();
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 'var(--space-4)',
        flexWrap: 'wrap',
        marginBlockEnd: 'var(--space-2)',
      }}
    >
      <div
        style={{
          flex: '1 1 15rem',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-2)',
        }}
      >
        {trail && trail.length > 0 && (
          <nav aria-label={t('admin.frame.breadcrumb')} style={{ ...studioEyebrow, margin: 0 }}>
            {trail.map((c, i) => (
              <Fragment key={c}>
                {i > 0 && <span aria-hidden="true"> · </span>}
                <span>{c}</span>
              </Fragment>
            ))}
          </nav>
        )}
        <h1
          style={{
            margin: 0,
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
        {sub && (
          <span
            style={{
              fontSize: 'var(--font-size-body)',
              lineHeight: 'var(--line-height-body)',
              color: 'var(--text-muted)',
              maxWidth: '64ch',
            }}
          >
            {sub}
          </span>
        )}
        {audited && <AuditLine />}
      </div>
      {actions && (
        <div
          style={{
            display: 'flex',
            gap: 'var(--space-2)',
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          {actions}
        </div>
      )}
    </header>
  );
}
