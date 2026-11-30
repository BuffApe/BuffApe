// Banner: one message that applies to the whole page.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';
import type { IconName } from './icons.ts';
import { toneVars } from './tone.ts';

const BANNER_ICON: Record<string, IconName> = {
  info: 'info',
  success: 'circle-check',
  attention: 'triangle-alert',
  error: 'circle-alert',
  neutral: 'info',
};

export interface BannerProps {
  tone?: 'info' | 'success' | 'attention' | 'error' | 'neutral';
  icon?: IconName;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  style?: CSSProperties;
}

/** One message that applies to the whole page. */
export function Banner({
  tone = 'info',
  icon,
  title,
  children,
  action,
  onDismiss,
  dismissLabel,
  style,
}: BannerProps) {
  const t = useT();
  const v = toneVars(tone);
  return (
    <div
      role={tone === 'error' || tone === 'attention' ? 'alert' : 'status'}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 'var(--space-3)',
        padding: 'var(--space-3) var(--space-4)',
        background: v.tint,
        border: `var(--border-width-hairline) solid ${v.border}`,
        borderRadius: 'var(--radius-panel)',
        color: 'var(--text-body)',
        ...style,
      }}
    >
      <span style={{ color: v.ink, paddingBlockStart: 'var(--space-1)' }}>
        <Icon name={icon ?? BANNER_ICON[tone] ?? 'info'} />
      </span>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-1)',
        }}
      >
        {title && (
          <strong
            style={{
              color: v.ink,
              fontSize: 'var(--font-size-body)',
              lineHeight: 'var(--line-height-body)',
            }}
          >
            {title}
          </strong>
        )}
        {children && (
          <div
            style={{
              fontSize: 'var(--font-size-body-sm)',
              lineHeight: 'var(--line-height-body-sm)',
            }}
          >
            {children}
          </div>
        )}
      </div>
      {action}
      {onDismiss && (
        <IconButton
          icon="x"
          label={dismissLabel ?? t('admin.common.dismiss')}
          size="sm"
          onClick={onDismiss}
        />
      )}
    </div>
  );
}
