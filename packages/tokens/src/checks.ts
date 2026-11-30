import {
  type ColorToken,
  colorTokens,
  easingTokens,
  fontTokens,
  modes,
  numberTokens,
  optionalColorTokens,
  scripts,
  shadowTokens,
} from './semantic.ts';
import type { Colors, ContrastCheck, Theme, ThemeAllowance } from './theme.ts';

/** Text and the grounds it sits on, as each token's usage note names them. */
const textOn: [ColorToken, (keyof Colors)[]][] = [
  [
    'text-strong',
    [
      'surface-canvas',
      'surface-page',
      'surface-panel',
      'surface-card',
      'surface-sunken',
      'surface-hover',
      'surface-selected',
      'surface-overlay',
    ],
  ],
  [
    'text-body',
    [
      'surface-canvas',
      'surface-page',
      'surface-panel',
      'surface-card',
      'surface-sunken',
      'surface-hover',
      'surface-selected',
      'surface-overlay',
    ],
  ],
  [
    'text-muted',
    [
      'surface-canvas',
      'surface-page',
      'surface-panel',
      'surface-card',
      'surface-sunken',
      'surface-hover',
      'surface-selected',
      'surface-overlay',
    ],
  ],
  ['text-subtle', ['surface-page', 'surface-panel', 'surface-card', 'surface-overlay']],
  // A disabled control's words: on its own surface (sunken), or on the ground under a ghost button.
  [
    'text-disabled',
    [
      'surface-canvas',
      'surface-page',
      'surface-panel',
      'surface-card',
      'surface-sunken',
      'surface-overlay',
    ],
  ],
  ['text-link', ['surface-canvas', 'surface-page', 'surface-panel', 'surface-card']],
  ['text-inverse', ['surface-inverse']],
  [
    'brand-ink',
    ['brand-tint', 'brand-tint-strong', 'surface-page', 'surface-card', 'surface-selected'],
  ],
  ['brand-on-solid', ['brand-solid', 'brand-hover', 'brand-pressed']],
  ['success-ink', ['success-tint', 'success-tint-strong', 'surface-page', 'surface-card']],
  ['success-on-solid', ['success-solid']],
  ['attention-ink', ['attention-tint', 'attention-tint-strong', 'surface-page', 'surface-card']],
  ['attention-on-solid', ['attention-solid']],
  ['error-ink', ['error-tint', 'error-tint-strong', 'surface-page', 'surface-card']],
  ['error-on-solid', ['error-solid']],
  ['info-ink', ['info-tint', 'info-tint-strong', 'surface-page', 'surface-card']],
  ['info-on-solid', ['info-solid']],
  [
    'not-started-ink',
    ['not-started-tint', 'not-started-tint-strong', 'surface-page', 'surface-card'],
  ],
  ['not-started-on-solid', ['not-started-solid']],
];

/** The status words a theme's `status-words` allowance sets aside. */
const statusWords = new Set<ColorToken>([
  'success-ink',
  'success-on-solid',
  'attention-ink',
  'attention-on-solid',
  'error-ink',
  'error-on-solid',
  'info-ink',
  'info-on-solid',
]);
/** The edges a theme's `control-edges` allowance sets aside; the focus ring is always checked. */
const controlEdges = new Set<ColorToken>(['border-control', 'border-strong']);

/** Control edges and the focus ring need 3:1 on every surface. */
const marks: ColorToken[] = ['border-control', 'border-strong', 'focus-ring'];
const surfaces: (keyof Colors)[] = [
  'surface-canvas',
  'surface-page',
  'surface-panel',
  'surface-card',
  'surface-sunken',
  'surface-hover',
  'surface-pressed',
  'surface-selected',
  'surface-overlay',
];

/** Degrees of OKLCH hue between brand and success, so the main action never reads as "correct". */
const minHueDistance = 60;

const checked = new Set<keyof Colors>([
  ...textOn.flat(2),
  ...marks,
  ...surfaces,
  'brand-solid',
  'success-solid',
]);
const semanticNames = new Set<string>([
  ...colorTokens,
  ...optionalColorTokens,
  ...shadowTokens,
  ...fontTokens,
  ...easingTokens,
  ...Object.values(numberTokens).flatMap((group) => group.names),
]);

/** Everything wrong with a theme; an empty list means it can be used. */
export function checkTheme(theme: Theme): string[] {
  const problems: string[] = [];
  const modeNames = [...new Set([...modes, ...Object.keys(theme.color)])];
  const productNames = new Set(Object.values(theme.tokens ?? {}).flatMap(Object.keys));

  for (const mode of modeNames) {
    const color = theme.color[mode];
    if (!color) {
      problems.push(`${mode}: mode is missing`);
      continue;
    }
    for (const name of colorTokens)
      if (!color[name]) problems.push(`${mode}: ${name} has no value`);
    for (const name of shadowTokens) {
      if (!theme.shadow[mode]?.[name]) problems.push(`${mode}: ${name} has no value`);
    }
    for (const name of productNames) {
      if (!theme.tokens?.[mode]?.[name]) problems.push(`${mode}: ${name} has no value`);
    }
    problems.push(...checkColors(mode, color, allowed(theme, mode)));
    problems.push(...checkPairs(mode, { ...theme.tokens?.[mode], ...color }, theme.checks ?? []));
  }

  for (const name of productNames) {
    if (semanticNames.has(name))
      problems.push(`tokens: ${name} is a semantic name; choose another`);
  }
  for (const [group, { names }] of Object.entries(numberTokens)) {
    const values: Record<string, number | undefined> = theme[group as keyof typeof numberTokens];
    for (const name of names) {
      if (!Number.isFinite(values[name])) problems.push(`${name} has no value`);
    }
  }
  for (const name of easingTokens) {
    if (theme.easing[name]?.length !== 4) problems.push(`${name} has no value`);
  }
  for (const family of ['display', 'body', 'mono'] as const) {
    if (!theme.font[family]?.[0]) problems.push(`font-${family} has no face`);
  }
  for (const script of scripts) {
    if (!theme.font.fallbacks?.[script]) problems.push(`font: no ${script} fallback`);
  }
  return problems;
}

/** The checks a theme sets aside in one mode. The contrast mode keeps every check. */
function allowed(theme: Theme, mode: string): ReadonlySet<ThemeAllowance> {
  return new Set(mode === 'contrast' ? [] : theme.allow);
}

/**
 * The text colors, as #rrggbb, that a theme's `status-words` allowance sets aside in one mode: the
 * rendered-text check skips words drawn in them. Empty for a theme without it, and in contrast mode.
 */
export function setAsideWords(theme: Theme, mode: string): ReadonlySet<string> {
  const color: Partial<Colors> | undefined = theme.color[mode as keyof Theme['color']];
  if (!color || !allowed(theme, mode).has('status-words')) return new Set();
  return new Set(
    [...statusWords].map((name) => color[name]?.toLowerCase() ?? '').filter((hex) => isHex(hex)),
  );
}

/** Contrast and hue checks for one mode. */
function checkColors(
  mode: string,
  color: Colors,
  allow: ReadonlySet<ThemeAllowance> = new Set(),
): string[] {
  const problems: string[] = [];
  for (const name of checked) {
    if (color[name] !== undefined && !isHex(color[name]))
      problems.push(`${mode}: ${name} must be #rrggbb`);
  }
  const ratio = (a: ColorToken, b: keyof Colors) =>
    isHex(color[a]) && isHex(color[b])
      ? contrastRatio(color[a], color[b])
      : Number.POSITIVE_INFINITY;

  const need = mode === 'contrast' ? 7 : 4.5;
  for (const [text, grounds] of textOn) {
    if (allow.has('status-words') && statusWords.has(text)) continue;
    for (const ground of grounds) {
      const r = ratio(text, ground);
      if (r < need)
        problems.push(`${mode}: ${text} on ${ground} is ${r.toFixed(2)}:1, needs ${need}:1`);
    }
  }
  for (const mark of marks) {
    if (allow.has('control-edges') && controlEdges.has(mark)) continue;
    for (const ground of surfaces) {
      const r = ratio(mark, ground);
      if (r < 3) problems.push(`${mode}: ${mark} on ${ground} is ${r.toFixed(2)}:1, needs 3:1`);
    }
  }
  if (isHex(color['brand-solid']) && isHex(color['success-solid'])) {
    const d = Math.abs(hue(color['brand-solid']) - hue(color['success-solid']));
    const distance = Math.min(d, 360 - d);
    if (distance < minHueDistance) {
      problems.push(
        `${mode}: brand-solid is ${Math.round(distance)}° from success-solid in hue, needs ${minHueDistance}°`,
      );
    }
  }
  return problems;
}

/** The product's own text-on-color pairs in one mode, each held to the minimum it names. */
function checkPairs(
  mode: string,
  values: Record<string, string | undefined>,
  pairs: readonly ContrastCheck[],
): string[] {
  const problems: string[] = [];
  for (const [text, ground, minimum] of pairs) {
    const [a, b] = [values[text], values[ground]];
    if (!isHex(a) || !isHex(b)) {
      for (const name of [text, ground]) {
        if (!isHex(values[name])) {
          problems.push(`${mode}: ${text} on ${ground}: ${name} is not a #rrggbb color`);
        }
      }
      continue;
    }
    const r = contrastRatio(a, b);
    if (r < minimum)
      problems.push(`${mode}: ${text} on ${ground} is ${r.toFixed(2)}:1, needs ${minimum}:1`);
  }
  return problems;
}

const isHex = (value: string | undefined): value is string => /^#[0-9a-f]{6}$/i.test(value ?? '');

/** sRGB channels of a #rrggbb color, linearized (0 to 1). */
function linearRgb(hex: string): [number, number, number] {
  const linear = (i: number) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [linear(1), linear(3), linear(5)];
}

/** WCAG 2 contrast ratio between two #rrggbb colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = linearRgb(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** OKLCH hue of a #rrggbb color, in degrees. */
export function hue(hex: string): number {
  const [r, g, b] = linearRgb(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360;
}
