import { hiddenTextColor, minimumTouchTarget } from '@buffcore/tokens';
import { type CSSProperties, useId, useState } from 'react';
import { Platform, Text, TextInput, type TextInputProps, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTextDir } from './direction.tsx';
import { Icon } from './Icon.tsx';
import { face, useTheme } from './theme.ts';

export type TextFieldType = 'text' | 'email' | 'password' | 'new-password' | 'code';

const quietWebLabel: CSSProperties = {
  position: 'absolute',
  color: hiddenTextColor,
  maxWidth: '100%',
  overflow: 'hidden',
  pointerEvents: 'none',
};

/** Keyboard, autofill and capitalization for each kind of field. */
const KINDS: Record<TextFieldType, TextInputProps> = {
  text: {},
  email: {
    inputMode: 'email',
    autoComplete: 'email',
    textContentType: 'emailAddress',
    autoCapitalize: 'none',
    autoCorrect: false,
  },
  password: {
    secureTextEntry: true,
    autoComplete: 'current-password',
    textContentType: 'password',
    autoCapitalize: 'none',
  },
  'new-password': {
    secureTextEntry: true,
    autoComplete: 'new-password',
    textContentType: 'newPassword',
    autoCapitalize: 'none',
  },
  code: {
    inputMode: 'numeric',
    autoComplete: 'one-time-code',
    textContentType: 'oneTimeCode',
    autoCorrect: false,
  },
};

export interface TextFieldProps {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  /** Called when the person presses Enter or the keyboard's done key (single line only). */
  onSubmit?: () => void;
  placeholder?: string;
  type?: TextFieldType;
  variant?: 'quiet' | 'pill';
  multiline?: boolean;
  rows?: number;
  help?: string;
  error?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  testID?: string;
}

/** One labeled input, with help or an error below it. */
export function TextField({
  label,
  value,
  onChange,
  onSubmit,
  placeholder,
  type = 'text',
  variant,
  multiline = false,
  rows = 3,
  help,
  error,
  disabled = false,
  autoFocus,
  testID,
}: TextFieldProps) {
  const [focus, setFocus] = useState(false);
  const inputId = useId();
  const quiet = variant === 'quiet';
  const quietWeb = quiet && Platform.OS === 'web';
  const theme = useTheme();
  // The label and note take the layout direction; what the person types keeps the browser's guess.
  const textDir = useTextDir();
  const note = error ?? help;
  return (
    <View style={styles.field}>
      {quietWeb ? (
        <label {...textDir} htmlFor={inputId} style={quietWebLabel}>
          {label}
        </label>
      ) : (
        <Text
          {...textDir}
          accessible={quiet ? true : undefined}
          style={quiet ? styles.hiddenLabel : styles.label}
        >
          {label}
        </Text>
      )}
      <TextInput
        {...KINDS[type]}
        testID={testID}
        nativeID={quietWeb ? inputId : undefined}
        accessibilityLabel={quietWeb ? undefined : label}
        {...(note ? { accessibilityHint: note } : {})}
        aria-invalid={Boolean(error)}
        aria-disabled={disabled}
        value={value}
        onChangeText={onChange}
        {...(onSubmit && !multiline ? { onSubmitEditing: onSubmit } : {})}
        placeholder={placeholder}
        placeholderTextColor={theme.color['text-muted']}
        editable={!disabled}
        multiline={multiline}
        numberOfLines={multiline ? rows : 1}
        autoFocus={autoFocus}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        style={styles.input(variant, focus, Boolean(error), disabled, multiline ? rows : 0)}
      />
      {note ? (
        <View style={styles.note}>
          {error ? <Icon name="circle-alert" size="sm" color="error-ink" /> : null}
          <Text {...textDir} style={styles.noteText(Boolean(error))}>
            {note}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  field: { gap: theme.space['space-2'] },
  label: {
    color: theme.color['text-strong'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-label'],
    lineHeight: theme.lineHeight['line-height-label'],
    fontWeight: String(theme.weight['weight-semibold']) as '600',
  },
  hiddenLabel: {
    position: 'absolute',
    color: hiddenTextColor,
  },
  input: (
    variant: TextFieldProps['variant'],
    focus: boolean,
    error: boolean,
    disabled: boolean,
    rows: number,
  ) => {
    const quiet = variant === 'quiet';
    const ring = focus || error;
    const pad = theme.space['space-2'];
    const target = Math.max(minimumTouchTarget, theme.size.target / theme.scale);
    const focusWidth = variant === 'pill' ? theme.border['focus-ring-width'] : 3;
    const height = rows
      ? rows * theme.lineHeight['line-height-body'] + 2 * pad
      : theme.size['control-md'];
    return {
      minHeight: variant ? Math.max(target, height) : height,
      ...(variant ? { minWidth: target } : {}),
      paddingVertical: pad,
      paddingHorizontal: theme.space['space-3'],
      // A pill-shaped control (Soft) would clip a text area's first line: it takes the panel's radius.
      borderRadius:
        theme.radius[variant === 'pill' ? 'radius-pill' : rows ? 'radius-panel' : 'radius-control'],
      borderWidth: quiet
        ? 0
        : theme.border[ring ? 'border-width-selected' : 'border-width-control'],
      borderColor: theme.color[error ? 'error-solid' : focus ? 'brand-solid' : 'border-control'],
      backgroundColor: theme.color[quiet || disabled ? 'surface-sunken' : 'surface-page'],
      color: theme.color[disabled ? 'text-disabled' : 'text-strong'],
      fontFamily: face(theme.font.body),
      fontSize: theme.fontSize['font-size-body'],
      lineHeight: theme.lineHeight['line-height-body'],
      textAlignVertical: rows ? ('top' as const) : ('center' as const),
      // A quiet field shows its state with an outline and keeps its border at zero.
      outlineStyle: 'solid' as const,
      outlineWidth: quiet && ring ? theme.border['focus-ring-width'] : 0,
      outlineColor: quiet && ring ? theme.color[error ? 'error-solid' : 'focus-ring'] : undefined,
      ...(focus && !quiet
        ? { boxShadow: `0 0 0 ${focusWidth}px ${theme.color['brand-tint-strong']}` }
        : {}),
    };
  },
  note: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-1'],
  },
  noteText: (error: boolean) => ({
    flexShrink: 1,
    color: theme.color[error ? 'error-ink' : 'text-muted'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-label'],
    lineHeight: theme.lineHeight['line-height-label'],
  }),
}));
