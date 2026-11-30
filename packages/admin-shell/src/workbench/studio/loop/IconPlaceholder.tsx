// The app icon before there is a file: the first letter of the product's name on its brand colour.
// Drawn in the page for display only; no file is written.
import { useT } from '@buffcore/i18n/react';

/** Black or white, whichever reads better on a `#rrggbb` colour. */
export function readableOn(color: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m?.[1]) return 'var(--brand-on-solid)';
  const n = Number.parseInt(m[1], 16);
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return lum > 0.179 ? '#000000' : '#ffffff';
}

/** The first letter of a name, in capitals; a blank name draws a dot. */
export function iconLetter(name: string): string {
  return Array.from(name.trim())[0]?.toLocaleUpperCase() ?? '•';
}

export function IconPlaceholder({
  name,
  color,
  size = '8rem',
}: {
  name: string;
  /** The brand colour as `#rrggbb`; without it the studio's own brand colour stands in. */
  color?: string;
  size?: string;
}) {
  const t = useT();
  const letter = iconLetter(name);
  return (
    <span
      role="img"
      aria-label={t('studio.start.icon.letter', { letter })}
      translate="no"
      style={{
        flex: 'none',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        inlineSize: size,
        blockSize: size,
        borderRadius: 'var(--radius-panel)',
        background: color ?? 'var(--brand-solid)',
        color: color ? readableOn(color) : 'var(--brand-on-solid)',
        fontFamily: 'var(--font-display)',
        fontSize: `calc(${size} * 0.5)`,
        fontWeight: 'var(--weight-heading)',
        lineHeight: 1,
      }}
    >
      {letter}
    </span>
  );
}
