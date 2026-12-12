// Public pages (contract 3): resolving a path, the frame and its three layouts, blocks as HTML, and
// the sources later slices fill (menus, theme, media, places, share tags, search).

// For a piece's search over records (docs' Ctrl K): Postgres's text-search configuration per language.
export { searchConfig } from '@buffcore/db';
export { type BlockContext, type BlockRenderer, blockRenderers, renderBody } from './blocks.ts';
export { coreRenderers, type OutlineEntry, outline } from './core-blocks.ts';
export { escapeHtml, type Html, html, safeHref, trusted } from './html.ts';
export { notFoundInput, recordInput } from './input.ts';
export { absolute, localePath, siteLocales, splitLocale } from './locales.ts';
export { markdown } from './markdown.ts';
export {
  answerPath,
  previewRecord,
  type RenderedPage,
  type RenderOptions,
  recordPageHandler,
  recordPages,
  renderFramed,
  renderPage,
} from './page.ts';
export { type Resolved, resolvePath } from './resolve.ts';
export {
  type Menu,
  type MenuBanner,
  type MenuLink,
  type RenderSource,
  renderSources,
  type SearchAssets,
  sourcesOf,
} from './sources.ts';
export { unknownTokens } from './tokens.ts';
