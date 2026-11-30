// What the rail's rows share: a row, a step's pip and a section's heading.
import type { CSSProperties, ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';

export const eyebrow: CSSProperties = {
  ...captionText,
  fontFamily: 'var(--font-mono)',
  textTransform: 'uppercase',
  letterSpacing: 'var(--tracking-caps)',
  padding: 'var(--space-2) var(--space-3) var(--space-1)',
};

/** A row of the rail, 40 px: the current row on the selected surface in strong words, the rest quiet. */
export function Row({
  on,
  collapsed,
  label,
  title,
  onClick,
  describedBy,
  current = 'page',
  children,
}: {
  on: boolean;
  collapsed: boolean;
  label: string;
  title?: string;
  onClick?: () => void;
  describedBy?: string;
  current?: 'page' | 'step';
  children: ReactNode;
}) {
  return (
    <Button
      disabled={!onClick}
      variant="ghost"
      aria-current={on ? current : undefined}
      aria-label={label}
      aria-describedby={describedBy}
      title={title ?? (collapsed ? label : undefined)}
      onClick={onClick}
      style={{
        width: '100%',
        minBlockSize: describedBy
          ? 'var(--control-lg)'
          : 'calc(var(--control-sm) + var(--space-1))',
        justifyContent: collapsed ? 'center' : 'flex-start',
        textAlign: 'start',
        gap: 'var(--space-3)',
        paddingInline: collapsed ? 0 : 'var(--space-3)',
        paddingBlock: 'var(--space-2)',
        fontWeight: 'var(--weight-regular)',
        color: on ? 'var(--text-strong)' : 'var(--text-body)',
        ...(on && { background: 'var(--surface-selected)' }),
      }}
    >
      {children}
    </Button>
  );
}

export function Pip({ n, done, now }: { n: number; done: boolean; now: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{
        flex: 'none',
        width: 'calc(var(--space-6) + var(--space-1))',
        height: 'calc(var(--space-6) + var(--space-1))',
        borderRadius: 'var(--radius-pill)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'var(--font-mono)',
        fontSize: 'var(--font-size-label)',
        fontWeight: now ? 'var(--weight-semibold)' : 'var(--weight-regular)',
        background: now ? 'var(--brand-solid)' : done ? 'var(--surface-selected)' : 'transparent',
        color: now ? 'var(--brand-on-solid)' : done ? 'var(--text-strong)' : 'var(--text-muted)',
        border: `var(--border-width-hairline) solid ${now || done ? 'transparent' : 'var(--border-strong)'}`,
      }}
    >
      {done ? <Icon name="check" size="var(--icon-sm)" /> : n}
    </span>
  );
}
