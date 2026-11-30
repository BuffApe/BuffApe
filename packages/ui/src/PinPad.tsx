import { Pressable, Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { formatWait, useCountdown } from './countdown.ts';
import { useTextDir } from './direction.tsx';
import { Icon } from './Icon.tsx';
import { face, focusRing, type PressState } from './theme.ts';

/** `wrong`: the last PIN wasn't it. `locked`: too many tries; the keys wait until `lockedUntil`. */
export type PinPadState = 'ready' | 'checking' | 'wrong' | 'locked';

export interface PinPadLabels {
  /** Said for the dots: "2 of 4 digits entered". */
  entered: (count: number, length: number) => string;
  /** The delete key's name. */
  delete: string;
  /** Shown in the `wrong` state. */
  wrong?: string;
  /** Shown while locked, given the wait through Intl (`00:30`) and the seconds. */
  locked?: (time: string, seconds: number) => string;
}

export interface PinPadProps {
  /** How many digits the product's PINs have. */
  length: number;
  value: string;
  /** Called with the new value; a full PIN is the caller's to check. */
  onChange: (value: string) => void;
  state?: PinPadState;
  /** When a lock ends (epoch milliseconds); `onUnlocked` runs then. */
  lockedUntil?: number;
  onUnlocked?: () => void;
  labels: PinPadLabels;
  locale: string;
  testID?: string;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'] as const;

/** Enter a PIN: dots for the digits so far, and a keypad. Never red: a wrong PIN is a gentle note. */
export function PinPad({
  length,
  value,
  onChange,
  state = 'ready',
  lockedUntil,
  onUnlocked,
  labels,
  locale,
  testID,
}: PinPadProps) {
  const textDir = useTextDir();
  const wait = useCountdown(state === 'locked' ? lockedUntil : undefined, onUnlocked);
  const off = state === 'locked' || state === 'checking';
  const digit = new Intl.NumberFormat(locale, { useGrouping: false });
  const press = (key: string) => {
    if (off) return;
    if (key === 'del') onChange(value.slice(0, -1));
    else if (value.length < length) onChange(value + key);
  };
  const note =
    state === 'locked'
      ? labels.locked?.(formatWait(wait, locale), wait)
      : state === 'wrong'
        ? labels.wrong
        : undefined;
  return (
    <View testID={testID} style={styles.pad}>
      <View
        role="img"
        accessibilityLabel={labels.entered(value.length, length)}
        style={styles.dots}
      >
        {Array.from({ length }, (_, i) => i).map((place) => (
          <View key={place} style={styles.dot(place < value.length)} />
        ))}
      </View>
      {note ? (
        <Text {...textDir} role="alert" style={styles.note}>
          {note}
        </Text>
      ) : null}
      <View style={styles.keys}>
        {KEYS.map((key) =>
          key ? (
            <Pressable
              key={key}
              role="button"
              accessibilityLabel={key === 'del' ? labels.delete : digit.format(Number(key))}
              disabled={off}
              aria-disabled={off}
              onPress={() => press(key)}
              style={(s) => styles.key(s as PressState, off)}
            >
              {key === 'del' ? (
                <Icon name="delete" color={off ? 'text-disabled' : 'text-strong'} />
              ) : (
                <Text style={styles.keyText(off)}>{digit.format(Number(key))}</Text>
              )}
            </Pressable>
          ) : (
            <View key="gap" style={styles.gap} />
          ),
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  pad: { alignItems: 'center' as const, gap: theme.space['space-4'] },
  dots: { flexDirection: 'row' as const, gap: theme.space['space-3'] },
  // The design system's PIN dot: a 14 ring, filled once its digit is in (no token for the size).
  dot: (filled: boolean) => ({
    width: 14,
    height: 14,
    borderRadius: theme.radius['radius-pill'],
    borderWidth: 2,
    borderColor: theme.color['border-strong'],
    backgroundColor: filled ? theme.color['text-strong'] : 'transparent',
  }),
  note: {
    color: theme.color['attention-ink'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body-sm'],
    lineHeight: theme.lineHeight['line-height-body-sm'],
    fontWeight: String(theme.weight['weight-semibold']) as '600',
    textAlign: 'center' as const,
  },
  // Three columns, at most 260 wide (the design system's keypad).
  keys: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    justifyContent: 'space-between' as const,
    rowGap: theme.space['space-2'],
    // A keypad reads 1 2 3 from the left in every language.
    direction: 'ltr' as const,
    width: 260 * theme.scale,
    maxWidth: '100%' as const,
  },
  key: (state: PressState, off: boolean) => ({
    width: '31%' as const,
    minHeight: Math.max(theme.size['control-lg'], theme.size.target),
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderRadius: theme.radius['radius-control'],
    borderWidth: theme.border['border-width-control'],
    borderColor: theme.color[off ? 'border-control' : 'border-default'],
    backgroundColor:
      theme.color[
        off
          ? 'surface-sunken'
          : state.pressed
            ? 'surface-pressed'
            : state.hovered
              ? 'surface-hover'
              : 'surface-page'
      ],
    ...focusRing(theme, state.focused),
  }),
  gap: { width: '31%' as const },
  keyText: (off: boolean) => ({
    color: theme.color[off ? 'text-disabled' : 'text-strong'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-heading-3'],
    lineHeight: theme.lineHeight['line-height-heading-3'],
    fontWeight: String(theme.weight['weight-semibold']) as '600',
    fontVariant: ['tabular-nums' as const],
  }),
}));
