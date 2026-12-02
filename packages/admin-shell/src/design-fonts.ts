// The design system's font files (`design/fonts/`), which the console's Vite plugin lists in the
// page (`@buffcore/admin-shell/vite`), matched to the theme's families: `@font-face` rules for
// the console, the prototype viewer and the admin's scenes. A family with no file is the system's.
import { fontFaceCss, type Theme, themeFontFiles } from '@buffcore/tokens';

/** The element the plugin writes: a JSON list of the files' addresses. */
const FONT_LIST = 'buffcore-fonts';

/** The listed files' addresses; none outside a browser, or when the list is missing or unreadable. */
export function designFontUrls(): string[] {
  if (typeof document === 'undefined') return [];
  try {
    const list: unknown = JSON.parse(document.getElementById(FONT_LIST)?.textContent || '[]');
    return Array.isArray(list) ? list.filter((url) => typeof url === 'string') : [];
  } catch {
    return [];
  }
}

/** The `@font-face` rules for the theme's families that have a file in `design/fonts/`. */
export const designFontCss = (theme: Theme): string =>
  fontFaceCss(themeFontFiles(theme, designFontUrls()));
