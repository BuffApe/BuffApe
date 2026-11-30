import type {
  BaseMode,
  ColorToken,
  EasingToken,
  NumberGroup,
  NumberToken,
  optionalColorTokens,
  Script,
  ShadowToken,
  Style,
} from './semantic.ts';

/** Values by mode: light, dark and contrast always, plus any mode a product adds. */
export type PerMode<T> = Record<BaseMode, T> & Record<string, T>;

/** A product augments this interface with its token names and their groups. */
// biome-ignore lint/suspicious/noEmptyInterface: The product owns the names.
export interface ThemeTokenNames {}

type ProductTokens<Group, Value> = {
  [Name in keyof ThemeTokenNames as ThemeTokenNames[Name] extends Group ? Name : never]?: Value;
};

/** Color names declared by the product. */
export type ProductColorToken = Extract<keyof ProductTokens<'color', string>, string>;

export type Colors = Record<ColorToken, string> &
  Partial<Record<(typeof optionalColorTokens)[number], string>> &
  ProductTokens<'color', string>;
export type Shadows = Record<ShadowToken, string> & ProductTokens<'shadow', string>;

/** Font faces in order of preference, or a generic family such as `system-ui` or `monospace`. */
export type Faces = readonly [string, ...string[]];

export interface Font {
  display: Faces;
  body: Faces;
  mono: Faces;
  /** One face per script, added after the display and body faces. */
  fallbacks: Record<Script, string>;
}

/** cubic-bezier(x1, y1, x2, y2) */
export type Bezier = readonly [number, number, number, number];

/** Number groups (space, radius, size, …): px, em or ms as `numberTokens` says. */
export type NumberValues = { [G in NumberGroup]: Record<NumberToken<G>, number> } & {
  radius: ProductTokens<'radius', number>;
};

/**
 * A product's text-on-color pair that `checkTheme` holds to a contrast ratio in every mode:
 * `[text token, background token, minimum ratio]`. Tokens are semantic colors or the product's own.
 */
export type ContrastCheck = readonly [text: string, background: string, minimum: number];

/** Checks a theme may set aside: control edges at 3:1, and status words at 4.5:1 on their grounds. */
export type ThemeAllowance = 'control-edges' | 'status-words';

/** A theme: a complete set of token values plus a few style choices. */
export interface Theme extends NumberValues {
  key: string;
  label: string;
  /** The starter theme this one extends (set by `extendTheme`). */
  extends?: string;
  style: Style;
  color: PerMode<Colors>;
  /** The product's declared names and their token groups. */
  tokenNames?: Readonly<Partial<ThemeTokenNames>>;
  shadow: PerMode<Shadows>;
  font: Font;
  easing: Record<EasingToken, Bezier>;
  /** A product's own tokens (e.g. a mastery ramp): name → value, in every mode. */
  tokens?: PerMode<Record<string, string>>;
  /** A product's own text-on-color pairs, checked beside BuffCore's. */
  checks?: readonly ContrastCheck[];
  /**
   * Checks this theme sets aside, by name. Only the studio's own look sets it, because the studio
   * follows its design exactly; a product's theme never does and keeps every check.
   */
  allow?: readonly ThemeAllowance[];
}
