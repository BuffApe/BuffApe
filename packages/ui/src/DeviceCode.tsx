import { Platform, Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { formatWait, useCountdown } from './countdown.ts';
import { useTextDir } from './direction.tsx';
import { TextField } from './TextField.tsx';
import { face } from './theme.ts';

/** Shows a pairing code with its countdown, for another device to enter. */
export interface DeviceCodeShowProps {
  mode: 'show';
  code: string;
  /** When the code stops working (epoch milliseconds). */
  expiresAt: number;
  /** What screen readers say for the code, given its digits spaced out: "Code 4 8 2 9 1 7". */
  codeLabel: (spaced: string) => string;
  /** The line under the code, given the time left through Intl (`09:59`) and the seconds. */
  expiresLabel: (time: string, seconds: number) => string;
  /** The line once the code has expired. */
  expiredLabel: string;
  onExpired?: () => void;
  locale: string;
  testID?: string;
}

/** A field for the code another device shows. */
export interface DeviceCodeEnterProps {
  mode: 'enter';
  /** How many digits the product's codes have. */
  length: number;
  value: string;
  /** Called with digits only, never more than `length`. */
  onChange: (value: string) => void;
  /** Called once every digit is in. */
  onComplete?: (code: string) => void;
  label: string;
  help?: string;
  /** Why the last code didn't work (expired, wrong). */
  error?: string;
  disabled?: boolean;
  testID?: string;
}

export type DeviceCodeProps = DeviceCodeShowProps | DeviceCodeEnterProps;

/** A pairing code: one device shows it with its countdown, the other enters it. */
export function DeviceCode(props: DeviceCodeProps) {
  return props.mode === 'show' ? <ShowCode {...props} /> : <EnterCode {...props} />;
}

/** Codes read in two halves: `482 917`. */
const halves = (code: string) => {
  const mid = Math.ceil(code.length / 2);
  return `${code.slice(0, mid)} ${code.slice(mid)}`;
};

function ShowCode(props: DeviceCodeShowProps) {
  const { code, expiresAt, codeLabel, expiresLabel, expiredLabel, onExpired, locale } = props;
  const textDir = useTextDir();
  const left = useCountdown(expiresAt, onExpired);
  const expired = left === 0;
  return (
    <View testID={props.testID} style={styles.box}>
      <Text
        role="img"
        accessibilityLabel={codeLabel(code.split('').join(' '))}
        {...(Platform.OS === 'web' ? { dir: 'ltr' } : {})}
        style={styles.code(expired)}
      >
        {halves(code)}
      </Text>
      <Text {...textDir} aria-live="polite" style={styles.expires}>
        {expired ? expiredLabel : expiresLabel(formatWait(left, locale), left)}
      </Text>
    </View>
  );
}

function EnterCode(props: DeviceCodeEnterProps) {
  const { length, value, onChange, onComplete, label, help, error, disabled, testID } = props;
  const change = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, length);
    onChange(digits);
    if (digits.length === length && value.length !== length) onComplete?.(digits);
  };
  return (
    <TextField
      type="code"
      label={label}
      value={value}
      onChange={change}
      {...(help ? { help } : {})}
      {...(error ? { error } : {})}
      {...(disabled ? { disabled } : {})}
      {...(testID ? { testID } : {})}
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  box: {
    alignItems: 'center' as const,
    gap: theme.space['space-2'],
    padding: theme.space['space-5'],
    borderRadius: theme.radius['radius-panel'],
    backgroundColor: theme.color['surface-sunken'],
    borderWidth: theme.border['border-width-hairline'],
    borderColor: theme.color['border-hairline'],
  },
  // An expired code stays readable but greys out, so no one reads it to the other device.
  code: (expired: boolean) => ({
    color: theme.color[expired ? 'text-disabled' : 'text-strong'],
    fontFamily: face(theme.font.mono),
    fontSize: theme.fontSize['font-size-display'],
    lineHeight: theme.lineHeight['line-height-display'],
    fontWeight: String(theme.weight['weight-bold']) as '700',
    // Spaced like capitals, so each digit reads on its own.
    letterSpacing: theme.fontSize['font-size-display'] * theme.tracking['tracking-caps'],
    textAlign: 'center' as const,
    ...(expired ? { textDecorationLine: 'line-through' as const } : {}),
  }),
  expires: {
    color: theme.color['text-muted'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-label'],
    lineHeight: theme.lineHeight['line-height-label'],
    fontWeight: String(theme.weight['weight-semibold']) as '600',
    fontVariant: ['tabular-nums' as const],
    textAlign: 'center' as const,
  },
}));
