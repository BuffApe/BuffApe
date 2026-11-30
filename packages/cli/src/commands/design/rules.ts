// `ape design check`'s rules on one file's source text (THEMING_AND_UI.md, "The design system").
// Plain reads of the text, no type checker: what a person can see by looking at the line.

export type DesignRule =
  | 'color'
  | 'font'
  | 'size'
  | 'component'
  | 'showcase'
  | 'design'
  | 'manifest';

/** One thing a file does that the design system doesn't allow. */
export interface DesignProblem {
  rule: DesignRule;
  /** From the product's root, with forward slashes. */
  file: string;
  /** 1-based; none for a problem with the whole file (a component with no showcase scene). */
  line?: number;
  detail: string;
}

/** Comments left out: `/* … *\/` blocks (keeping their lines) and `//` after a space or at the start. */
export function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/.*$/gm, '$1');
}

const HEX = /(?<=['"`\s(,])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?=['"`\s),;])/;
const COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(/;
/** A color style given a word: `color: 'white'`. Tokens (`var(--…)`) and these words are fine. */
const COLOR_WORD = /\b(?:\w*[cC]olor|background|fill|stroke)\s*:\s*['"`]([^'"`]*)['"`]/;
const NOT_A_COLOR = /^(?:transparent|currentColor|inherit|none|initial|unset)$|var\(--/;

/** Type, space and shape styles: their sizes come from the theme. */
const SIZE_KEY =
  /\b(fontSize|lineHeight|letterSpacing|padding\w*|margin\w*|gap|rowGap|columnGap|border\w*)\s*:\s*([^,}\n]+)/g;
/** A number other than 0 standing alone (`16`, `1.5`, `-4`, `16 * scale`). */
const RAW_NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?![\w.])/;
/** A length in a string: `'8px'`, `'1rem 2rem'`, `'1px solid var(--border)'`, or a bare `'12'`. */
const RAW_LENGTH = /['"`][^'"`]*\d(?:px|rem|em|pt)\b|^['"`]\s*-?[\d.]+\s*['"`]/;
const FONT_FAMILY = /\bfontFamily\s*:\s*['"`](?!var\(--)/;

/** Raw colors, fonts and sizes: every value of those kinds must come from the theme's tokens. */
export function rawValues(file: string, text: string): DesignProblem[] {
  const problems: DesignProblem[] = [];
  code(text)
    .split('\n')
    .forEach((line, i) => {
      const at = { file, line: i + 1 };
      const word = COLOR_WORD.exec(line)?.[1];
      if (HEX.test(line) || COLOR_FUNCTION.test(line) || (word && !NOT_A_COLOR.test(word)))
        problems.push({ rule: 'color', ...at, detail: 'a raw color: use a color token' });
      if (FONT_FAMILY.test(line))
        problems.push({ rule: 'font', ...at, detail: "a raw font family: use the theme's font" });
      for (const [, key, value] of line.matchAll(SIZE_KEY)) {
        const v = (value as string).trim();
        const number = RAW_NUMBER.exec(v)?.[0];
        if ((number !== undefined && Number(number) !== 0) || RAW_LENGTH.test(v))
          problems.push({ rule: 'size', ...at, detail: `${key}: a raw size: use a theme token` });
      }
    });
  return problems;
}

/** BuffCore's design system: its component packages, subpaths included. */
const DESIGN_SYSTEM = /^@buffcore\/(?:ui|admin-shell|app-shell)(?:\/|$)/;
/** What other packages may draw: React's own, React Native's layout and drawing primitives. */
const PRIMITIVES: Record<string, readonly string[] | 'all'> = {
  react: 'all',
  'react-native': [
    'View',
    'ScrollView',
    'FlatList',
    'SectionList',
    'Image',
    'Pressable',
    'ActivityIndicator',
    'KeyboardAvoidingView',
  ],
  'react-native-svg': 'all',
};

/** Each value import from a package: the local name, the imported name and the package. */
function packageImports(text: string) {
  const found: { local: string; name: string; from: string; line: number }[] = [];
  const IMPORT = /^import\s+(?!type\s)([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/gm;
  for (const m of code(text).matchAll(IMPORT)) {
    const [, clause, from] = m as unknown as [string, string, string];
    if (from.startsWith('.') || from.startsWith('/')) continue;
    const line = text.slice(0, m.index).split('\n').length;
    const named = /\{([\s\S]*)\}/.exec(clause)?.[1] ?? '';
    const fallback = clause
      .replace(/\{[\s\S]*\}/, '')
      .replace(/,/g, ' ')
      .trim()
      .split(/\s+/)[0];
    if (fallback && !fallback.startsWith('*'))
      found.push({ local: fallback, name: 'default', from, line });
    for (const part of named
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)) {
      if (part.startsWith('type ')) continue;
      const [name, local = name] = part.split(/\s+as\s+/) as [string, string?];
      found.push({ local, name, from, line });
    }
  }
  return found;
}

/**
 * A component drawn from outside the design system: an element (`<Name …>`) whose name is
 * imported from a package other than BuffCore's component packages and the primitives above.
 * Imports of the product's own files (relative) are its screens' parts and its `design/components/`.
 */
export function outsideComponents(file: string, text: string): DesignProblem[] {
  const body = code(text);
  return packageImports(text)
    .filter(({ local, name, from }) => {
      if (DESIGN_SYSTEM.test(from) || !new RegExp(`<${local}[\\s/>.]`).test(body)) return false;
      const allowed = PRIMITIVES[from];
      return !(allowed === 'all' || allowed?.includes(name));
    })
    .map(({ local, from, line }) => ({
      rule: 'component',
      file,
      line,
      detail: `<${local}> from ${from}: use a component of the design system (@buffcore/ui, @buffcore/admin-shell or design/components/)`,
    }));
}
