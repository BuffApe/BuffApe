// Badge: a status or a short fact, with the four honest service states.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { useStudioLook } from './look.ts';
import { type Tone, toneVars } from './tone.ts';

export type ServiceStatus = 'healthy' | 'degraded' | 'down' | 'unknown';

const STATUS: Record<ServiceStatus, [IconName, string, Tone | null]> = {
  healthy: ['circle-check', 'admin.status.healthy', 'success'],
  degraded: ['triangle-alert', 'admin.status.degraded', 'attention'],
  down: ['circle-alert', 'admin.status.down', 'error'],
  unknown: ['circle-help', 'admin.status.unknown', null],
};

export interface BadgeProps {
  tone?: Tone;
  icon?: IconName;
  /** The four honest service states. Unknown is grey and dashed, never green. */
  status?: ServiceStatus;
  children?: ReactNode;
  style?: CSSProperties;
}

/** A status or a short fact. Status colours always come with an icon and a word. */
export function Badge({ tone = 'neutral', icon, status, children, style }: BadgeProps) {
  const t = useT();
  const studio = useStudioLook();
  let label = children;
  let ic = icon;
  let v: { tint: string; ink: string; border: string } = toneVars(tone);
  let dashed = false;
  if (status) {
    const [statusIcon, key, statusTone] = STATUS[status];
    ic = statusIcon;
    label = children ?? t(key);
    if (statusTone) v = toneVars(statusTone);
    else {
      dashed = true;
      v = { tint: 'transparent', ink: 'var(--text-muted)', border: 'var(--border-control)' };
    }
  }
  if (studio && !dashed) v = studioTone(v, status ? (STATUS[status][2] ?? tone) : tone);
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-1)',
        minHeight: studio ? 'var(--space-6)' : 'var(--line-height-label)',
        paddingInline: 'var(--space-2)',
        borderRadius: 'var(--radius-chip)',
        background: v.tint,
        color: v.ink,
        border: `var(--border-width-hairline) ${dashed ? 'dashed' : 'solid'} ${v.border}`,
        fontSize: 'var(--font-size-caption)',
        fontWeight: studio ? 'var(--weight-medium)' : 'var(--weight-bold)',
        whiteSpace: 'nowrap',
        lineHeight: 1.2,
        ...style,
      }}
    >
      {ic && <Icon name={ic} size="var(--icon-sm)" />}
      {label}
    </span>
  );
}

/** The studio's badges: a plain outline for a fact, a borderless tint for a state, the brand's tint kept. */
function studioTone(v: { tint: string; ink: string; border: string }, tone: Tone) {
  if (tone === 'neutral')
    return { tint: 'transparent', ink: 'var(--text-body)', border: 'var(--border-control)' };
  if (tone === 'brand') return v;
  return { ...v, border: 'transparent' };
}
