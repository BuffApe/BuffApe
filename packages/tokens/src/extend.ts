import type { Script, Style } from './semantic.ts';
import type {
  Colors,
  ContrastCheck,
  Font,
  NumberValues,
  PerMode,
  Shadows,
  Theme,
} from './theme.ts';

/** What a product theme changes. Every slot is optional; what isn't given stays the base's. */
export type ThemeOverrides = {
  key: string;
  label: string;
  style?: Partial<Style>;
  /** Colors to change, by mode. */
  color?: Record<string, Partial<Colors>>;
  tokenNames?: Theme['tokenNames'];
  shadow?: Record<string, Partial<Shadows>>;
  font?: Partial<Omit<Font, 'fallbacks'>> & { fallbacks?: Partial<Record<Script, string>> };
  /** The product's own tokens, by mode: name → value. */
  tokens?: Record<string, Record<string, string>>;
  /** The product's text-on-color pairs `checkTheme` verifies in every mode: `[text, background, minimum ratio]`. */
  checks?: readonly ContrastCheck[];
  /** Added modes, each starting from an existing mode: `{ 'warm-reading': 'light' }`. */
  modes?: Record<string, string>;
} & { [G in keyof NumberValues]?: Partial<NumberValues[G]> } & {
  easing?: Partial<Theme['easing']>;
};

/**
 * A product theme: one starter theme plus overrides, one level deep. Each override replaces
 * only its own token; an added mode starts as a copy of the mode it names (after overrides).
 * Run `checkTheme` on the result.
 */
export function extendTheme(base: Theme, overrides: ThemeOverrides): Theme {
  const { key, label, modes: added = {}, ...o } = overrides;
  if (base.extends) {
    throw new Error(`${key}: ${base.key} already extends ${base.extends}; extend a starter theme`);
  }
  for (const [mode, from] of Object.entries(added)) {
    if (base.color[mode]) throw new Error(`${key}: mode ${mode} already exists`);
    if (!base.color[from]) throw new Error(`${key}: mode ${mode} starts from ${from}, not a mode`);
  }
  const modeNames = [...Object.keys(base.color), ...Object.keys(added)];
  const valuesByMode = { color: o.color, shadow: o.shadow, tokens: o.tokens };
  for (const [slot, byMode] of Object.entries(valuesByMode)) {
    for (const mode of Object.keys(byMode ?? {})) {
      if (!modeNames.includes(mode)) throw new Error(`${key}: ${slot}.${mode} is not a mode`);
    }
  }

  const perMode = <T>(values: Record<string, T>, changes: Record<string, Partial<T>> = {}) => {
    const out: Record<string, T> = {};
    for (const mode of Object.keys(values)) out[mode] = { ...values[mode], ...changes[mode] } as T;
    for (const [mode, from] of Object.entries(added)) {
      out[mode] = { ...out[from], ...changes[mode] } as T;
    }
    return out as PerMode<T>;
  };
  const noTokens = Object.fromEntries(Object.keys(base.color).map((mode) => [mode, {}]));

  return {
    key,
    label,
    extends: base.key,
    style: { ...base.style, ...o.style },
    color: perMode(base.color, o.color),
    ...(o.tokenNames ? { tokenNames: o.tokenNames } : {}),
    shadow: perMode(base.shadow, o.shadow),
    tokens: perMode<Record<string, string>>(base.tokens ?? noTokens, o.tokens),
    font: { ...base.font, ...o.font, fallbacks: { ...base.font.fallbacks, ...o.font?.fallbacks } },
    space: { ...base.space, ...o.space },
    radius: { ...base.radius, ...o.radius },
    size: { ...base.size, ...o.size },
    border: { ...base.border, ...o.border },
    weight: { ...base.weight, ...o.weight },
    fontSize: { ...base.fontSize, ...o.fontSize },
    lineHeight: { ...base.lineHeight, ...o.lineHeight },
    tracking: { ...base.tracking, ...o.tracking },
    duration: { ...base.duration, ...o.duration },
    easing: { ...base.easing, ...o.easing },
    interaction: { ...base.interaction, ...o.interaction },
    ...(o.checks ? { checks: o.checks } : {}),
  };
}
