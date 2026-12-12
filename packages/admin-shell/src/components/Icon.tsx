// Icon: an inline SVG from the static path data in icons.ts.
import type { CSSProperties } from 'react';
import { ICON_PATHS, type IconName } from './icons.ts';

/** Icons that point a direction flip right-to-left. */
const DIRECTIONAL: readonly IconName[] = [
  'arrow-left',
  'chevron-left',
  'chevron-right',
  'log-out',
  'panel-left-close',
  'panel-left-open',
];

export interface IconProps {
  name: IconName;
  size?: string;
  /** A label makes the icon meaningful to screen readers; without one it is decorative. */
  label?: string;
  strokeWidth?: number;
  mirror?: boolean;
  style?: CSSProperties;
}

export function Icon({
  name,
  size = 'var(--icon-md)',
  label,
  strokeWidth = 2,
  mirror,
  style,
}: IconProps) {
  const flip = mirror ?? DIRECTIONAL.includes(name);
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={flip ? 'ac-mirror' : undefined}
      style={{ width: size, height: size, flex: 'none', display: 'block', ...style }}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: static path data from ICON_PATHS, never input
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }}
    />
  );
}
