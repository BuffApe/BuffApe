import type { ColorToken, ProductColorToken } from '@buffcore/tokens';
import { Text as NativeText, type TextProps as NativeTextProps, Platform } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { type TextVariant, textColor, typeStyle } from './theme.ts';

export type { TextVariant };

export interface TextProps extends Omit<NativeTextProps, 'style' | 'role'> {
  variant?: TextVariant;
  /** Defaults: `text-strong` for headings and titles, `text-body` otherwise. */
  color?: ColorToken | ProductColorToken;
  weight?: 'regular' | 'medium' | 'semibold' | 'bold';
  align?: 'center';
  /** Use the theme's mono family with the selected variant's size and weight. */
  mono?: boolean;
  /** Use equal-width digits when the font supports them. */
  tabular?: boolean;
  /** Web only. Unset, the browser guesses from the first letter, right for user content; for interface text spread `useTextDir()`. */
  dir?: 'ltr' | 'rtl';
}

const LEVELS: Partial<Record<TextVariant, number>> = {
  display: 1,
  'heading-1': 1,
  'heading-2': 2,
  'heading-3': 3,
};

/** Text in one of the theme's type styles. It wraps; it is never cut off. */
export function Text({
  variant = 'body',
  color,
  weight,
  align,
  mono,
  tabular,
  ...rest
}: TextProps) {
  const level = LEVELS[variant];
  const heading = level !== undefined || variant === 'title';
  return (
    <NativeText
      {...rest}
      {...(level ? { role: 'heading' as const, 'aria-level': level } : {})}
      style={styles.text(
        variant,
        color ?? (heading ? 'text-strong' : 'text-body'),
        weight,
        align,
        mono,
        tabular,
      )}
    />
  );
}

const styles = StyleSheet.create((theme) => ({
  text: (
    variant: TextVariant,
    color: NonNullable<TextProps['color']>,
    weight: TextProps['weight'],
    align: TextProps['align'],
    mono: TextProps['mono'],
    tabular: TextProps['tabular'],
  ) => ({
    ...typeStyle(theme, variant, mono),
    color: textColor(theme, color),
    ...(weight ? { fontWeight: String(theme.weight[`weight-${weight}`]) as '400' } : {}),
    ...(align ? { textAlign: align } : {}),
    ...(tabular ? tabularStyle : {}),
  }),
}));

const tabularStyle =
  Platform.OS === 'web'
    ? { fontVariantNumeric: 'tabular-nums' }
    : { fontVariant: ['tabular-nums' as const] };
