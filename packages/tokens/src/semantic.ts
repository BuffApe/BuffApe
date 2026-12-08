/**
 * Semantic token names: the public API. Components read only these names, so any theme can
 * change how they look. Renaming or removing a name is a breaking change (upgrade notes).
 * A name is the same everywhere: `--brand-solid` in CSS, `color['brand-solid']` in the app.
 */

/** Every theme has these modes. A product theme may add more (e.g. warm reading). */
export const modes = ['light', 'dark', 'contrast'] as const;
export type BaseMode = (typeof modes)[number];

/** Colors: every theme sets each one in every mode. */
export const colorTokens = [
  'surface-canvas',
  'surface-page',
  'surface-panel',
  'surface-sunken',
  'surface-hover',
  'surface-pressed',
  'surface-selected',
  'surface-inverse',
  'surface-overlay',
  'surface-scrim',
  'text-strong',
  'text-body',
  'text-muted',
  'text-subtle',
  'text-disabled',
  'text-inverse',
  'text-link',
  'border-hairline',
  'border-default',
  'border-control',
  'border-strong',
  'focus-ring',
  'focus-ring-offset',
  'brand-solid',
  'brand-hover',
  'brand-pressed',
  'brand-on-solid',
  'brand-tint',
  'brand-tint-strong',
  'brand-ink',
  'brand-border',
  'success-tint',
  'success-tint-strong',
  'success-border',
  'success-solid',
  'success-on-solid',
  'success-ink',
  'attention-tint',
  'attention-tint-strong',
  'attention-border',
  'attention-solid',
  'attention-on-solid',
  'attention-ink',
  'error-tint',
  'error-tint-strong',
  'error-border',
  'error-solid',
  'error-on-solid',
  'error-ink',
  'info-tint',
  'info-tint-strong',
  'info-border',
  'info-solid',
  'info-on-solid',
  'info-ink',
  'not-started-tint',
  'not-started-tint-strong',
  'not-started-border',
  'not-started-solid',
  'not-started-on-solid',
  'not-started-ink',
] as const;
export type ColorToken = (typeof colorTokens)[number];

/** Paint only the glyphs transparent, keeping their element visible to accessibility services. */
export const hiddenTextColor = 'transparent';

/** The minimum touch area dimension in unscaled points or CSS pixels. */
export const minimumTouchTarget = 44;

/** Optional fills. Components keep their usual surface when these are absent. */
export const optionalColorTokens = ['surface-card'] as const;

/** Shadows, set per mode (CSS box-shadow values). */
export const shadowTokens = ['shadow-panel', 'shadow-overlay'] as const;
export type ShadowToken = (typeof shadowTokens)[number];

/** Font families. Display: headings, titles, metrics. Body: everything else. Mono: IDs and code. */
export const fontTokens = ['font-display', 'font-body', 'font-mono'] as const;
export type FontToken = (typeof fontTokens)[number];

/**
 * Scripts that need their own fallback face, so no language shows missing glyphs. The latin face
 * also carries Cyrillic and the letters of Turkish (the neutral theme's Noto Sans does).
 */
export const scripts = ['latin', 'ethiopic', 'chinese', 'korean', 'japanese', 'arabic'] as const;
export type Script = (typeof scripts)[number];

/** Chinese, Japanese and Korean share characters; the reader's language picks which face draws them. */
const CJK_FIRST: Readonly<Record<string, Script>> = { zh: 'chinese', ja: 'japanese', ko: 'korean' };

/**
 * The fallback faces in the order a reader of `language` needs them: the same slots, with the face
 * of their own language first among the Chinese, Japanese and Korean ones (`ja`: Japanese, then
 * Chinese, then Korean). Any other language reads the order of `scripts`.
 */
export function fallbackOrder(language: string): Script[] {
  const first = CJK_FIRST[language.split('-')[0]?.toLowerCase() ?? ''];
  if (!first) return [...scripts];
  const cjk = Object.values(CJK_FIRST);
  const preferred = [first, ...scripts.filter((s) => cjk.includes(s) && s !== first)];
  return scripts.map((s) => (cjk.includes(s) ? (preferred.shift() as Script) : s));
}

/** Easings, as cubic-bezier control points. */
export const easingTokens = ['ease-standard', 'ease-enter', 'ease-exit', 'ease-emphasis'] as const;
export type EasingToken = (typeof easingTokens)[number];

/** Tokens whose value is a number, grouped as in a theme, with the unit of each group. */
export const numberTokens = {
  space: {
    unit: 'px',
    names: [
      'space-0',
      'space-1',
      'space-2',
      'space-3',
      'space-4',
      'space-5',
      'space-6',
      'space-8',
      'space-10',
      'space-12',
      'space-16',
      'space-20',
    ],
  },
  radius: {
    unit: 'px',
    names: [
      'radius-xs',
      'radius-sm',
      'radius-md',
      'radius-lg',
      'radius-xl',
      'radius-pill',
      'radius-control',
      'radius-chip',
      'radius-panel',
      'radius-overlay',
    ],
  },
  size: {
    unit: 'px',
    names: [
      'control-sm',
      'control-md',
      'control-lg',
      'control-xl',
      'target',
      'icon-sm',
      'icon-md',
      'icon-lg',
      'width-page',
      'width-wide',
      'width-margin',
      'width-rail',
      'width-rail-collapsed',
      'height-top-bar',
      'height-action-bar',
    ],
  },
  border: {
    unit: 'px',
    names: [
      'border-width-hairline',
      'border-width-control',
      'border-width-selected',
      'border-width-panel',
      'focus-ring-width',
      'focus-ring-gap',
    ],
  },
  weight: {
    unit: '',
    names: ['weight-regular', 'weight-medium', 'weight-semibold', 'weight-bold', 'weight-heading'],
  },
  fontSize: {
    unit: 'px',
    names: [
      'font-size-caption',
      'font-size-label',
      'font-size-body-sm',
      'font-size-body',
      'font-size-body-lg',
      'font-size-title',
      'font-size-heading-3',
      'font-size-heading-2',
      'font-size-heading-1',
      'font-size-display',
    ],
  },
  lineHeight: {
    unit: 'px',
    names: [
      'line-height-caption',
      'line-height-label',
      'line-height-body-sm',
      'line-height-body',
      'line-height-body-lg',
      'line-height-title',
      'line-height-heading-3',
      'line-height-heading-2',
      'line-height-heading-1',
      'line-height-display',
    ],
  },
  tracking: { unit: 'em', names: ['tracking-tight', 'tracking-normal', 'tracking-caps'] },
  duration: {
    unit: 'ms',
    names: ['duration-instant', 'duration-fast', 'duration-base', 'duration-slow'],
  },
  /** press-depth: how far a pressed control shrinks; motion-distance: multiplies every movement. */
  interaction: { unit: '', names: ['press-depth', 'motion-distance'] },
} as const;
export type NumberGroup = keyof typeof numberTokens;
export type NumberToken<G extends NumberGroup = NumberGroup> =
  (typeof numberTokens)[G]['names'][number];

/**
 * Role tokens: components use these, never the scale steps (`radius-md`, `radius-lg`), so a
 * theme can change shape, depth and motion.
 */
export const roleTokens = [
  'radius-control',
  'radius-chip',
  'radius-panel',
  'radius-overlay',
  'border-width-panel',
  'shadow-panel',
  'weight-heading',
  'ease-emphasis',
  'press-depth',
] as const;

/** Style choices: the few words that describe a theme's look. */
export const styleChoices = {
  controls: ['pill', 'rounded', 'square'],
  surfaces: ['flat', 'outlined', 'raised'],
  density: ['comfortable', 'compact'],
  motion: ['calm', 'lively'],
} as const;
export type Style = { [K in keyof typeof styleChoices]: (typeof styleChoices)[K][number] };
