import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTextDir } from './direction.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { face, focusRing, type PressState } from './theme.ts';

export interface SettingRowProps {
  label: string;
  help?: string;
  icon?: IconName;
  /** The control at the end (a Switch, a value, a Button). */
  children?: ReactNode;
  /** The first row has no hairline above it. */
  first?: boolean;
  /** Makes the whole row a button that opens something; a chevron shows at the end. */
  onPress?: () => void;
  testID?: string;
}

/** A label, optional help, and the control at the end. Rows stack with hairlines between them. */
export function SettingRow({
  label,
  help,
  icon,
  children,
  first = false,
  onPress,
  testID,
}: SettingRowProps) {
  const textDir = useTextDir();
  const content = (
    <>
      {icon && <Icon name={icon} color="text-muted" />}
      <View style={styles.text}>
        <Text {...textDir} style={styles.label}>
          {label}
        </Text>
        {help ? (
          <Text {...textDir} style={styles.help}>
            {help}
          </Text>
        ) : null}
      </View>
      {children}
      {onPress && <Icon name="chevron-right" color="text-muted" />}
    </>
  );
  if (!onPress) {
    return (
      <View testID={testID} style={styles.row(first, { pressed: false })}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      role="button"
      testID={testID}
      onPress={onPress}
      style={(state) => styles.row(first, state as PressState)}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: (first: boolean, state: PressState) => ({
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-4'],
    minHeight: theme.size.target,
    paddingVertical: theme.space['space-3'],
    borderTopWidth: first ? 0 : theme.border['border-width-hairline'],
    borderTopColor: theme.color['border-hairline'],
    backgroundColor: state.hovered
      ? theme.color['surface-hover']
      : (theme.color['surface-card'] ?? 'transparent'),
    ...focusRing(theme, state.focused),
  }),
  text: { flex: 1, minWidth: 0, gap: 2 },
  label: {
    color: theme.color['text-strong'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body'],
    lineHeight: theme.lineHeight['line-height-body'],
    fontWeight: String(theme.weight['weight-semibold']) as '600',
  },
  help: {
    color: theme.color['text-muted'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body-sm'],
    lineHeight: theme.lineHeight['line-height-body-sm'],
  },
}));
