import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTextDir } from './direction.tsx';
import { face } from './theme.ts';

export interface TopBarProps {
  /** Before the title, e.g. a back IconButton. */
  leading?: ReactNode;
  eyebrow?: string;
  /** Where am I. A level-2 heading, so the screen's own `heading-1` stays the page's only h1. Without it the bar has no heading. */
  title?: string;
  center?: ReactNode;
  /** IconButtons at the end. */
  actions?: ReactNode;
  /** The row's width: the whole window, the page's reading width, or its narrow page. */
  width?: 'full' | 'reading' | 'narrow';
}

/** Where am I: the title, with chrome actions at the end. */
export function TopBar({ leading, eyebrow, title, center, actions, width = 'full' }: TopBarProps) {
  const textDir = useTextDir();
  return (
    <View role="banner" style={styles.bar}>
      <View
        style={[
          styles.barRow,
          width === 'reading' ? styles.barReading : width === 'narrow' ? styles.barNarrow : null,
        ]}
      >
        {leading && <View style={styles.row}>{leading}</View>}
        {eyebrow || title ? (
          <View style={styles.titles(Boolean(center))}>
            {eyebrow ? (
              <Text {...textDir} style={styles.eyebrow}>
                {eyebrow}
              </Text>
            ) : null}
            {title ? (
              <Text
                role="heading"
                aria-level={2}
                {...textDir}
                style={styles.title}
                numberOfLines={2}
              >
                {title}
              </Text>
            ) : null}
          </View>
        ) : null}
        {center && <View style={styles.center}>{center}</View>}
        {actions && <View style={styles.actions}>{actions}</View>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  bar: {
    backgroundColor: theme.color['surface-page'],
    borderBottomWidth: theme.border['border-width-hairline'],
    borderBottomColor: theme.color['border-hairline'],
  },
  barRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-4'],
    minHeight: theme.size['height-top-bar'],
    paddingHorizontal: theme.space['space-4'],
  },
  barReading: {
    width: '100%' as const,
    maxWidth: theme.size['width-page'],
    alignSelf: 'center' as const,
  },
  barNarrow: {
    width: '100%' as const,
    maxWidth: 600,
    alignSelf: 'center' as const,
  },
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-2'],
  },
  titles: (center: boolean) => ({ flexGrow: center ? 0 : 1, flexShrink: 1, minWidth: 0 }),
  eyebrow: {
    color: theme.color['text-muted'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-caption'],
    lineHeight: theme.lineHeight['line-height-caption'],
    fontWeight: String(theme.weight['weight-semibold']) as '600',
  },
  title: {
    color: theme.color['text-strong'],
    fontFamily: face(theme.font.display),
    fontSize: theme.fontSize['font-size-title'],
    lineHeight: theme.lineHeight['line-height-title'],
    fontWeight: String(theme.weight['weight-heading']) as '700',
  },
  center: {
    flex: 1,
    flexDirection: 'row' as const,
    justifyContent: 'center' as const,
    minWidth: 0,
  },
  actions: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-1'],
    marginStart: 'auto' as const,
  },
}));
