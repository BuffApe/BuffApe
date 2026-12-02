// Which page of the admin's site is the prototype's. In the console's main bundle, so it carries
// nothing else: a product's main.tsx asks it before loading the prototype behind
// `import.meta.env.DEV`.

declare global {
  /**
   * Set by `ape prototype export --base` on the viewer's pages, before anything loads: the
   * export's root path, checked and ending in `/` (e.g. `/s/abc/`). Never set elsewhere.
   */
  var __APE_EXPORT__: string | undefined;
}

/** The viewer and the admin's scenes on the development server, or in an export at the root. */
const ROOT_PAGE = /^\/(prototype|_scene|prototype\/_scene)\/?$/;
const EXPORT_PAGE = /\/prototype(\/_scene)?\/?$/;

/** The export's root path when this page is one of an export's under another path. */
export function exportRootPath(): string | undefined {
  const root = globalThis.__APE_EXPORT__;
  return typeof root === 'string' && /^\/(?![/\\])(.*\/)?$/.test(root) ? root : undefined;
}

/**
 * Whether `pathname` is a prototype page: the viewer (`/prototype`) or an admin scene (`/_scene`)
 * on the development server, or the same under `/prototype/` in a static export
 * (`ape prototype export`, whose file server adds a closing slash). An export served under
 * another path (`--base`) names its root, and only then are paths ending in `/prototype/` or
 * `/prototype/_scene/` prototype pages (wherever the address puts them: the export's own pages).
 */
export function isPrototypePage(pathname: string): boolean {
  return ROOT_PAGE.test(pathname) || (exportRootPath() !== undefined && EXPORT_PAGE.test(pathname));
}

/** Whether `pathname` is an admin scene's page, on the development server or in an export. */
export const isScenePage = (pathname: string): boolean => /(^|\/)_scene\/?$/.test(pathname);

/**
 * A static export's root, where the app's scene pages are (`<root>/_scene`): `''` when served at
 * the server's root, `/s/abc` under `/s/abc/`. Never read from the address, which a visitor
 * controls: only from the root the export names.
 */
export const exportRoot = (): string => (exportRootPath() ?? '/').slice(0, -1);
