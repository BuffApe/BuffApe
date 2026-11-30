import { Pressable, Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTextDir } from './direction.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { face, focusRing, type PressState } from './theme.ts';

export interface BigChoiceProps {
  icon: IconName;
  title: string;
  /** One line under the title. */
  sub?: string;
  onPress?: () => void;
  testID?: string;
}

/** A large tappable choice: an icon, a title and one line. Stack a few for a first-run choice. */
export function BigChoice({ icon, title, sub, onPress, testID }: BigChoiceProps) {
  const textDir = useTextDir();
  return (
    <Pressable
      role="button"
      testID={testID}
      onPress={onPress}
      style={(state) => styles.choice(state as PressState)}
    >
      <View style={styles.tile}>
        <Icon name={icon} size="lg" color="brand-ink" />
      </View>
      <View style={styles.text}>
        <Text {...textDir} style={styles.title}>
          {title}
        </Text>
        {sub ? (
          <Text {...textDir} style={styles.sub}>
            {sub}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron-right" color="text-subtle" />
    </Pressable>
  );
}

const styles = StyleSheet.create((theme) => ({
  choice: (state: PressState) => ({
    alignSelf: 'stretch' as const,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-4'],
    // Half again the touch target: the choice is the screen's whole question.
    minHeight: theme.size.target * 1.5,
    paddingVertical: theme.space['space-4'],
    paddingHorizontal: theme.space['space-5'],
    backgroundColor: state.pressed
      ? theme.color['surface-pressed']
      : state.hovered
        ? theme.color['surface-hover']
        : (theme.color['surface-card'] ?? theme.color['surface-page']),
    // A panel: outlined or raised, as the theme's surfaces are.
    borderWidth: theme.border['border-width-panel'],
    borderColor: theme.color['border-hairline'],
    borderRadius: theme.radius['radius-panel'],
    boxShadow: theme.shadow['shadow-panel'],
    ...focusRing(theme, state.focused),
  }),
  // The icon sits on a brand-tinted tile as tall as a touch target.
  tile: {
    width: theme.size.target,
    height: theme.size.target,
    borderRadius: theme.radius['radius-control'],
    backgroundColor: theme.color['brand-tint'],
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: {
    color: theme.color['text-strong'],
    fontFamily: face(theme.font.display),
    fontSize: theme.fontSize['font-size-title'],
    lineHeight: theme.lineHeight['line-height-title'],
    fontWeight: String(theme.weight['weight-heading']) as '700',
  },
  sub: {
    color: theme.color['text-muted'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body'],
    lineHeight: theme.lineHeight['line-height-body'],
  },
}));
