import { Pressable, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { focusRing, type PressState } from './theme.ts';

export interface SwitchProps {
  on?: boolean;
  onChange?: (on: boolean) => void;
  /** Said by screen readers; usually the SettingRow's label. */
  label: string;
  disabled?: boolean;
  testID?: string;
}

/** On or off, applied at once. */
export function Switch({ on = false, onChange, label, disabled = false, testID }: SwitchProps) {
  return (
    <Pressable
      role="switch"
      testID={testID}
      aria-checked={on}
      accessibilityLabel={label}
      disabled={disabled}
      aria-disabled={disabled}
      onPress={() => onChange?.(!on)}
      style={(state) => styles.hit((state as PressState).focused)}
    >
      <View style={styles.track(on, disabled)}>
        <View style={styles.thumb(on, disabled)} />
      </View>
    </Pressable>
  );
}

// The design system's switch geometry: a 52 by 30 track and a 22 thumb (no tokens for these).
// Disabled, it turns grey (a muted track, no brand) and keeps its edge and thumb at 3:1: the
// thumb's place still says on or off.
const styles = StyleSheet.create((theme) => ({
  hit: (focused: boolean | undefined) => ({
    width: 52,
    minHeight: theme.size['control-md'],
    justifyContent: 'center' as const,
    borderRadius: theme.radius['radius-chip'],
    ...focusRing(theme, focused),
  }),
  track: (on: boolean, disabled: boolean) => ({
    width: 52,
    height: 30,
    borderRadius: theme.radius['radius-pill'],
    borderWidth: theme.border['border-width-control'],
    borderColor: theme.color[on && !disabled ? 'brand-solid' : 'border-control'],
    backgroundColor:
      theme.color[disabled ? 'surface-pressed' : on ? 'brand-solid' : 'surface-sunken'],
  }),
  thumb: (on: boolean, disabled: boolean) => ({
    position: 'absolute' as const,
    top: 2.5,
    start: on ? 24 : 2.5,
    width: 22,
    height: 22,
    borderRadius: theme.radius['radius-pill'],
    backgroundColor: theme.color[on && !disabled ? 'brand-on-solid' : 'border-control'],
  }),
}));
