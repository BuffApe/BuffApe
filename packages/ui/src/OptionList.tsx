import { Platform, Pressable, Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTextDir } from './direction.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { face, focusRing, type PressState } from './theme.ts';

export interface Option {
  id: string;
  label: string;
  /** A second line, e.g. the language's name in the reader's language. */
  sub?: string;
  icon?: IconName;
  /** The label's language (a language's own name), so the web renders it with the right font. */
  lang?: string;
}

export interface OptionListProps {
  options: readonly Option[];
  selected?: string;
  onSelect?: (id: string) => void;
  /** Names the group for screen readers. */
  label: string;
  columns?: number;
  testID?: string;
}

/** Pick one from a short list: a language, a display mode. It is also the LanguagePicker. */
export function OptionList({
  options,
  selected,
  onSelect,
  label,
  columns = 1,
  testID,
}: OptionListProps) {
  // The words take the reading direction (and, when they have one, their language): see useTextDir.
  const text = useTextDir();
  return (
    <View role="radiogroup" accessibilityLabel={label} testID={testID} style={styles.list(columns)}>
      {options.map((option) => {
        const on = option.id === selected;
        const lang = Platform.OS === 'web' && option.lang ? { lang: option.lang } : {};
        return (
          <Pressable
            key={option.id}
            role="radio"
            aria-checked={on}
            onPress={() => onSelect?.(option.id)}
            style={(state) => styles.option(on, state as PressState, columns)}
          >
            {option.icon && <Icon name={option.icon} />}
            <View style={styles.text}>
              <Text {...text} {...lang} style={styles.label}>
                {option.label}
              </Text>
              {option.sub ? (
                <Text {...text} style={styles.sub}>
                  {option.sub}
                </Text>
              ) : null}
            </View>
            <View style={styles.radio(on)}>{on ? <View style={styles.dot} /> : null}</View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  // One column stretches each option to the full width; more columns wrap into rows.
  list: (columns: number) =>
    columns > 1
      ? { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: theme.space['space-2'] }
      : { flexDirection: 'column' as const, gap: theme.space['space-2'] },
  option: (on: boolean, state: PressState, columns: number) => ({
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.space['space-3'],
    minHeight: theme.size['control-lg'],
    paddingVertical: theme.space['space-2'],
    paddingHorizontal: theme.space['space-4'],
    ...(columns > 1
      ? { flexBasis: `${Math.floor(100 / columns) - 2}%` as `${number}%`, flexGrow: 1 }
      : {}),
    backgroundColor:
      theme.color[
        on
          ? 'surface-selected'
          : state.pressed
            ? 'surface-pressed'
            : state.hovered
              ? 'surface-hover'
              : 'surface-page'
      ],
    borderWidth: theme.border[on ? 'border-width-selected' : 'border-width-control'],
    borderColor: theme.color[on ? 'brand-solid' : 'border-control'],
    // Keep the box the same size when the border thickens.
    margin: on ? 0 : theme.border['border-width-selected'] - theme.border['border-width-control'],
    borderRadius: theme.radius['radius-control'],
    ...focusRing(theme, state.focused),
  }),
  text: { flex: 1, minWidth: 0 },
  label: {
    color: theme.color['text-strong'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body'],
    lineHeight: theme.lineHeight['line-height-body'],
    fontWeight: String(theme.weight['weight-semibold']) as '600',
  },
  sub: {
    color: theme.color['text-muted'],
    fontFamily: face(theme.font.body),
    fontSize: theme.fontSize['font-size-body-sm'],
    lineHeight: theme.lineHeight['line-height-body-sm'],
  },
  // The design system's radio mark: a 20 ring with a 10 dot (no tokens for these).
  radio: (on: boolean) => ({
    width: 20,
    height: 20,
    borderRadius: theme.radius['radius-pill'],
    borderWidth: 2,
    borderColor: theme.color[on ? 'brand-solid' : 'border-control'],
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  }),
  dot: {
    width: 10,
    height: 10,
    borderRadius: theme.radius['radius-pill'],
    backgroundColor: theme.color['brand-solid'],
  },
}));
