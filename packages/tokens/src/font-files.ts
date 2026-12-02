// The design system's own font files (`design/fonts/`), matched to the families a theme names, so
// the console, the prototype and the app load them without a list kept by hand.
import { cssFontFamily, isSystemFont } from './fonts.ts';
import type { Theme } from './theme.ts';

/** One `@font-face`: a theme family, the file that holds it, its weights and its style. */
export interface FontFile {
  family: string;
  url: string;
  /** One weight (`700`) or a range (`100 900`, a variable file). */
  weight: string;
  style: 'normal' | 'italic';
  format: 'woff2' | 'woff' | 'truetype' | 'opentype';
}

const FORMATS = {
  woff2: 'woff2',
  woff: 'woff',
  ttf: 'truetype',
  otf: 'opentype',
} as const;

// Longer names first: "semibold" before "bold", "extralight" before "light".
const WEIGHTS: [RegExp, number][] = [
  [/thin|hairline/, 100],
  [/extralight|ultralight/, 200],
  [/semibold|demibold/, 600],
  [/extrabold|ultrabold/, 800],
  [/light/, 300],
  [/medium/, 500],
  [/bold/, 700],
  [/black|heavy/, 900],
];

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * What follows a family in a font file's name (`-bold`, `_600`, `variable`), or undefined when
 * the file is not that family's. The stem is the family with its spaces removed, case aside, then
 * nothing, a suffix after `-` or `_`, or `Variable` (`InterVariable`): `RobotoMono-Bold` is not
 * "Roboto".
 */
export function fontFileSuffix(stem: string, family: string): string | undefined {
  const key = family.replace(/\s+/g, '').toLowerCase();
  const name = stem.replace(/\s+/g, '').toLowerCase();
  if (!key || !name.startsWith(key)) return;
  const rest = name.slice(key.length);
  return /^(?:$|[-_]|variable|vf(?![a-z]))/.test(rest) ? rest : undefined;
}

/** The families a theme names that the platform does not supply. */
export function themeFamilies(theme: Theme): string[] {
  const { body, display, mono, fallbacks } = theme.font;
  const named = [...display, ...body, ...mono, ...Object.values(fallbacks)];
  return [...new Set(named.filter((family) => family && !isSystemFont(family)))];
}

/**
 * Each file named from a family the theme names (`fontFileSuffix`: `JetBrainsMono-Bold.woff2` is
 * "JetBrains Mono" at 700, `RobotoMono.woff2` is not "Roboto"). The rest of the name gives the weight
 * (`Bold`, `600`) and the style (`Italic`). A file named only by its family, or with `Variable` in
 * its name, covers every weight, unless the family also has files for single weights. Other files,
 * and families with no file, are left out: the platform's fonts stand in.
 */
export function themeFontFiles(theme: Theme, urls: readonly string[]): FontFile[] {
  const families = themeFamilies(theme).sort((a, b) => b.length - a.length);
  const found: (FontFile & { rest: string })[] = [];
  for (const url of urls) {
    const name = decodeURIComponent(url.split(/[?#]/)[0]?.split('/').pop() ?? '');
    const dot = name.lastIndexOf('.');
    const format = FORMATS[name.slice(dot + 1).toLowerCase() as keyof typeof FORMATS];
    if (dot < 1 || !format) continue;
    const stem = name.slice(0, dot);
    const family = families.find((family) => fontFileSuffix(stem, family) !== undefined);
    if (!family) continue;
    const rest = squash(fontFileSuffix(stem, family) ?? '');
    const style = /italic|oblique/.test(rest) ? 'italic' : 'normal';
    const number = /(?:^|\D)([1-9]00)(?:\D|$)/.exec(rest)?.[1];
    const named = WEIGHTS.find(([pattern]) => pattern.test(rest))?.[1];
    const weight = number ?? (named ? String(named) : '');
    found.push({ family, url, weight, style, format, rest });
  }
  return found.map(({ rest, weight, ...file }) => {
    const variable = /variable|vf/.test(rest);
    const single = found.some((other) => other.family === file.family && other.weight);
    return { ...file, weight: weight || (variable || !single ? '100 900' : '400') };
  });
}

/** The `@font-face` rules for the files, shown with `font-display: swap`. */
export function fontFaceCss(files: readonly FontFile[]): string {
  return files
    .map(
      ({ family, url, weight, style, format }) =>
        `@font-face{font-family:${cssFontFamily(family)};src:url("${url.replace(/["\\\n]/g, encodeURIComponent)}") format("${format}");font-weight:${weight};font-style:${style};font-display:swap}`,
    )
    .join('');
}
