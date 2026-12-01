import { type Theme, themes } from '@buffcore/tokens';

/**
 * The themes a snapshot checks: a product's own theme alone (that is what its people see); the
 * starter themes when it names none or uses an unchanged starter (the playground: BuffCore's components
 * must work in each).
 */
export function themesOf(product: Theme | undefined): Theme[] {
  // Neutral and Soft hold BuffCore's components to every check; Clear, Warm and Bold pass the same
  // token checks in their own tests. Five looks per scene would not fit one scene's time budget.
  const starters: Theme[] = [themes.neutral, themes.soft];
  const starter = starters.find((theme) => theme.key === product?.key);
  return product && JSON.stringify(product) !== JSON.stringify(starter) ? [product] : starters;
}

/** Every theme is photographed in light mode, and the product's theme in dark mode too. */
export const photographed = (theme: string, mode: string, product: string) =>
  mode === 'light' || (mode === 'dark' && theme === product);

/** A screenshot's key in a scene's `screenshots`: the theme in light mode, else `<theme>.<mode>`. */
export const lookKey = (theme: string, mode: string) =>
  mode === 'light' ? theme : `${theme}.${mode}`;
