// Chip: a short fact or tag.
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { useStudioLook } from './look.ts';
import { type Tone, toneVars } from './tone.ts';

export interface ChipProps {
  tone?: Tone;
  icon?: IconName;
  solid?: boolean;
  size?: 'sm' | 'md';
  children: ReactNode;
  style?: CSSProperties;
}

/** A short fact or tag. */
export function Chip({
  tone = 'neutral',
  icon,
  solid = false,
  size = 'md',
  children,
  style,
}: ChipProps) {
  const t = toneVars(tone);
  const sm = size === 'sm';
  const studio = useStudioLook();
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-1)',
        minHeight: sm ? 'var(--line-height-label)' : 'var(--control-sm)',
        paddingInline: sm ? 'var(--space-2)' : 'var(--space-3)',
        borderRadius: 'var(--radius-chip)',
        background: solid ? t.solid : t.tint,
        color: solid ? t.on : t.ink,
        border: `var(--border-width-hairline) solid ${solid ? 'transparent' : t.border}`,
        fontSize: sm ? 'var(--font-size-caption)' : 'var(--font-size-label)',
        fontWeight: studio ? 'var(--weight-medium)' : 'var(--weight-semibold)',
        whiteSpace: 'nowrap',
        lineHeight: 1.2,
        ...style,
      }}
    >
      {icon && <Icon name={icon} size="var(--icon-sm)" />}
      {children}
    </span>
  );
}
