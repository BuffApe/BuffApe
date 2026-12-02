// A host's theme for the studio (`createUiServer({ theme })`): the same `Theme` as `studioTheme`,
// checked at start. Every problem is listed at once; a theme with any is refused, never drawn.
import { checkTheme, type Theme } from '@buffcore/tokens';
import { studioT } from './studio-messages.ts';
import { themeValueProblems } from './theme-values.ts';

/**
 * Every value's shape (`themeValueProblems`), then `checkTheme`'s colors and contrast. What the
 * checks cannot read is one problem; each problem is listed once.
 */
export function themeProblems(theme: Theme): string[] {
  if (!theme || typeof theme !== 'object' || !theme.color || typeof theme.color !== 'object')
    return [studioT('ui.theme.shape')];
  const problems: string[] = [];
  try {
    JSON.stringify(theme);
    problems.push(...themeValueProblems(theme));
  } catch {
    return [studioT('ui.theme.shape')];
  }
  try {
    problems.push(...checkTheme(theme));
  } catch {
    problems.push(studioT('ui.theme.shape'));
  }
  return [...new Set(problems)];
}

/** The theme as plain data for the page, or a refusal listing every problem. */
export function checkedTheme(theme: Theme | undefined): Theme | undefined {
  if (theme === undefined) return undefined;
  const problems = themeProblems(theme);
  if (problems.length)
    throw new Error(
      [
        studioT('ui.theme.refused', { count: problems.length }),
        ...problems.map((p) => `- ${p}`),
      ].join('\n'),
    );
  return JSON.parse(JSON.stringify(theme)) as Theme;
}
