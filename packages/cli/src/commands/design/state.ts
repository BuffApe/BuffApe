// The design system as data: its tokens resolved per theme and mode, its components' sources, and
// one hash over both. The snapshot stores it as `design.json` beside `report.json`, so a later
// `ape design diff --against <commit>` reads a commit's design system from git.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type NumberGroup, numberTokens, type Theme } from '@buffcore/tokens';
import { themesOf } from '../prototype/snapshot-themes.ts';
import { componentFiles, designDir, fromRoot, loadTheme } from './sources.ts';

/** Token name → value, as CSS would read it (`'16px'`, `'#1e59cd'`, `'"Public Sans", …'`). */
export type Tokens = Record<string, string>;

export interface DesignState {
  /** sha256 over `tokens` and `components`: changes when any look does. */
  hash: string;
  /** Theme key → mode → tokens: the themes the snapshot checks (the product's, else the starters). */
  tokens: Record<string, Record<string, Tokens>>;
  /** Each file in `design/components/`, from the product's root → sha256 of its source. */
  components: Record<string, string>;
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** One mode of a theme, every token resolved: its colors and shadows, then what every mode shares. */
export function resolveMode(theme: Theme, mode: string): Tokens {
  const tokens: Tokens = {};
  for (const [choice, value] of Object.entries(theme.style)) tokens[`style-${choice}`] = value;
  for (const family of ['display', 'body', 'mono'] as const)
    tokens[`font-${family}`] = theme.font[family].join(', ');
  for (const [script, face] of Object.entries(theme.font.fallbacks))
    tokens[`font-fallback-${script}`] = face;
  for (const [group, { unit, names }] of Object.entries(numberTokens)) {
    const values: Record<string, number> = theme[group as NumberGroup];
    for (const name of new Set([...names, ...Object.keys(values)])) {
      tokens[name] = `${values[name]}${unit}`;
    }
  }
  for (const [name, bezier] of Object.entries(theme.easing))
    tokens[name] = `cubic-bezier(${bezier.join(', ')})`;
  Object.assign(tokens, theme.color[mode], theme.shadow[mode], theme.tokens?.[mode]);
  return tokens;
}

/** One theme's resolved tokens in every mode, using the design state's SHA-256. */
export function themeHash(theme: Theme): string {
  const tokens = Object.fromEntries(
    Object.keys(theme.color).map((mode) => [mode, resolveMode(theme, mode)]),
  );
  return sha256(JSON.stringify(tokens));
}

/** Every theme the product's snapshot checks, every mode, resolved. */
export function resolveTokens(theme: Theme): DesignState['tokens'] {
  return Object.fromEntries(
    themesOf(theme).map((t) => [
      t.key,
      Object.fromEntries(Object.keys(t.color).map((mode) => [mode, resolveMode(t, mode)])),
    ]),
  );
}

/**
 * The product's design system now; none when it has no `design/theme.ts` yet. `load` reads the
 * theme (Record's child loads it in its own process, to see which files it loads).
 */
export async function designState(
  root: string,
  load: (root: string) => Promise<Theme> = loadTheme,
): Promise<DesignState | undefined> {
  if (!existsSync(join(designDir(root), 'theme.ts'))) return undefined;
  const tokens = resolveTokens(await load(root));
  const components: Record<string, string> = {};
  for (const file of await componentFiles(root))
    components[fromRoot(root, file)] = sha256(
      (await readFile(file, 'utf8')).replace(/\r\n/g, '\n'),
    );
  return { hash: sha256(JSON.stringify({ tokens, components })), tokens, components };
}
