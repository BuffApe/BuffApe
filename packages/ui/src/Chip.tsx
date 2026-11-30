import { Text, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon, type IconName } from './Icon.tsx';
import { face, type Tone, toneTokens, useTheme } from './theme.ts';

export interface ChipProps {
  tone?: Tone;
  icon?: IconName;
  /** A solid fill instead of a tint. */
  solid?: boolean;
  size?: 'sm' | 'md';
  children: string;
}

/** A short fact or status. Status colors always come with an icon or a word. */
export function Chip({ tone = 'neutral', icon, solid = false, size = 'md', children }: ChipProps) {
  const t = toneTokens(tone);
  const theme = useTheme();
  const fg = solid ? t.on : t.ink;
  // The colors are drawn here, from the theme, not in the stylesheet. On the web, Unistyles gives
  // every style that comes out the same in the theme it first draws one shared class, and later
  // themes redraw that class from the first style only. A theme whose ink and on-solid colors
  // match in light (a product theme) made the solid chip's label share the tinted one's class, and in dark
  // it read the ink on the solid fill. Inline colors cannot be shared. Icons do the same.
  const fill = {
    backgroundColor: solid
      ? theme.color[t.solid]
      : (theme.color['surface-card'] ?? theme.color[t.tint]),
    borderColor: solid ? 'transparent' : theme.color[t.border],
  };
  return (
    <View style={[styles.chip(size), fill]}>
      {icon && <Icon name={icon} size="sm" color={fg} />}
      <Text style={[styles.label(size), { color: theme.color[fg] }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  chip: (size: 'sm' | 'md') => {
    return {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      alignSelf: 'flex-start' as const,
      gap: theme.space['space-1'],
      // The design system's chip heights (22 and 28): there is no token for them.
      minHeight: size === 'sm' ? 22 : 28,
      paddingHorizontal: theme.space[size === 'sm' ? 'space-2' : 'space-3'],
      borderRadius: theme.radius['radius-chip'],
      borderWidth: theme.border['border-width-hairline'],
    };
  },
  label: (size: 'sm' | 'md') => {
    return {
      fontFamily: face(theme.font.body),
      fontSize: theme.fontSize[size === 'sm' ? 'font-size-caption' : 'font-size-label'],
      lineHeight: theme.lineHeight[size === 'sm' ? 'line-height-caption' : 'line-height-label'],
      fontWeight: String(theme.weight['weight-semibold']) as '600',
    };
  },
}));
