import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { IconButton } from './Button.tsx';
import { useTextDir } from './direction.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { face, type Tone, toneTokens, useTheme } from './theme.ts';

const ICONS: Partial<Record<Tone, IconName>> = {
  info: 'info',
  success: 'circle-check',
  attention: 'triangle-alert',
  error: 'circle-alert',
};

export interface BannerProps {
  tone?: Tone;
  icon?: IconName;
  title?: string;
  children?: ReactNode;
  /** One action, e.g. a small Button. */
  action?: ReactNode;
  onDismiss?: () => void;
  /** Required with `onDismiss`: what screen readers say for the close button. */
  dismissLabel?: string;
}

/** One message that applies to the whole page (an error, maintenance, a hold). */
export function Banner({
  tone = 'info',
  icon,
  title,
  children,
  action,
  onDismiss,
  dismissLabel = '',
}: BannerProps) {
  const t = toneTokens(tone);
  const { color } = useTheme();
  const urgent = tone === 'error' || tone === 'attention';
  const textDir = useTextDir();
  return (
    <View
      role={urgent ? 'alert' : 'status'}
      aria-live={urgent ? 'assertive' : 'polite'}
      // As in Chip, keep tone colors distinct when they match in one mode and diverge in another.
      style={[
        styles.banner,
        { backgroundColor: color['surface-card'] ?? color[t.tint], borderColor: color[t.border] },
      ]}
    >
      <View style={styles.icon}>
        <Icon name={icon ?? ICONS[tone] ?? 'info'} color={t.ink} />
      </View>
      <View style={styles.body}>
        {title ? (
          <Text {...textDir} style={[styles.title, { color: color[t.ink] }]}>
            {title}
          </Text>
        ) : null}
        {typeof children === 'string' ? (
          <Text {...textDir} style={styles.text}>
            {children}
          </Text>
        ) : (
          children
        )}
      </View>
      {action}
      {onDismiss && <IconButton icon="x" label={dismissLabel} size="sm" onPress={onDismiss} />}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  banner: {
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    gap: theme.space['space-3'],
    paddingVertical: theme.space['space-3'],
    paddingHorizontal: theme.space['space-4'],
    borderWidth: theme.border['border-width-hairline'],
    borderRadius: theme.radius['radius-panel'],
  },
  icon: { paddingTop: 2 },
  body: { flex: 1, minWidth: 0, gap: 2 },
  title: {
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body'],
    lineHeight: theme.lineHeight['line-height-body'],
    fontWeight: String(theme.weight['weight-bold']) as '700',
  },
  text: {
    color: theme.color['text-body'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body-sm'],
    lineHeight: theme.lineHeight['line-height-body-sm'],
  },
}));
