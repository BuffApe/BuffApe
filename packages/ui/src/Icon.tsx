import type { ColorToken } from '@buffcore/tokens';
import { type ComponentType, createElement } from 'react';
import Svg, { Circle, Ellipse, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';
import { useDirection } from './direction.tsx';
import { ICONS, type IconName, VIEWBOX } from './icons.ts';
import { useTheme } from './theme.ts';

export type { IconName };

const ELEMENTS = {
  path: Path,
  circle: Circle,
  rect: Rect,
  line: Line,
  polyline: Polyline,
  polygon: Polygon,
  ellipse: Ellipse,
} as unknown as Record<
  'path' | 'circle' | 'rect' | 'line' | 'polyline' | 'polygon' | 'ellipse',
  ComponentType<Record<string, string | number>>
>;

/** Icons that point a direction; they mirror right-to-left. */
export const DIRECTIONAL: readonly IconName[] = [
  'arrow-left',
  'arrow-right',
  'chevron-left',
  'chevron-right',
  'arrow-up-right',
  'log-out',
  'external-link',
];

export interface IconProps {
  name: IconName;
  /** `icon-sm` 16, `icon-md` 20, `icon-lg` 24 (the theme's sizes). */
  size?: 'sm' | 'md' | 'lg';
  color?: ColorToken;
  /** Give a label only when the icon stands alone and means something; otherwise it is hidden. */
  label?: string;
  strokeWidth?: number;
  /** Flip right-to-left. Directional icons mirror by default. */
  mirror?: boolean;
}

/**
 * A Lucide outline icon (react-native-svg), drawn in a color token. A brand mark is filled: in the
 * token where it says `currentColor`, in its own colors where its owner's rules fix them.
 */
export function Icon({
  name,
  size = 'md',
  color = 'text-strong',
  label,
  strokeWidth = 2,
  mirror = DIRECTIONAL.includes(name),
}: IconProps) {
  // SVG attributes can't read CSS variables, so icons take resolved colors from the theme.
  const theme = useTheme();
  const dir = useDirection();
  const flip = mirror && dir === 'rtl';
  const px = theme.size[`icon-${size}`];
  return (
    <Svg
      viewBox={VIEWBOX[name] ?? '0 0 24 24'}
      width={px}
      height={px}
      fill="none"
      stroke={theme.color[color]}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { 'aria-label': label, role: 'img' as const } : { 'aria-hidden': true })}
      style={flip ? { transform: [{ scaleX: -1 }] } : undefined}
    >
      {(
        ICONS[name] as readonly (readonly [
          keyof typeof ELEMENTS,
          Record<string, string | number>,
        ])[]
      ).map(([tag, attrs], i) =>
        createElement(ELEMENTS[tag], {
          key: i,
          ...attrs,
          ...(attrs.fill === 'currentColor' ? { fill: theme.color[color] } : {}),
        }),
      )}
    </Svg>
  );
}
